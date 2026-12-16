---
paths:
  - 'apps/desktop/native/windows-security/**'
  - 'apps/desktop/src/main/plugins/windows-security/**'
  - 'apps/desktop/src/main/store/windows/**'
  - 'apps/desktop/src/main/store/secret-backend.ts'
  - 'apps/desktop/src/main/store/macos/keychain-backend.ts'
  - 'apps/desktop/src/renderer/features/secret-store/**'
  - 'apps/desktop/windows/**'
  - 'apps/desktop/test/main/store/windows/**'
  - '.github/workflows/desktop-build-windows.yml'
---

# The desktop secret store (Windows)

The Windows half of `desktop-secret-store.md`: the same two scopes, the same IPC, the same
renderer gate, and a different thing underneath. Read the macOS file first — what is not restated
here is the same there.

**Nothing on Windows is scoped to our code signature.** DPAPI, Credential Manager, TPM keys and
Windows Hello keys all belong to the *user*; a full-trust MSIX gets a package identity and no
isolation from other processes of the same user, and the one scope that is per package — the
AppContainer — cannot run Electron. So the trust boundary here is **"code running as the user, plus
a Windows Hello prompt the user answers"**, not "code with our signature". The memory of our
processes is readable by any process of the same user by default, which macOS forbids without
root; "Process protection" below narrows that default and does not turn it into a boundary.

## Decisions in force

The short form; each has its section below.

1. **Hello is the only factor**, and the key of each scope is sealed in the TPM under a policy that
   only a signature of one Hello key satisfies (2026-12-02, 2026-11-29, 2026-12-15).
2. **What refuses must be documented.** A first launch refuses on facts about the machine that a
   documented call establishes: no TPM 2.0, by `Tbsi_GetDeviceInfo` — a TPM 1.2 refuses too
   (2026-12-10) — or a TPM that does not pass the check of "The TPM is checked before a store is
   created", made of TPM 2.0 Library commands through `Tbsip_Submit_Command` (2026-12-15).
3. **Undocumented Windows behaviour may warn and never refuses.** Where Hello keeps this key —
   `NgcKeyImplType` — is undocumented, so a software key, and a key whose backing did not read,
   are let in behind one warning page when the store is created (2026-12-10).
4. **The warning states and does not advise.** One text for both cases, no instruction to remove
   the PIN — that takes the keys of every other app with it — and a "Learn more" to the article of
   the consent page. The wording belongs to the content team (2026-12-10).
5. **The attestation is not used**: it refuses good machines and proves nothing we verify
   (2026-12-10).
6. **The TPM keeps the key and verifies the signature itself.** The data key of a scope is what
   an HMAC key the TPM made answers for the scope's label, and the TPM answers only in a session
   where it verified a fresh Hello signature (`TPM2_PolicySigned`). The signature is a proof and no
   longer key material: it need not be the same twice, and either RSA scheme will do (2026-12-15;
   until then the store wrapped a key under the signature and needed it byte-identical forever).
7. **The machine is checked when a store is created and never after.** A later launch checks no
   TPM, no key backing and no scheme: a refusal there would lock a store with data in it. What an
   opening does check is the header — against the template and against the credential — and only
   what is known for certain answers `mismatch`; every other refusal is `failed` and a retry.
8. **What a user does to their own Hello is theirs**: a TPM turned off before the PIN was set, a
   PIN reset, a cleared TPM. The store answers with the warning, or with `lost` and the recovery
   phrase, and does not try to prevent it.
9. **A change of the signature scheme by Windows is covered between the two RSA schemes and
   accepted beyond them.** A store opens under RSASSA-PKCS1-v1_5 and under RSASSA-PSS alike, and
   a TPM that does not verify both refuses the store at its creation. A Hello key that is not RSA,
   or a signature that is neither scheme, refuses a new store and answers `failed` — not the erase
   screen — on an existing one.
10. **The key is made by the TPM, never by us.** Sealing a key of ours under the same policy would
    let any process of the user seal a key it knows and put its header in place of ours
    ("Why the TPM makes the key" below) (2026-12-15).

## The design

One backend per platform, chosen once in `src/main/store/secret-backend.ts`, behind `SecretBackend`
(`store/types.ts`): the two secret scopes as `Store`s, an `openEncrypted`, an `eraseSecretStores`, and the presence
check. `KeychainBackend` is macOS — unlocked from the start, Touch ID as the presence check.
`SealedBackend` is Windows, and it seals the two scopes under **two different keys**:
`encrypted` under one opened at launch and held until quit, `secureEncrypted` under one opened for
the length of a sensitive action and wiped after it ("Two keys" below).

- a **Windows Hello `KeyCredential`**, one per install, named `com.safely.wallet-desktop.<installId>`
  where `installId` is random and lives in the header. The key is non-exportable, and TPM-backed
  wherever Hello keeps its keys in the TPM ("A TPM 2.0 is required" below), and every signature
  it makes raises the Hello prompt — PIN, fingerprint or face, whichever the user set up. Created
  with `FailIfExists` on the first launch, opened afterwards;
- a **key the TPM made**, one per header: an HMAC key (`TPM_ALG_KEYEDHASH`, SHA-256) created by
  `TPM2_Create` under the storage root key Windows provisions (`0x81000001`, an empty password),
  with nothing of ours going in as its secret. Its attributes are `fixedTPM | fixedParent |
  sensitiveDataOrigin | adminWithPolicy | noDA | sign` with `userWithAuth` clear — it never leaves
  this TPM, its secret is the TPM's own, and no password uses it — and its policy is
  `PolicySigned(the name of the credential's public key, policyRef)`. The header holds the two
  blobs `TPM2_Create` answers, the private one wrapped by the TPM, and nothing secret
  (`derivation-key.ts` is the template and the check against it);
