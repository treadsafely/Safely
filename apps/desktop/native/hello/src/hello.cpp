// The Windows half of the desktop secret store: a thin bridge from Node to Windows Hello.
// Five calls, no state and no crypto of ours — the key never leaves the platform, what comes back
// is a signature with the credential's public key, a yes/no, a status, or where Hello keeps the
// key. Every call blocks a libuv worker thread on the platform operation; the renderer waits on a
// promise. A sixth call, protectProcess, is not Hello at all: it narrows who may open one of our
// processes. See .claude/rules/desktop-secret-store-windows.md.

#include <napi.h>

#include <windows.h>

#include <aclapi.h>
#include <ncrypt.h>
#include <sddl.h>
#include <tbs.h>

#include <UserConsentVerifierInterop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Security.Credentials.UI.h>
#include <winrt/Windows.Security.Credentials.h>
#include <winrt/Windows.Security.Cryptography.Core.h>
#include <winrt/Windows.Security.Cryptography.h>
#include <winrt/Windows.Storage.Streams.h>
#include <winrt/base.h>

#include <cstdint>
#include <functional>
#include <string>
#include <string_view>
#include <vector>

namespace {

using winrt::Windows::Foundation::AsyncStatus;
using winrt::Windows::Foundation::IAsyncOperation;
using winrt::Windows::Security::Credentials::KeyCredential;
using winrt::Windows::Security::Credentials::KeyCredentialCreationOption;
using winrt::Windows::Security::Credentials::KeyCredentialManager;
using winrt::Windows::Security::Credentials::KeyCredentialRetrievalResult;
using winrt::Windows::Security::Credentials::KeyCredentialStatus;
using winrt::Windows::Security::Credentials::UI::UserConsentVerificationResult;
using winrt::Windows::Security::Credentials::UI::UserConsentVerifier;
using winrt::Windows::Security::Cryptography::Core::CryptographicPublicKeyBlobType;
using winrt::Windows::Security::Cryptography::CryptographicBuffer;
using winrt::Windows::Storage::Streams::IBuffer;

// What a task hands back to JavaScript; each call fills the fields its answer is made of.
struct Outcome {
  std::string status;
  std::vector<uint8_t> signature;
  std::vector<uint8_t> publicKey;
  std::string keyBacking;
  bool flag = false;
};

using Task = std::function<Outcome()>;
using Resolve = std::function<Napi::Value(Napi::Env, const Outcome&)>;

// Whether the machine has a TPM 2.0, by the documented call. It says nothing of where Hello keeps
// a particular key: a machine with a TPM can still have a software key — BackingOfCredential.
bool HasTpm2() {
  TPM_DEVICE_INFO device{};
  TBS_RESULT result = Tbsi_GetDeviceInfo(sizeof(device), &device);
  return result == TBS_SUCCESS && device.tpmVersion == TPM_VERSION_20;
}

// How Hello keeps a key, as the key's own provider reports it. The property is the one certutil
// prints for a Hello key and is not documented: bit 1 is hardware (a TPM), bit 2 software.
// Unknown is a key that was not found, a property that did not read, or an answer with both or
// neither of the two bits.
enum class KeyBacking { Hardware, Software, Unknown };

const char* NameOf(KeyBacking backing) {
  switch (backing) {
    case KeyBacking::Hardware:
      return "hardware";
    case KeyBacking::Software:
      return "software";
    default:
      return "unknown";
  }
}

constexpr wchar_t kImplTypeProperty[] = L"NgcKeyImplType";
constexpr DWORD kImplTypeHardware = 0x1;
constexpr DWORD kImplTypeSoftware = 0x2;

// An access violation in the property's handler must cost an Unknown and not the process: the
// property is not documented, and nothing says how its handler treats a call it does not expect.
// Any other fault goes on. No C++ objects in here — structured exception handling does not unwind
// them.
SECURITY_STATUS GuardedGetProperty(NCRYPT_HANDLE object, const wchar_t* property, PBYTE output,
                                   DWORD capacity, DWORD* size) {
  __try {
    return NCryptGetProperty(object, property, output, capacity, size, 0);
  } __except (GetExceptionCode() == EXCEPTION_ACCESS_VIOLATION ? EXCEPTION_EXECUTE_HANDLER
                                                              : EXCEPTION_CONTINUE_SEARCH) {
    return static_cast<SECURITY_STATUS>(GetExceptionCode());
  }
}

KeyBacking BackingOfKey(NCRYPT_PROV_HANDLE provider, const NCryptKeyName* entry) {
  NCRYPT_KEY_HANDLE key = 0;
  SECURITY_STATUS status =
      NCryptOpenKey(provider, &key, entry->pszName, entry->dwLegacyKeySpec, NCRYPT_SILENT_FLAG);
  if (status != ERROR_SUCCESS) {
    return KeyBacking::Unknown;
  }

  DWORD implementation = 0;
  DWORD size = 0;
  status = GuardedGetProperty(key, kImplTypeProperty, reinterpret_cast<PBYTE>(&implementation),
                              sizeof(implementation), &size);
  NCryptFreeObject(key);
  if (status != ERROR_SUCCESS || size != sizeof(implementation)) {
    return KeyBacking::Unknown;
  }

  bool isHardware = (implementation & kImplTypeHardware) != 0;
  bool isSoftware = (implementation & kImplTypeSoftware) != 0;
  if (isHardware == isSoftware) {
    return KeyBacking::Unknown;
  }
  return isHardware ? KeyBacking::Hardware : KeyBacking::Software;
}

// Found by listing: the full name carries the user's SID and a scope around ours. Two keys with
// our name in theirs cannot be told apart, and answer Unknown.
KeyBacking BackingOfCredential(std::wstring_view credentialName) {
  NCRYPT_PROV_HANDLE provider = 0;
  if (NCryptOpenStorageProvider(&provider, MS_NGC_KEY_STORAGE_PROVIDER, 0) != ERROR_SUCCESS) {
    return KeyBacking::Unknown;
  }

  KeyBacking backing = KeyBacking::Unknown;
  int matchCount = 0;
  NCryptKeyName* entry = nullptr;
  PVOID enumeration = nullptr;
  while (NCryptEnumKeys(provider, nullptr, &entry, &enumeration, NCRYPT_SILENT_FLAG) ==
         ERROR_SUCCESS) {
    if (entry->pszName != nullptr &&
        std::wstring_view(entry->pszName).find(credentialName) != std::wstring_view::npos) {
      matchCount++;
      backing = matchCount == 1 ? BackingOfKey(provider, entry) : KeyBacking::Unknown;
    }
    NCryptFreeBuffer(entry);
    entry = nullptr;
  }

  if (enumeration != nullptr) {
    NCryptFreeBuffer(enumeration);
  }
  NCryptFreeObject(provider);
  return backing;
}

std::string HresultMessage(const char* operation, HRESULT code) {
  char buffer[64];
  snprintf(buffer, sizeof(buffer), "%s failed with HRESULT 0x%08lX", operation,
           static_cast<unsigned long>(code));
  return buffer;
}

class Worker : public Napi::AsyncWorker {
 public:
  Worker(Napi::Env env, const char* operation, Task task, Resolve resolve)
      : Napi::AsyncWorker(env),
        deferred_(Napi::Promise::Deferred::New(env)),
        operation_(operation),
        task_(std::move(task)),
        resolve_(std::move(resolve)) {}