- the **data key** of a scope is `TPM2_HMAC(that key, label)`, used as the AES-256-GCM key as it
  comes. The label is `keyInfo ‖ 0x00 ‖ installId` with a `keyInfo` per scope
  (`safely-desktop-hello-encrypted`, `safely-desktop-hello-secure-encrypted`), and
  `policyRef` is its SHA-256. Both headers are under the one credential, and the label is what
  keeps them apart: a signature asked for one scope satisfies no policy of the other, and a
  header moved under the other name answers `mismatch`;
- an **opening**: `TPM2_Load` of the header's object; `TPM2_StartAuthSession` for a policy session,
  which answers a nonce; Hello signs `nonce ‖ 00000000 ‖ policyRef` — the prompt; `TPM2_LoadExternal`
  of the public key Hello answered with; `TPM2_PolicySigned`, where the TPM verifies the signature;
  `TPM2_HMAC` in that session. The nonce is new every time, so a signature seen once opens nothing
  later. The TPM has to be told which scheme a signature is in, and `tpmSignatureOf` finds out by
  verifying it in Node first: RSASSA or RSAPSS, any salt length. A creation is the same with
  `TPM2_Create` in place of the load, after the check of the machine below. `tpm-data-key.ts`
  holds both, `hello-sealed-key.ts` joins them to Hello and to the header. A `HelloSealedKey` is
  of one scope, and the scope is in its type: a session takes only the key of its own scope, so
  the two cannot be swapped where the backend is put together. The scope also says whether a
  creation makes the credential (`encrypted`) or seals under the one that exists
  (`secureEncrypted`);
- **what an opening checks before it trusts a header**, because the header is a file any process
  of the user can write: the public area is the template field for field, with only the policy
  and the TPM's own public id free; the TPM loads the object (it refuses one of another TPM or an
  edited one); and the policy equals the one **recomputed from the public key Hello answers with**
  and our label — never one read from the file. The name of that key is computed in
  `signed-policy.ts` and is frozen by a fixture: a change in how it is computed turns every
  healthy store into `mismatch`. A public key that did not read, or is not an RSA key, is no
  proof of anything about the header and answers `failed`;
- **one AES-256-GCM blob per scope**, not an item per key: with clear key names and a ciphertext
  per item, a file edit could drop one entry or roll one back without any key. Whole-file rollback is what
  remains, and it is undetected. The blob is the whole scope map as JSON, a random nonce per write,
  the scope name and format version as associated data, written through `JsonStore` with the
  `SealedCodec` (`store/windows/sealed-codec.ts`) — the same write-through, atomic rename and serialised
  mutations as `regular.json`;
- the files, under `userData/store/`: `sealed-encrypted-key.json` and `sealed-secure-encrypted-key.json` (the two
  headers, nothing secret in them), `sealed-encrypted.json`, `sealed-secure-encrypted.json`. Under
  the Store install `userData` is `%LOCALAPPDATA%\Packages\<package family>\LocalCache`.

The logic is TypeScript in main, not the addon: the addon (`native/windows-security`, C++/WinRT,
N-API; named for what it wraps, because Hello is only part of it) knows five things about Hello — `isSupported`, `sign`, `readKeyBacking`, `verifyPresence`,
`deleteCredential` — plus `protectProcess`, and three about the TPM: `openTpm`, `submitTpmCommand`
and `closeTpm`. Those are a TBS context and a pass-through: the commands are built and parsed in
`store/windows/tpm/` (`tpm-commands.ts`), and the addon checks only that a command is one of the
eight the store uses — `ReadPublic`, `LoadExternal`, `Create`, `Load`, `StartAuthSession`,
`PolicySigned`, `HMAC`, `FlushContext` — so code that reaches the addon some other way gets no
general channel to the TPM. A context is opened per operation (`using commands = TpmCommands.open(…)`, the only way to get
a `TpmCommands`) and leaving the block closes it, which flushes
whatever the operation loaded, on every path; the context is an opaque tagged value JavaScript
cannot forge. A policy session is not continued: the TPM flushes it with the `HMAC` it authorised,
so an operation has one loaded at a time, of the three a TPM has to have room for. Nothing of it crosses IPC. A data key in main's JavaScript heap is exactly as
exposed as one in C++ in the same process, and the TypeScript half is what the tests cover:
`test/main/store/windows/sealed-backend.test.ts` with `fake-hello.ts` as the signer, and
`test/main/store/windows/tpm/` against `fake-tpm.ts`, a byte-level model of the eight commands.
With `SAFELY_SWTPM=host:port` and `--no-file-parallelism` the same suites run against swtpm, a
real TPM 2.0 implementation — the model is only as good as the last such run.

### Why the TPM makes the key

The first form of this design sealed a random key of ours (`TPM2_Create` with the key as data,
`TPM2_Unseal` in the policy session). It has a hole: the policy is made of public values, so any
process of the user can seal a key **it knows** under the same policy and write that header over
ours. Nothing prompts; the next launch opens the attacker's key and encrypts everything new under
it. With `sensitiveDataOrigin` required by the template check the secret is one nobody outside the
TPM ever had, and the worst a swapped header does is open a key nobody knows: the scope blob then
fails to authenticate and reads `CORRUPT` — a denial of service, which deleting the files already
was.

### The TPM is checked before a store is created