  Napi::Promise Promise() { return deferred_.Promise(); }

 protected:
  void Execute() override {
    try {
      outcome_ = task_();
    } catch (const winrt::hresult_error& error) {
      SetError(HresultMessage(operation_, error.code()));
    } catch (...) {
      SetError(std::string(operation_) + " failed");
    }
  }

  void OnOK() override {
    Napi::Env env = Env();
    Napi::HandleScope scope(env);
    deferred_.Resolve(resolve_(env, outcome_));
  }

  void OnError(const Napi::Error& error) override {
    Napi::HandleScope scope(Env());
    deferred_.Reject(error.Value());
  }

 private:
  Napi::Promise::Deferred deferred_;
  const char* operation_;
  Task task_;
  Resolve resolve_;
  Outcome outcome_;
};

Napi::Value Queue(Napi::Env env, const char* operation, Task task, Resolve resolve) {
  auto* worker = new Worker(env, operation, std::move(task), std::move(resolve));
  worker->Queue();
  return worker->Promise();
}

Napi::Value ResolveFlag(Napi::Env env, const Outcome& outcome) {
  return Napi::Boolean::New(env, outcome.flag);
}

Napi::Value ResolveUndefined(Napi::Env env, const Outcome&) { return env.Undefined(); }

Napi::Value ResolveKeyBacking(Napi::Env env, const Outcome& outcome) {
  return Napi::String::New(env, outcome.keyBacking);
}

Napi::Value ResolveSignResult(Napi::Env env, const Outcome& outcome) {
  Napi::Object result = Napi::Object::New(env);
  result.Set("status", Napi::String::New(env, outcome.status));
  if (outcome.status == "signed") {
    result.Set("signature", Napi::Buffer<uint8_t>::Copy(env, outcome.signature.data(),
                                                        outcome.signature.size()));
    result.Set("publicKey", Napi::Buffer<uint8_t>::Copy(env, outcome.publicKey.data(),
                                                        outcome.publicKey.size()));
  }
  return result;
}

// A retrieval status in the vocabulary the store understands; "signed" is set by the caller.
const char* StatusOf(KeyCredentialStatus status) {
  switch (status) {
    case KeyCredentialStatus::Success:
      return "signed";
    case KeyCredentialStatus::UserCanceled:
    case KeyCredentialStatus::UserPrefersPassword:
      return "cancelled";
    case KeyCredentialStatus::NotFound:
      return "notFound";
    default:
      return "failed";
  }
}

HWND WindowOf(const Napi::Value& value) {
  if (!value.IsBuffer()) {
    return nullptr;
  }
  Napi::Buffer<uint8_t> buffer = value.As<Napi::Buffer<uint8_t>>();
  if (buffer.Length() != sizeof(HWND)) {
    return nullptr;
  }
  HWND window = nullptr;
  memcpy(&window, buffer.Data(), sizeof(HWND));
  return window;
}

std::vector<uint8_t> BytesOf(const IBuffer& buffer) {
  winrt::com_array<uint8_t> bytes;
  CryptographicBuffer::CopyToByteArray(buffer, bytes);
  return std::vector<uint8_t>(bytes.begin(), bytes.end());
}

// The Hello dialog belongs to another process, and Windows does not let that process take the
// foreground from ours: after the first prompt of a launch it opens behind the app and only
// flashes in the taskbar, and a wrong PIN sends it back there. Whenever one of our own windows
// holds the foreground while the dialog is up, we hand it over; a user who switched to another
// application is not dragged back. KeePassXC and Bitwarden find the dialog the same way.
// The completion handler is assigned exactly once: an operation refuses a second one with
// E_ILLEGAL_DELEGATE_ASSIGNMENT, which is what wait_for() in a loop, or get() after it, runs into.
template <typename Operation>
auto AwaitPrompt(Operation operation) {
  winrt::handle done{CreateEventW(nullptr, TRUE, FALSE, nullptr)};
  winrt::check_bool(static_cast<bool>(done));
  operation.Completed([event = done.get()](auto&&, AsyncStatus) { SetEvent(event); });

  while (WaitForSingleObject(done.get(), 200) == WAIT_TIMEOUT) {
    HWND prompt = FindWindowW(L"Credential Dialog Xaml Host", nullptr);
    if (prompt == nullptr) {
      continue;
    }
    DWORD foregroundProcess = 0;
    GetWindowThreadProcessId(GetForegroundWindow(), &foregroundProcess);
    if (foregroundProcess == GetCurrentProcessId()) {
      SetForegroundWindow(prompt);
    }
  }

  return operation.GetResults();
}

Napi::Value IsSupported(const Napi::CallbackInfo& info) {
  return Queue(
      info.Env(), "IsSupportedAsync",
      [] {
        Outcome outcome;
        outcome.flag = KeyCredentialManager::IsSupportedAsync().get();
        return outcome;
      },
      ResolveFlag);
}

// sign(credentialName, mode, challenge, windowHandle): the credential is created on the first
// launch and opened afterwards, and the signature is what the store derives its file key from.
// A first launch needs a TPM 2.0 in the machine — HasTpm2, asked before the prompt; a later launch
// opens a credential that already passed, and a transient failure there must not lock an
// initialised store. The public key goes with the signature, for the store to check the
// signature's scheme before it seals anything under it.
// The window handle is accepted for parity with the consent prompt; the key credential API takes
// none, which is why its dialog is brought forward by AwaitPrompt instead.
Napi::Value Sign(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 3 || !info[0].IsString() || !info[1].IsString() || !info[2].IsBuffer()) {
    Napi::TypeError::New(env, "sign(credentialName: string, mode: string, challenge: Buffer, windowHandle)")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::string name = info[0].As<Napi::String>().Utf8Value();
  std::string mode = info[1].As<Napi::String>().Utf8Value();
  Napi::Buffer<uint8_t> challengeBuffer = info[2].As<Napi::Buffer<uint8_t>>();
  std::vector<uint8_t> challenge(challengeBuffer.Data(), challengeBuffer.Data() + challengeBuffer.Length());

  return Queue(
      env, "RequestSignAsync",
      [name, mode, challenge] {
        Outcome outcome;
        winrt::hstring credentialName = winrt::to_hstring(name);

        if (mode == "create" && !HasTpm2()) {
          outcome.status = "unsupported";
          return outcome;
        }

        KeyCredentialRetrievalResult retrieval =
            mode == "create"
                ? AwaitPrompt(KeyCredentialManager::RequestCreateAsync(
                      credentialName, KeyCredentialCreationOption::FailIfExists))
                : KeyCredentialManager::OpenAsync(credentialName).get();

        if (retrieval.Status() != KeyCredentialStatus::Success) {
          outcome.status = StatusOf(retrieval.Status());
          return outcome;
        }

        KeyCredential credential = retrieval.Credential();

        // Read before a signature exists, and never the reason one is lost: without the key the
        // store refuses to seal a new header and opens an existing one as before.
        try {
          outcome.publicKey = BytesOf(credential.RetrievePublicKey(
              CryptographicPublicKeyBlobType::X509SubjectPublicKeyInfo));
        } catch (const winrt::hresult_error&) {
          outcome.publicKey.clear();
        }

        IBuffer input = CryptographicBuffer::CreateFromByteArray(
            winrt::array_view<const uint8_t>(challenge.data(), challenge.data() + challenge.size()));
        auto signing = AwaitPrompt(credential.RequestSignAsync(input));

        outcome.status = StatusOf(signing.Status());
        if (signing.Status() == KeyCredentialStatus::Success) {
          outcome.signature = BytesOf(signing.Result());
        }
        return outcome;
      },
      ResolveSignResult);
}

// readKeyBacking(credentialName): "hardware", "software" or "unknown". It never fails: the store
// warns on the answer and refuses on none of them.
Napi::Value ReadKeyBacking(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsString()) {
    Napi::TypeError::New(env, "readKeyBacking(credentialName: string)")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::string name = info[0].As<Napi::String>().Utf8Value();

  return Queue(
      env, "ReadKeyBacking",
      [name] {
        Outcome outcome;
        try {
          winrt::hstring credentialName = winrt::to_hstring(name);
          outcome.keyBacking = NameOf(BackingOfCredential(std::wstring_view(credentialName)));
        } catch (...) {
          outcome.keyBacking = NameOf(KeyBacking::Unknown);
        }
        return outcome;
      },
      ResolveKeyBacking);
}

// verifyPresence(windowHandle, message): the consent dialog, parented to our window through the
// desktop interop factory so it opens over the app rather than behind it.
Napi::Value VerifyPresence(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2 || !info[1].IsString()) {
    Napi::TypeError::New(env, "verifyPresence(windowHandle, message: string)")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }

  HWND window = WindowOf(info[0]);
  std::string message = info[1].As<Napi::String>().Utf8Value();

  return Queue(
      env, "RequestVerificationAsync",
      [window, message] {
        Outcome outcome;
        winrt::hstring text = winrt::to_hstring(message);
        UserConsentVerificationResult result = UserConsentVerificationResult::DeviceNotPresent;

        if (window == nullptr) {
          result = UserConsentVerifier::RequestVerificationAsync(text).get();
        } else {
          auto factory =
              winrt::get_activation_factory<UserConsentVerifier, ::IUserConsentVerifierInterop>();
          IAsyncOperation<UserConsentVerificationResult> operation{nullptr};
          winrt::check_hresult(factory->RequestVerificationForWindowAsync(
              window, static_cast<HSTRING>(winrt::get_abi(text)),
              winrt::guid_of<IAsyncOperation<UserConsentVerificationResult>>(),
              winrt::put_abi(operation)));
          result = operation.get();
        }

        outcome.flag = result == UserConsentVerificationResult::Verified;
        return outcome;
      },
      ResolveFlag);
}

Napi::Value DeleteCredential(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsString()) {
    Napi::TypeError::New(env, "deleteCredential(credentialName: string)")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::string name = info[0].As<Napi::String>().Utf8Value();

  return Queue(
      env, "DeleteAsync",
      [name] {
        KeyCredentialManager::DeleteAsync(winrt::to_hstring(name)).get();
        return Outcome{};
      },
      ResolveUndefined);
}

// SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE: enough to wait for the
// process, to list it and to end it, and nothing that reads its memory or runs code in it.
constexpr wchar_t kUserAccess[] = L"0x101001";

DWORD CurrentUserSid(std::wstring& sid) {
  HANDLE token = nullptr;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) {
    return GetLastError();
  }

  DWORD size = 0;
  GetTokenInformation(token, TokenUser, nullptr, 0, &size);
  std::vector<uint8_t> user(size);
  BOOL isRead = GetTokenInformation(token, TokenUser, user.data(), size, &size);
  DWORD error = isRead ? ERROR_SUCCESS : GetLastError();
  CloseHandle(token);

  if (error != ERROR_SUCCESS) {
    return error;
  }

  LPWSTR text = nullptr;
  if (!ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(user.data())->User.Sid, &text)) {
    return GetLastError();
  }

  sid = text;
  LocalFree(text);
  return ERROR_SUCCESS;
}

// A protected DACL that lists who may do what, instead of the default "the user may do anything".
// The OWNER RIGHTS entry matters as much as the user's: without it the owner keeps an implicit
// WRITE_DAC and puts the old access back. SYSTEM and administrators keep full access — they can
// take it anyway. Handles that are already open are not affected, which is what keeps Chromium's
// own handles to its children working.
DWORD RestrictProcess(HANDLE process) {
  std::wstring sid;
  DWORD error = CurrentUserSid(sid);
  if (error != ERROR_SUCCESS) {
    return error;
  }

  std::wstring sddl = L"D:P(A;;";
  sddl += kUserAccess;
  sddl += L";;;";
  sddl += sid;
  sddl += L")(A;;";
  sddl += kUserAccess;
  sddl += L";;;OW)(A;;GA;;;SY)(A;;GA;;;BA)";

  PSECURITY_DESCRIPTOR descriptor = nullptr;
  if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(), SDDL_REVISION_1,
                                                            &descriptor, nullptr)) {
    return GetLastError();
  }

  BOOL isPresent = FALSE;
  BOOL isDefaulted = FALSE;
  PACL dacl = nullptr;
  if (!GetSecurityDescriptorDacl(descriptor, &isPresent, &dacl, &isDefaulted) || !isPresent) {
    error = GetLastError();
    LocalFree(descriptor);
    return error == ERROR_SUCCESS ? ERROR_INVALID_SECURITY_DESCR : error;
  }

  error = SetSecurityInfo(process, SE_KERNEL_OBJECT,
                          DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION, nullptr,
                          nullptr, dacl, nullptr);
  LocalFree(descriptor);
  return error;
}