`checkSignedPolicy` (`signed-policy-check.ts`) runs the whole creation and an opening with a throwaway
software RSA key before the first prompt: a key created under an RSASSA signature must open under
an RSAPSS one with the same bytes, and must refuse the empty password and a session that verified
nothing. A TPM that fails any of it — or has no storage root key, or sits behind a Windows that
blocks one of the commands (`TPM_E_COMMAND_BLOCKED`) — answers `unsupported` with nothing created.
It is the only place the scheme Windows may move to is tried, which is why it is tried at all: a
store must never be created on a TPM that would refuse it later. It leaves nothing in the TPM, and
the secure scope does not repeat it.

## Two keys — decided 2026-11-29

The first version had one key for both scopes, opened at launch and held until quit, with the
decrypted maps of both scopes cached in main: a memory dump at any moment gave `master_key`,
`vault_key` and `dmk_prv`. The scopes are now sealed apart, by what reads them:

- **`encrypted` — the launch key** (`EncryptedKeySession`). `openEncrypted` runs once per launch, from the
  renderer's `SecretStoreGate` before anything reads a scope, and the data key and the decrypted
  map then stay in main until the process ends. Sync runs under the lock and under a hidden
  window (`desktop-app.md`), reading `SyncKey` from this scope for every snapshot; a key wiped on
  lock would raise Hello prompts from the background or stop the engine.
- **`secureEncrypted` — the secure key** (`SecureEncryptedKeySession`). Never opened at launch. A Hello
  signature over a nonce of the TPM opens it for one action, nothing decrypted is kept between
  calls (a plain `JsonStore`, which has no cache: the file is read and decrypted on every call), and
  the key is zeroed when the action ends. Its key is sealed under the **launch credential** — it reads
  `installId` from the first header and always asks for `open`, so there is still one credential
  per install — and its header is created by the first open for writing, not at launch, together
  with an empty sealed scope file, so the pair is on disk before any value is.

**Which scope may be cached is a type.** `CachedJsonStore` (`store/cached-json-store.ts`) adds the
read cache on top of `JsonStore` and takes either no codec (plain JSON) or one whose `scope` is a
`CacheableScope` (`store/types.ts`: every scope but `secureEncrypted`). `SealedCodec` carries the
scope it already puts into the associated data, so `new CachedJsonStore(path, <the secure codec>)`
does not compile. What the types cannot see is a `SealedCodec` built with the wrong scope name.

So `desktop-app.md`'s "there is no unlocked state in main" is **false on Windows** for the launch
key and everything in `encrypted`; a crash dump of main (WER) can contain it. `crashReporter` stays
off. For `secureEncrypted` the claim is **best effort, not "never in memory"**: the key buffer and
the decrypted blob are zeroed, but the values pass through JSON text, the IPC reply and the hex
string `SecureEncryptedKeyRepository` reads, and strings cannot be zeroed — they live until the
garbage collector reuses the memory. A byte path from the file to the consumer was considered and
left out until a memory dump on real hardware says how long those strings survive; it would close
`master_key` and `vault_key`, not `dmk_prv` (noble's ed25519 turns the scalar into a hex string) and
not a mnemonic.

**When the secure key is closed.** Whoever opened it closes it — there is no timer and no count of
holders. Windows has its own implementation of `IUnlockableSecuredEncryptedStorage`,
`MainProcessUnlockableSecuredEncryptedStorage` (`features/secret-store/`), picked by `rootFactor` in
`SECURE_ENCRYPTED_STORAGES` of `app/AppProviders.tsx`; macOS keeps the shared
`UnlockableSecuredEncryptedStorage` of `@safely/ux`, which knows nothing of opening or closing.
The Windows class has the same single `#isLocked` flag and asks main to open before **every**
operation: a locked instance closes after each one, an unlocked one (`unlock()` or
`UNSAFE_SKIP_SECURITY_CHECK_unlock()`) only on `[Symbol.dispose]`, and main answers an open of a
key it already holds with no prompt. That is what makes one action one prompt: `master_key` and
`vault_key` read in the same `using` block share one opening. The dispose closes even an instance
that was never unlocked, because it may arrive while the prompt of `unlock()` is still up; main
then fails that opening (below) instead of leaving a key nobody will close. Main also closes when
the renderer navigates or dies (`main/index.ts`), and a close that arrives while the prompt is up
wins over the opening.

The words are fixed: the secure key is *opened* and *closed* (`openSecureEncrypted` /
`closeSecureEncrypted`), and "lock" is left to the app lock and to the security check of
`UnlockableSecuredEncryptedStorage`. A *store* is main's backing store and whatever addresses it over
the bridge (`secretStore`); a *storage* is an `IStorage` /
`ITreeStorage` in the renderer and `@safely/ux` (`secureEncryptedStorage`, `getSecureEncrypted`).

A count of holders was tried and removed: no flow keeps two storages unlocked at once, so the count
guarded nothing, and one instance that was never disposed kept the key in main until reload. The
accepted cost is that two instances alive together would close under each other — the second one
prompts again, or fails if its opening was already queued. The one known case is adding a Flame
devnet wallet on an account whose `account-data-key` is missing (two prompts instead of one).

The two sign-in flows keep their storage in a ref for the whole pairing (`useOnboardingFlow`,
`useAccountFlow`): the ref is set before the prompt so closing the flow reaches it, a second start
while one is running is ignored, and a call that finds another storage in the ref leaves it alone.

**What `UNSAFE_SKIP_SECURITY_CHECK_unlock()` means here.** On macOS and mobile it means "no user
interaction". On Windows it skips nothing: the call itself is synchronous and raises no prompt,
but the store cannot be read without the signature, so the first operation after it on an existing
`secureEncrypted` raises Hello, whatever the flag says.
That is why sign-in now derives the account data key while its storage is still open
(`useCreateExistingAccountConnector`, `packages/sync/doc/spec.md` §1.4): the lazy derivation in
`AccountDataKey` would otherwise raise a prompt in the background after the pairing, and a user
taught to approve prompts they did not cause is the attack in "a prompt the user answers for
someone else" below. The lazy path stays for accounts that predate the key on the other platforms;
on Windows it is reachable only when the app dies between the pairing and the write. The desktop
onboarding sign-in does not open the store ahead of time: its prompt comes with the first write,
when the other device has scanned the code — an asynchronous unsafe unlock or an early open on the
click were both turned down (2026-12-03). The
read-only credential of the onramps (`useReadOnlyRequestSigner`) still reads lazily — one prompt
per portfolio the first time the exchange is opened; the feature is on its way out.

**Reading `secureEncrypted` asks for the key's own signature**, and everything else that needs a
check asks for the presence check bound to no key. The first is the storage's own business: the
Windows class takes no `Security` at all — the prompt of `openSecureEncrypted` is its check, and
a scope never written (`absent`) is answered as empty with no prompt. The second is
`securityGate`, `IAppContext.security`, what `useSecurityCheck` reaches — the settings screen, a
wallet removal, a device archive. On Windows it is `deviceCredentialSecurityGate`: the presence
check, and a `SecurityCheckCancelledError` when it is not satisfied ("Hello is the only factor"
below).

`openEncrypted` is single-flight and idempotent: a reload or a second retry while the prompt is up joins
the pending one, and once the key is held the answer is `opened` with `isPresenceVerified: false`
and no prompt. It takes no payload — the credential name, what is signed, the TPM commands and the window handle never
cross IPC. Main waits for the window to be shown before asking for a signature: the window is
created hidden, and a prompt raised before `ready-to-show` has nothing to sit over. `openSecureEncrypted`
takes one boolean, `isWrite`, and is serialised the same way.

A cold start that answered the prompt is the unlock (`SecretStoreSession`, held by the gate and
read once by `DeviceCredentialLock`): the app comes up unlocked, with no second prompt. A renderer
reload finds the key already held — `isPresenceVerified: false` — and so comes up locked.

The **presence check that is bound to no key** — `UserConsentVerifier` through the same
`safely:biometry:*` channels — is what the lock after a background transition and `securityGate`
use. `SealedBackend` answers false when the platform call itself fails, as `KeychainBackend` does.
Its copy is chosen once, in `features/biometry/biometry-texts.ts`; `biometry.presence` is a full
sentence because, unlike macOS, Windows prints the message as given.

## Hello is the only factor: no app passcode, no biometry setting — decided 2026-12-02

Windows only; macOS keeps the passcode, the lockout and the Touch ID toggle as they are.

- **The lock is always on** and no setting turns it off. There is no lock screen of its own: the
  Hello prompt is the lock, over an empty window.
    - At a cold start it is the prompt of `openEncrypted`, and answering it is the unlock — one
      prompt, never a second screen after it.
    - After a background transition the launch key is still held ("Two keys" stands), so the lock
      is the key-less presence check, raised by itself when the window is active again.
    - A closed prompt shows the gate's page in its `cancelled` state — "Unlock to continue" and
      retry — in both cases. Erasing stays where it is, on `lost` and `mismatch` only: Hello cannot
      be forgotten the way a passcode is, and a reset PIN already lands there.
- **There is no app passcode.** Onboarding skips the step that creates one; nothing on Windows
  shows the keypad, and the lockout has nothing to count.
- **There is no biometry setting** — neither the onboarding step nor the toggle in the settings.
  The Security section loses the lock-screen toggle, the Hello toggle, the passcode change and the
  warning row about resetting Hello — that warning belongs to the consent page of the first run
  alone — and keeps only "Erase app data and log out".
- **A security check before a sensitive action always raises Hello** — the settings screen, a
  wallet removal, a device archive, the same as a read of `secureEncrypted`. A closed prompt is a
  cancelled check; there is nothing to fall back to.

**Where it lives.** `rootFactor` (`src/renderer/shared/root-factor.ts`) answers `appPasscode` or
`deviceCredential` per OS, once, and each place that differs is a pair of implementations keyed by
it — never an `if` on `platform.os` inside a shared one: `SECURITY_GATES` and
`SECURE_ENCRYPTED_STORAGES` in `app/AppProviders.tsx`,
`APP_LOCKS` in `features/app-lock` (`DeviceCredentialLock` next to the passcode one),
`SECURITY_SECTIONS` in `features/security`, and the `rootFactor` discriminant of `SecuritySettings`'
props in `web-ui`. `useOnboardingFlow` creates the account straight from the chosen source instead
of opening the passcode step, and `OnboardingGuard` asks for the account alone.

`DeviceCredentialLock` renders nothing while the prompt is up and the gate's page after a refusal.
It asks once per return from the background: the Hello dialog takes the focus and gives it back,
so asking on every `active` would ask again right after a refusal. It locks on every background
transition main reports, with or without an account.

## A TPM 2.0 is required, a software key is warned about — decided 2026-12-10

The store's own keys are in the TPM, so a machine without one has nowhere to keep them. What the
warning is about is Hello's key: without a TPM behind it, it is a file under the PIN, and a copied
NGC container can be attacked offline with no anti-hammering. That no longer opens the store by
itself — the data key comes only out of this machine's TPM — but whoever has the machine and the
PIN has everything, and the PIN is then only as strong as its digits. Three checks, and the last
one warns instead of refusing:

- **the TPM does what the store needs** — "The TPM is checked before a store is created" above;

- **the machine has a TPM 2.0** — `Tbsi_GetDeviceInfo`, a documented call, asked by `sign` on the
  first launch before the prompt; without one, or with a TPM 1.2, it answers `unsupported`. It says
  a TPM exists, not where Hello keeps a particular key;
- **where Hello keeps this key** — the `NgcKeyImplType` property of the key in the "Microsoft
  Passport Key Storage Provider", the value `certutil -csp NGC -key -v` prints: bit 1 hardware,
  bit 2 software, `0x20` isolated by VBS on top. `readKeyBacking` of the addon reads it, and
  `createKey` asks once, after the header is written: a read that fails answers `unknown`, and one
  that takes the process down has cost a launch and the warning, not the store. No later launch
  and no secure action asks. Anything but `hardware` — `software`, or `unknown` when the key was
  not found, two keys carry our name, the property did not read, or it says both or neither — is
  let in and warned about: main
  logs which of the two it was, and the open outcome carries `hasKeyWarning`, true only in the
  call that created the store. The gate shows `SecretStoreKeyWarningPage` on it before the app.
  The page has one text for both, which is why the renderer is told only that there is a warning:
  it says the key could not be shown to sit in hardware and advises nothing — removing the PIN,
  the only cure, takes the keys of every other app with it — and its "Learn more" leads to the
  same article as the consent page. The page is not persisted: a reload or a quit before
  "Continue" loses it, and later launches show nothing — the key changes only by erasing the
  store.

The last check does not refuse because the property is **not documented** — no Learn page, no SDK
header, searched 2026-12-10 — though it has been in Windows since 2018 at least with the same
values; what refuses must not hang on it. If Windows ever drops the property, every first launch
shows the warning and nobody is locked out. The cost is accepted: a machine with a TPM
can still have a software Hello key — the TPM was off or failing when the PIN was set, and Windows
does not move the key afterwards (measured 2026-12-10 in the Parallels VM: a vTPM present, the PIN set up again,
`NgcKeyImplType` 2) — and such a machine is let in with the warning.

**The attestation is not used.** Until 2026-12-10 `sign` refused unless
`KeyCredential.GetAttestationAsync` answered `Success` (decided 2026-11-10). On real hardware that
refuses good machines — measured 2026-12-09 on an ASUS laptop, Windows 11 Home 26300, a Pluton TPM
2.0 ready for attestation: the key is `0x21` (hardware, VBS), the attestation answers `NotSupported`
in milliseconds because Windows has no AIK certificate, its enrolment failing with HTTP 404
(`ErrorCode 0x80190194` under `HKLM\SYSTEM\CurrentControlSet\Control\Cryptography\Ngc\AIKCertEnroll`).
A refusal there proves nothing about the key, and nothing ever verified the attestation blob.

A later launch opens a credential that already passed and checks no TPM again: a transient failure
there must not lock an initialised store. A first launch that stops after the credential exists —
the prompt cancelled, the header not written — deletes it best-effort, or every retry would leave
one more in the NGC container. Windows 11 requires a TPM 2.0, so what the TPM 2.0 check excludes is
mostly Windows 10 machines and virtual machines without a vTPM. A Parallels VM with a vTPM passes
it, so the real store can be exercised there.

## The first run asks for consent

Before the first `openEncrypted`, `SecretStoreGate` shows `SecretStoreConsentPage` (`web-ui`): why Hello is
asked at every launch and before important actions, and — as its own block with a mandatory
checkbox — that resetting or turning off Hello loses the data on this PC for good. No consent flag
is stored: "first run" is `SecretBackend.areSecretStoresInitialised()` answering false, the same rule `openEncrypted` applies (no header
and no scope data), so the page comes back after an erase and never shows over existing data, where
a missing header is `lost`. The copy says "reset or turn off", not "change": changing the PIN should
keep the key, and that is still to be measured.

The description ends in a "Learn more" link to `references.windows_hello_learn_more_url` of the
boot config — optional in the schema, and the link is absent while the config does not carry it.
Reading it makes this page the first thing that waits for the boot config on a first run, which is
why the `Suspense` of `app/AppProviders.tsx` sits above `SecretStoreGate` and not inside it: the
page suspends, and a boundary below the gate would not catch it. The desktop passes no loader, so
the window stays empty until the config arrives, as it does while the gate is pending; with no
network the error screen comes here rather than one screen later, on welcome, which reads the same
config.

## Unlock outcomes

| Outcome | When | What the gate shows |
| --- | --- | --- |
| `opened` | the TPM verified the signature and answered the key, or the key was already held | the app; after the key warning when this call created the store on a key not known to be in hardware |
| `unsupported` | no Hello PIN set up, Hello disabled by policy, no TPM 2.0 in the machine; when a header would be created: a TPM that does not pass its check, a Hello key that is not RSA of 2048 bits or more, or a signature in neither RSA scheme | "Windows Hello is required", retry only |
| `cancelled` | the user closed the prompt | retry |
| `failed` | a transient platform failure; a header or scope file that cannot be read for a reason other than absence; **any refusal of the TPM, or of Windows in front of it, that is not listed under `mismatch`** — a signature the TPM did not verify (`TPM_RC_SIGNATURE`), a missing storage root key, a blocked command, a code nobody listed — logged as an error | retry |
| `lost` | the credential answers `NotFound` while a header exists; the header is missing or unreadable while scope files exist | erase and sign in again |
| `mismatch` | the header is not of this TPM and this credential, for certain: its public area is not the template, the TPM refuses to load it with `TPM_RC_INTEGRITY` (another machine, a cleared TPM, an edited blob), or its policy is not the one of the key Hello answered with | erase and sign in again |

`mismatch` offers to erase, so it is given only where a retry cannot help; the list of what
counts is explicit (`TPM_REASON` in `tpm-error.ts`, `TpmDataKey.open`) and a new code goes to
`failed` until someone shows it is final.

`openSecureEncrypted` answers the same failures and three states of its own: `notRequired` (the
development stub — taken as `opened`; macOS has the shared storage class and never asks),
`opened`, and `absent` — a secure scope nothing was ever written to, which
a read answers as empty **with no prompt and no header**; only a write creates it. Its header and
its file come together or not at all: one without the other is `lost`, never an empty scope, or a
deleted file would read as "no keys". So the first write never leaves half of the pair: a close
that arrived during the prompt is noticed before the header is written, and a scope file that
could not be created takes the header back with it (`createScope`) — otherwise a user who walked
away from the first prompt would meet the erase screen with nothing stored. `cancelled` reaches the caller as
`SecurityCheckCancelledError`, so the shared flows treat a closed Hello prompt like a closed
keypad. `lost` and `mismatch` in the middle of a session — Hello reset while the app runs — are
not handled, by decision (2026-12-02): the action fails with an error, and the erase screen comes
at the next launch, from `openEncrypted`.

A first run is **only** an absent header with absent or empty scope files: the Secure Enclave design
that macOS removed lost every value when its one small file went missing, and this store must never
start over on top of data. An unknown header version is `lost`, never a re-initialisation. `eraseSecretStores`
is never automatic — the gate asks for confirmation, says the recovery phrase is needed, and goes
through `clearAllData()` and a reload. The order inside `eraseSecretStores` matters: both data keys are dropped
first, so a write still queued fails instead of recreating a scope file; the scope files go inside
their stores' write queues, then both headers, then the credential — an orphaned credential is
harmless, an orphaned file is not. After the unlock, a scope blob that fails to authenticate is
`CORRUPT`, as on macOS, and reaches `FatalErrorPage`, which deliberately has no erase.

## What it deliberately does not protect

Everything in the macOS list, and these, which macOS closes and Windows cannot:

- **a one-shot infostealer while the app runs**: the launch key and everything in `encrypted` are
  in main from launch, whatever the lock shows; `secureEncrypted` is exposed during an
  action and, as strings, for some time after it. Process protection makes reading our memory
  harder for a process of the user and does not make it impossible;
- **the renderer during an action**: the root keys, and above all the mnemonic, are used there.
  The mnemonic is a string after a send, a reveal or a new portfolio, and nothing wipes it;
- **a patched install**: only the Store installation is protected (`WindowsApps` ACLs and the
  Package Integrity enforcement the Store applies); a copy of the app run by the user is the same
  subject and gets the same prompt;
- **a rollback of a scope file**: a single entry cannot be dropped or rolled back, by the one-blob
  design, but a copy of the whole scope file can be put back — undetected;
- **a prompt the user answers for someone else**: any process of the user that knows the credential
  name can ask Hello to sign, and the dialog looks the same. The random `installId` is a namespace
  against a second install of ours, not a secret. The TPM checks the signature and not who brings
  it: a process that reads the header, starts its own session and gets its nonce signed by a
  prompt the user answers is given the data key. What the TPM adds is that nothing answered
  earlier helps — one prompt, one opening;
- **the bus of a discrete TPM**: the answer of `TPM2_HMAC` is the data key and travels in the
  clear — the session encrypts no parameters. Someone with a probe on the LPC or SPI lines while
  the user answers a prompt reads it. A firmware TPM and Pluton have no such bus;
- **a header put in place of ours**: a fresh object under the same policy opens, with a key nobody
  knows, and the scope reads `CORRUPT`. Deleting the file did as much.

The lock re-seals nothing; it is a UI gate, as on macOS.

## Process protection

`SecretBackend.protectProcess` narrows who may open one of our processes: the addon replaces the
process's DACL with a protected allow-list — the user gets `SYNCHRONIZE`,
`PROCESS_QUERY_LIMITED_INFORMATION` and `PROCESS_TERMINATE`, SYSTEM and administrators keep
everything — plus an **OWNER RIGHTS** entry with the same three rights, without which the owner
keeps an implicit `WRITE_DAC` and simply restores the old access. Main protects itself right after
the stores exist and the renderer after every committed navigation (a reload or a crash brings a
new process). Handles that are already open are not affected, which is what Chromium's own
handles to its children rely on. It is best-effort by design: a refusal is logged and the app
runs on, exactly as exposed as before. The development stub and macOS do nothing.

What it is not: a boundary. An administrator or a process with `SeDebugPrivilege` is not stopped;
thread objects keep their default DACL, so `OpenThread` with `THREAD_SET_CONTEXT` or an APC still
reaches into the process; UI Automation and screen capture read the recovery-phrase screen without
touching memory; and `ProcessExtensionPointDisablePolicy` is deliberately **not** set on main,
where it would break input methods and screen readers. Covering threads means the token's default
DACL as well, which also governs the objects Chromium creates for its children — left out until it
can be tried on real hardware.

## Failure modes

| Event | Behaviour |
| ----- | --------- |
| Hello PIN reset, NGC container reset | the credential is gone: `lost`, recovery from the mnemonic — the keychain-reset case of macOS |
| Hello disabled by policy, no PIN | `unsupported`; the app does not proceed |
| no TPM, or a TPM 1.2 | `unsupported` — decided above |
| a TPM 2.0, and Hello keeps the key in software or does not say where | `opened` with `hasKeyWarning` in the call that creates the store: the warning, then the app |
| new PC, reinstall from the Store | `userData` is gone with the package: a first run; an orphaned credential in the NGC container is harmless |
| header deleted, scope files present | `lost` |
| the credential of another install of ours | its own `installId`: separate header, separate credential, separate `eraseSecretStores` |
| the header is not of this TPM and this credential | `mismatch`, never a new header |
| the disk moved to another machine, the TPM cleared or replaced | `mismatch` (the TPM refuses to load the object), or `lost` when Hello's credential went with it |
| Windows moves Hello's signature between RSASSA-PKCS1-v1_5 and RSASSA-PSS | opens as before |
| the TPM does not answer, or Windows blocks a command, at an opening | `failed`, retry — never the erase screen |
| Hello reset while the app runs | the launch key is still held, so `encrypted` and sync keep working; a sensitive action fails with an error, and the erase screen comes at the next launch |
| secure header without its file, or the file without its header | `lost` |
| the app dies between writing the secure header and its empty scope file | `lost` on the next action — nothing was stored yet |
| a Hello prompt closed during an action | the action stops as a cancelled security check; the secure key stays closed |
| prompt cancelled | `cancelled` / `UNAVAILABLE`, never "no account" |
| scope blob fails to authenticate after unlock | `CORRUPT`, never treated as absence |

## Development builds

`pnpm start` runs on the development stub on both platforms — the stub now replaces
`store/secret-backend.ts` whole (`vite.main.config.ts`): plain `JsonStore` files, `opened` at once,
never a first run, `openSecureEncrypted` answering `notRequired`, no process protection, Touch ID where the
host has it and a presence check that always passes on a Windows host — there it is the only
factor, and the stub has no Hello to ask. The stub is a string and is not type checked: a member added to `SecretBackend` has to
be added there by hand, or it fails only at runtime in development. On Windows an unpackaged `userData` is under `%APPDATA%` (Roaming),
so those plaintext development files can travel with a roaming profile; development only. The
real store is exercised by `package:win32`, installed locally — `electron-windows-msix` signs a
local build with a development certificate it creates.

## Build

- `build:native:win32` is `node-gyp rebuild -C native/windows-security`; `package:win32` and `make:win32` run it
  first. It compiles only on Windows with the Visual Studio C++ tools and a Windows SDK that carries
  C++/WinRT (10.0.17763 or later; `binding.gyp` asks for C++20 and `WindowsApp.lib`). The addon is
  N-API and ships as `extraResource`, loaded from `process.resourcesPath` like `keychain.node`.
- On a Mac the addon can be *compile-checked* but not run: clang-cl from Homebrew llvm, `lld-link`
  from the `lld` formula, the SDK and CRT laid out by `xwin`, the Electron headers and `node.lib` for
  the import library. No script in the repo does this; it is a developer's convenience.
- `forge.config.ts` chooses by the **host** OS: the config is evaluated before `--platform` is
  known, and the addon builds only on the host anyway. `prePackage` still refuses a target the host
  cannot build. On Windows the maker is `@electron-forge/maker-msix` (7.11.2, the forge 7 line) over
  `electron-windows-msix`, with `windows/AppxManifest.xml` rendered into `out/windows/` by `preMake`:
  the identity (`SAFELY_MSIX_IDENTITY_NAME`, `SAFELY_MSIX_PUBLISHER`,
  `SAFELY_MSIX_PUBLISHER_DISPLAY_NAME`) is Partner Center's and public, the version is
  `<package version>.0` — the Store wants the fourth number at zero and every submission strictly
  higher, and how the third number advances per submission is **not decided yet**. `SAFELY_MSIX_UNSIGNED=true`
  skips the development certificate; CI sets it because the Store signs after certification, and
  whether Partner Center takes an unsigned package is one of the first-submission checks.
- `electron-windows-msix` looks for the Windows Kit whose version equals the manifest's `MinVersion`
  and fails when that exact SDK is not installed, so `forge.config.ts` passes the newest installed
  kit as `windowsKitVersion` (`newestWindowsKit()`). A locally signed build also needs PowerShell 7
  on the machine: the development certificate is created by a script the tool runs with `pwsh.exe`,
  which Windows does not ship.
- `windows/assets` holds the tile images, and the manifest names only the unqualified file of each:
  the `scale-200`/`scale-400` and `targetsize-*` files next to it are picked through
  `resources.pri`, which `electron-windows-msix` builds by default. The Start menu and the taskbar
  draw `Square44x44Logo.targetsize-*_altform-unplated` (`lightunplated` on a light theme); with
  only the 44px file they shrink it onto a plate, and the icon looks smaller than its neighbours.
  The 44px set and `StoreLogo` are cut from `assets/icon.icns` **without its macOS margin** — the
  artwork fills 80% of that canvas, a Windows icon fills all of it — while the 71 and 150 tiles keep
  the margin. The unqualified file is the 100% scale: no `scale-100` twin next to it. Not yet
  built on Windows with this set.
- `binding.gyp` reads the node-addon-api include path with `<!(…)`, not `<!@(…)`: the list form
  splits the output like a shell and eats the backslashes of a Windows path — `napi.h` not found.
- The manifest declares `runFullTrust`, `internetClient`, the `webcam` capability for the QR
  scanner and the `safely` protocol. A packaged app cannot register a protocol from code — HKCU is
  virtualised — so `setAsDefaultProtocolClient` runs on macOS only, and the link arrives as a process
  argument: `process.argv` on a cold start, `second-instance` argv afterwards. `DeepLinkReceiver`
  accepts only an argument that parses as a URL of our scheme; a switch cannot hide inside one.
- The window uses `titleBarOverlay` on Windows (colours from `darkTheme`) where macOS has traffic
  lights; `AppLayout` takes `windowControls: 'left' | 'right' | null` and keeps the top-right clear
  on `right`. Tuned on real hardware, not here.
- `.github/workflows/desktop-build-windows.yml`, called by `desktop-staging.yml` in its own
  concurrency group, builds the package on `windows-latest` and keeps it as a run artifact for three
  days. The job is skipped while any of the three `DESKTOP_MSIX_*` repository variables is unset —
  the identity is Partner Center's, and without it the build could only fail. No upload to the
  Store yet: the first submissions are by hand in Partner Center, to a private audience, then
  package flights.

## Not measured yet

Everything below is the first session on a Windows machine, in this order; the design stands or
falls on the first two:

1. the TPM path with the real Hello key, inside the package. Measured before the code existed,
   with a standalone probe run as an ordinary user and a software RSA key in place of Hello
   (December 2026): in the Parallels VM (Windows 11 build 26300, its vTPM) and on a Huawei laptop
   (Windows 10 Home 21H2, an AMD firmware TPM) TBS passed all eight commands, `TPM2_PolicySigned`
   accepted RSASSA and RSAPSS with a salt of 0, 32 and the maximum, a key the TPM made answered
   the same bytes under both schemes and refused a session without a signature and the empty
   password, and an opening cost 35–48 ms of TPM time on the firmware TPM. With the real Hello
   key, from inside the MSIX package, measured 2026-12-15 in the VM (a software-backed key) and on
   the Huawei laptop (Windows 10, a key in the AMD firmware TPM — `key backing hardware`): the
   check with the throwaway key passed (0.1 s in the VM, 0.6 s on the laptop), Hello signed RSASSA
   with a 2048-bit key, the key created under it opened as the same key after a second prompt —
   so the policy session outlives a prompt during which Hello itself uses the TPM — the TPM
   refused a key around a supplied secret (`TPM_RC_ATTRIBUTES`), and a changed private area, a
   changed policy, another label and an object under a foreign key all answered `mismatch`. An
   opening on the laptop cost about 0.13 s on top of the prompt. The same day the diagnostic
   passed in full on the ASUS laptop of 2026-12-09 above (Windows 11, a Pluton TPM, a
   hardware-backed Hello key): check 0.18 s, an opening about 0.1 s on top of the prompt.
   The store itself was
   then checked on the Huawei laptop: created, and opened with its wallets after a relaunch and
   after a reboot. These runs were made with a temporary diagnostic in the app, removed since:
   it ran the creation, an opening and the swaps with a Hello credential of its own.
   Three changes came after those runs and were run only against the model and swtpm, not in a
   package on hardware: the addon was renamed to `windows-security`, the `HMAC` no longer asks
   to continue its policy session, and the labels lost their `-v2`.
   **Not measured:** a package built after those three changes; Intel PTT and a discrete
   Infineon, ST or Nuvoton; a sensitive action (the secure scope) after a reboot on hardware;
2. `RequestSignAsync` from Electron's main process raises the prompt over our window — partly
   measured 2026-11-16: the first prompt of a launch opens over the window, one after a cancel and
   "try again" opens behind it and only flashes in the taskbar, and a wrong PIN sends an open one
   back there, because the dialog is another process's window. `AwaitPrompt` in `windows-security.cpp` hands
   it the foreground whenever a window of ours holds it (the class name
   `Credential Dialog Xaml Host`, as KeePassXC and Bitwarden do), verified the same day in the VM
   on Cancel → "try again" and on a wrong PIN; real hardware is still to be checked. A first
   launch raises one prompt, not two: the signature right after creation asks nothing (the same on
   real hardware, 2026-12-10);
3. the TPM check, the key warning and the signature check before a header is sealed, on real
   hardware (the signature check of that time went with decision 6; the rest stands). In the VM they ran 2026-12-10 — a vTPM 2.0 passes, the software key shows the warning
   page and then the app, the signature verifies. The `NgcKeyImplType` read is measured on both:
   `0x21` on real hardware, 2 in the VM. Not run anywhere: a machine without a TPM, and a key
   whose signature does not verify. Changed after that run and not run on Windows since
   (2026-12-13): the key backing is a call of its own, `readKeyBacking`, asked only at creation;
   two keys with our name in theirs answer `unknown`; only an access violation in the property's
   handler is caught, and any other fault there ends the process; a public key that does not read
   leaves the signature alone and refuses only a new header;
4. `IsSupportedAsync` without a PIN, in a VM without a TPM, under a policy that disables Hello;
5. what the Hello dialog shows as the requesting application for the packaged app;
6. a second package with another identity reaching our credential after a prompt (expected: yes —
   recorded, not fixed);
7. camera and WebHID inside the package, and which capabilities they need;
8. how Windows passes the protocol URL in argv;
9. whether Partner Center accepts the unsigned package;
10. process protection on real hardware, main and renderer separately: that the app starts, that
    the GPU and utility processes still come up, that a crash of the renderer recovers, that input
    methods and a screen reader still work, and that a same-user process is in fact refused
    `PROCESS_VM_READ`. Nothing of it has run — the addon was only compiled and linked;
11. a second signature shortly after the launch one: whether it raises a prompt of its own every
    time, as the design assumes;
12. changing the Hello PIN (not resetting it): expected to keep the credential, which the consent
    copy relies on;
13. a memory dump of main and of the renderer after a sensitive action, searched for the root keys
    as hex and as raw bytes — the measurement the byte path waits for.