// protectProcess(processId: number | null): null is this process. Synchronous: it is two system
// calls, and the caller wants it done before anything secret is in memory.
Napi::Value ProtectProcess(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !(info[0].IsNumber() || info[0].IsNull())) {
    Napi::TypeError::New(env, "protectProcess(processId: number | null)")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }

  DWORD error = ERROR_SUCCESS;

  if (info[0].IsNull()) {
    error = RestrictProcess(GetCurrentProcess());
  } else {
    HANDLE process = OpenProcess(WRITE_DAC, FALSE, info[0].As<Napi::Number>().Uint32Value());
    if (process == nullptr) {
      error = GetLastError();
    } else {
      error = RestrictProcess(process);
      CloseHandle(process);
    }
  }

  if (error != ERROR_SUCCESS) {
    char message[64];
    snprintf(message, sizeof(message), "protectProcess failed with error %lu",
             static_cast<unsigned long>(error));
    Napi::Error::New(env, message).ThrowAsJavaScriptException();
  }

  return env.Undefined();
}

// WinRT needs COM on the calling thread, and a libuv worker has no apartment of its own: keeping
// the process-wide MTA alive once makes every worker an implicit member of it. The cookie is
// never decremented — the module lives as long as the process.
Napi::Object Init(Napi::Env env, Napi::Object exports) {
  CO_MTA_USAGE_COOKIE cookie = nullptr;
  CoIncrementMTAUsage(&cookie);

  exports.Set("isSupported", Napi::Function::New(env, IsSupported));
  exports.Set("sign", Napi::Function::New(env, Sign));
  exports.Set("readKeyBacking", Napi::Function::New(env, ReadKeyBacking));
  exports.Set("verifyPresence", Napi::Function::New(env, VerifyPresence));
  exports.Set("deleteCredential", Napi::Function::New(env, DeleteCredential));
  exports.Set("protectProcess", Napi::Function::New(env, ProtectProcess));
  return exports;
}

}  // namespace

NODE_API_MODULE(hello, Init)
