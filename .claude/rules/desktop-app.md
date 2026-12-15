---
paths:
    - 'apps/desktop/**/*.{ts,tsx}'
    - 'apps/desktop/forge.config.ts'
    - 'apps/desktop/postcss.config.cjs'
    - 'apps/desktop/signing/**'
    - '.github/workflows/desktop-*.yml'
---

# `apps/desktop` — Electron

The desktop app is a thin adapter: the UI comes from `@safely/web-ui`, the domain from
`@safely/core`/`@safely/sync`/`@safely/ux`. What lives here is the build, the Electron-specific
services and the platform implementation injected into the shared UI.

**Two build targets, one per store**: `package:mas`/`make:mas` for the Mac App Store
(`desktop-signing.md` has the sandbox it brings) and `package:win32`/`make:win32` for the Microsoft
Store (an MSIX; `desktop-secret-store-windows.md` has its build). A script only names the target;
`forge.config.ts` owns everything platform-specific, chooses by the **host** OS — the config is
evaluated before `--platform` is known, and each native addon builds only on its own host — and its
`prePackage` hook refuses any other target, because forge otherwise falls back to the host platform
and would sign a darwin build with the sandbox entitlements. The two targets differ in what the
secret store rests on: keychain access groups bound to our code signature on macOS, a Windows Hello
key and the user's own prompt on Windows — `desktop-secret-store.md` and its Windows half say what
each protects. Platform guards in the code (`process.platform` checks, the `win32` branches in
`utils/atomic-file.ts`, `window.ts`, `camera.ts`) are correct cross-platform behaviour, not dead
code; what differs *structurally* — the addon, the store, the presence check — is chosen once, in
`src/main/store/secret-backend.ts`, and never branched inline.

## Split by process first, by feature inside the renderer

`src/` is divided by Electron process, and `eslint-plugin-boundaries` enforces the direction:

| Directory      | Runs in                        | May import                         |
| -------------- | ------------------------------ | ---------------------------------- |
| `src/main`     | main (node)                    | `src/shared`                       |
| `src/preload`  | sandboxed preload              | `src/shared`                       |
| `src/renderer` | renderer (sandboxed, isolated) | `src/shared`, `@safely/*` packages |
| `src/shared`   | the IPC contract, no runtime   | nothing from the other three       |

Inside the renderer the layout is FSD, the same shape mobile uses: `shared` → `features` → `screens`
→ `app`, plus `platform/` (the Electron contract and its implementation) and two module-level
singletons at the root, `logger.ts` and `i18n.ts`. `features/` holds one scenario per directory —
`passcode`, `biometry`, `app-lock`, `onboarding`, `qr-scan`, `ledger`, `deep-link` — each with its own
`keys.ts` where it needs one; `screens/` is one component per route, and `app/` composes them into the route tree and
the providers (the tree itself is described under "Routes" below). What is left here is what binds
to this target: the wallet, account and contact flows live in `@safely/web-ui` (`web-ui.md` draws
the line), `onboarding` stays because it navigates and because its
`UNSAFE_SKIP_SECURITY_CHECK_unlock()` means a keychain, and `qr-scan` stays because the camera
permission and the device list are Electron's while only its modals are shared. Same-layer imports
between features are allowed (`app-lock` builds on `passcode` and `biometry`), imports from
`screens/` or `app/` into a feature are not. There is no `entities/`: the domain entities live in
`@safely/ux`, so the renderer holds scenarios only. `boundaries/element-types` knows each layer as
its own element type, so the direction is a build error, exactly as in mobile.

**All domain code runs in the renderer** — the sync engine, the CRDT, the crypto, the keys. That is
deliberate: the same code has to run in the browser extension, where no privileged process exists at
all. The main process owns storage, lifecycle and the OS dialogs the renderer cannot raise (the
store file, the keychain, the window, the Touch ID prompt); it is never a participant in the domain.

`src/renderer/app/AppProviders.tsx` assembles the `IAppContext` that every `@safely/ux` hook reads
out of a `DesktopPlatform` implementation, whose shape this app declares itself
(`src/renderer/platform/types.ts`) — the same division mobile uses, where
`apps/mobile/src/app/AppContext.tsx` does the assembly. `@safely/web-ui` supplies the pure parts
(`WebLinking`, the toast service, the logger/i18n factories); the stubs for what this target lacks
are ours (`src/renderer/platform/unsupported.ts`), because the extension will lack a different set.
The Ledger transport is renderer code rather than a bridge member (`features/ledger`, WebHID runs in
the page) and is built next to the query client in `AppProviders.tsx`, the way mobile builds its BLE
kit in `AppContext.tsx`. The extension will repeat this wiring with its own platform.

`AppProviders` also mounts `ErrorBoundary` (`@safely/web-ui`) around the suspense boundary with
`FatalError` (`app/FatalError.tsx`, `FatalErrorPage` over `platform.logs.share()`) as the fallback —
restart and "send logs" (the log folder in Finder), no erase on purpose: an erase button there would
be pressed without reading, so a store the keychain disagrees with is recovered through support. It
only works because `useSuspenseQuery` in `@safely/ux` rethrows a failed query instead of
re-suspending into a refetch: before that, a missing keychain item meant a black screen and a retry
loop, not an error. That boundary sees only what throws outside the route tree: TanStack Router
wraps every match in a `CatchBoundary` of its own, below `RouterProvider`, so a throw in a screen
stops there — and its built-in fallback is an unstyled "Something went wrong!" with the raw message,
logged nowhere. `app/router.tsx` therefore sets `defaultErrorComponent: FatalError` and a
`defaultOnCatch` that writes the same `render failed` record the root boundary writes — as the router
default, not per route, so a new route cannot miss it.

**The renderer's platform is a module-level value, not something a component creates.**
`src/renderer/platform/index.ts` builds it once while the module graph loads, and the logger
(`src/renderer/logger.ts`), the i18next instance (`src/renderer/i18n.ts`), the security storage
(`src/renderer/shared/storage/structured/`), the query client and the persister (module scope in
`AppProviders.tsx`) hang off it — the same shape as `apps/mobile/src/app/App.tsx`. That is only
possible because nothing in it is asynchronous, which is why `AppInfo` reaches the renderer through
the preload's argv (`webPreferences.additionalArguments` in `src/main/window.ts`,
`src/shared/app-info.ts`) instead of a channel: a promise there would push the query client back
into a `useState` and the whole boot into an `async mount()`. The consequences of that choice are in
`shared/app-info.ts`: the values are frozen when the window is created — a `reload()` keeps the same
process and the same argv — so nothing that can change while the app runs may be added to `AppInfo`,
and the renderer's argv is readable by any process of the same user, so it carries no secret. The
preload still parses it with the zod schema.

**The environment is this app's job, not the shared package's.** `src/renderer/global-polyfills.ts`
installs the globals the domain packages read at load time — `Buffer`, `IsomorphicEventSource`
(XHR-based: the SSE stream needs an `Authorization` header), `safelyCrypto.pbkdf2Sha512`
(`pbkdf2Async` from `@noble/hashes`, which yields to the scheduler instead of blocking the renderer)
and `flameSdk` (`platform/flame.ts`, below) — and it is the web counterpart of `apps/mobile/global-polyfills.ts`. `import './global-polyfills'`
**must stay the first import of `src/renderer/index.tsx`**: ES imports are evaluated before the
importing module's body, and the Ledger SDK reads `Buffer` while being evaluated. For the same
reason nothing inside `global-polyfills.ts` may import `@safely/ux` or `@safely/web-ui`, whose
module graphs would then be evaluated above the install calls.

**Flame is `@runflame/wallet-wasm`, the WebAssembly build of the same Rust library mobile wraps as
`@runflame/wallet-rn`.** `platform/flame.ts` implements `SafelyFlame` over it the way
`apps/mobile/modules/safely-flame` does in Swift and Kotlin: a `Wallet` is built per call from the
seed or the view key and freed with `using` (its keys live in wasm memory until then), a
confidential input of a transfer is opened inside the adapter so its blindings never leave it, and
a note that fails to open is answered per note rather than failing the batch. Two things the
module imposes: `validateReceivingAddress` and `memoMaxBytes` are synchronous in `SafelyFlame`, so
`index.tsx` awaits `loadFlameSdk()` before the first render (one `init`, the `.wasm` reaching it
as a Vite asset URL — not `import.meta.url` inside the dependency, which pre-bundling breaks); and
`script-src` in `src/main/security.ts` carries `'wasm-unsafe-eval'`, the one source expression
that admits WebAssembly without admitting `eval`. `buildTransfer` proves on the renderer thread —
the library offers no asynchronous build — so a slow proof freezes the window for its duration;
a worker is the way out if that ever matters. The adapter is tested against a mocked module in
`test/renderer/flame.test.ts`; the real module runs only in the app.

The renderer therefore holds secret material in memory. Moving the secret handling and the signer
into main is a known, deliberately deferred option — it protects the seed's confidentiality but not
the funds, because a compromised renderer can still ask main to sign; and a main-owned confirmation
window alone would not change that either, since synthetic input answers it. What would is spelled
out in `desktop-secret-store.md`, "What it deliberately does not protect". Keep the seams intact for it: everything platform-specific reaches the UI
through `DesktopPlatform`, and secrets never land in zustand, react-query or an xstate context.

## Storage lives in main, not in the renderer

Three scopes, two backings, one interface (`Store` in `src/main/store/types.ts`): `regular` is a
flat key/value file under `userData/store/`, while `encrypted` and `secureEncrypted` are keychain
items, one per key — `desktop-secret-store.md` has that half in full.

**Each store is its own channel group** — `safely:store:*`, `safely:encrypted-store:*` and
`safely:secure-encrypted-store:*` (`src/shared/ipc.ts`), one `DesktopStoreBridge` handle each, and
no scope on the wire. A renderer therefore cannot ask for the wrong store, and a store whose rules
differ is added as another group instead of another value in a shared payload. The scope name stays
a main-side detail (`StoreScope` in `src/main/store/types.ts`).

Browser storage was rejected because it is bound to the renderer origin, which differs between
`start` (dev server) and a packaged build (`safely://app`), and because sealing values with the OS
keychain is possible only in main. `electron-store` was rejected too: it rewrites the whole file on
every `set` (its own README says it is not a database), is ESM-only against our CJS main bundle, and
cannot be reached from a sandboxed renderer — the IPC layer would be ours regardless.

**Every mutation is written through before it resolves** — no buffer, no debounce, no flush to
forget: losing a wallet's last write is worse than paying for the write. The chain per mutation is
temp file → `fsync` → `rename` over the real file (atomic: a crash leaves the old file or the new
one, never a truncated one) → `fsync` of the directory so the rename survives too. The in-memory map
of `CachedJsonStore` is a read cache on top of `JsonStore`, which keeps nothing in memory, and is
updated only _after_ the file write succeeds, so it can never claim data the
disk does not have; concurrent mutations are serialised, or two read-modify-writes would lose an
update. `test/main/store/json-store.test.ts` pins this by reading the file back instead of trusting
the instance.

That applies to `regular` only. On macOS the secret scopes hold no file and run no crypto of ours: a
value is a keychain item, and what it is worth is decided by the access group in our code signature.
There is **no unlocked state** in main on macOS, so nothing has to be locked on hide or suspend —
`desktop-secret-store.md` lists what was tried before this design and why it is not coming back.
**Windows is the one exception**: its scopes are sealed files under two keys — main holds the data
key of `encrypted` from the `safely:secret-store:open-encrypted` call the renderer makes at boot until the
process ends, opens the one of `secureEncrypted` only for the length of a sensitive action, and nothing
locks it on hide or suspend on purpose, because sync keeps reading keys under the lock screen
(`desktop-secret-store-windows.md`). On macOS that channel answers `opened` at once.

The price of the file's write-through is a full rewrite per mutation, which is fine at wallet scale;
if the data outgrows it, the way out is an embedded store with a write-ahead log (SQLite) — not a
buffer.

## `pnpm start` protects nothing, and the presence factor is not on the keychain item

Two independent gaps, and confusing them wastes a day:

**The store works, but only in a signed build.** Without a provisioning profile there is no access
group, so the addon reports itself unavailable and `pnpm start` runs on the development stub inlined
in `vite.main.config.ts`: plain files in the development `userData`, protecting nothing, warning on
every start. A packaged build refuses to start rather than degrade to it. Anything you want to
believe about the store has to be checked on a signed build — `signing/verify-signature.sh` for the
signature, the running app for securityd. Nothing in the dev tools exercises it by hand — they hold
`config` and `logs` only — so the check is the app's own first store call, onboarding. In the
renderer only onboarding calls `UNSAFE_SKIP_SECURITY_CHECK_unlock()`, where no passcode exists yet;
it must not spread into anything shipping a flow.

**The gate is real, but the renderer is the one enforcing it.** `securityGate` is a module-level
const in `src/renderer/app/AppProviders.tsx` — the composition of the two factors is the app's, not
a feature's: it tries Touch ID first and falls back to the passcode screen, resolving only on one
of the two. It goes into `IAppContext.security`, which is what a settings change, a wallet
removal or a device archive asks. On macOS `UnlockableSecuredEncryptedStorage` gets the same gate.
Windows has its own storage class, `MainProcessUnlockableSecuredEncryptedStorage`, whose check is
the Hello signature that opens the `secureEncrypted` key — there the store itself cannot be read
without it, and `UNSAFE_SKIP_SECURITY_CHECK_unlock()` skips nothing
(`desktop-secret-store-windows.md`, "Two keys"). On macOS both factors are genuine — `promptTouchID` is the OS attesting
presence, not us — but the **keychain item is not bound to either**, so a compromised renderer can
simply not call the gate and read the scope anyway. Closing that is `SecAccessControl` with
`kSecAccessControlUserPresence` on the `secureEncrypted` items, enforced by the SEP;
`desktop-secret-store.md` has what it costs. Onboarding runs before a passcode exists and therefore
still uses `UNSAFE_SKIP_SECURITY_CHECK_unlock()`; do not "temporarily" route `master_key`,
`vault_key` or `dmk_prv` into `regular` or `localStorage` to unblock a flow.

**On Windows Hello is the only factor** — no app passcode, no biometry setting, a lock that cannot
be turned off (`desktop-secret-store-windows.md`, "Hello is the only factor"). Everything in this
file about the passcode, the lockout, the keypad and the Touch ID toggle is the `appPasscode` half;
`rootFactor` (`src/renderer/shared/root-factor.ts`) picks the half per OS, and a new difference between them
is a second implementation keyed by it, not a `platform.os` check inside the first. Read that
section before touching
`features/passcode`, `features/biometry`, `features/app-lock` or the onboarding steps.

**Signing in links the account before a passcode exists**, so `app/OnboardingGuard.tsx` gates on
`hasAccount && hasPasscode` rather than on the account alone, and only in one direction — no account
or no passcode → welcome. It never sends an onboarded user _to_ main: the QR pairing writes the
account into the store mid-flow, so a guard that reacts to `hasAccount && hasPasscode` turning true
would leave the welcome screen the moment the passcode is saved and skip the biometry step. Leaving
the onboarding is `useOnboardingFlow`'s navigation, the way mobile's flow resets to the tabs itself.
With `rootFactor` answering `deviceCredential` there is no passcode to wait for: the guard asks for the
account alone and the flow navigates as soon as the account exists.
An account with no passcode at start is a sign-in the app quit in the middle of, so
`useOnboardingFlow` starts at the passcode step with `source: signedIn` (mobile's
`OnboardingPasscodeScreen` with `source: null`) instead of offering a second onboarding. The flow
keeps the secure store open for the whole pairing (the connector reads it while the QR is up) and
disposes it on success, on timeout and on close — `signIn.reset()` is what aborts the polling.

## Routes

`app/router.tsx` is the whole tree, on `createMemoryHistory` (no URL bar, and `safely://app/<path>`
would be served as a file — see below); the paths and the zod shapes of params and search live in
`shared/routes.ts` so a feature can navigate without importing `app/`:

- `/onboarding` — `WelcomeScreen`; its steps are `useOnboardingFlow` state, not routes
- a pathless layout route `main` (`MainScreen`) with `?modal=send|receive|addWallet|addAccount` as
  its search, and the children `/`, `/updates`, `/safety`, `/settings/{-$section}/{-$tool}` — the
  second optional segment is a dev-tools detail (`config`, `logs`) and is dropped under any other
  section. The children have no component: they exist for the URL, the params and the history, and
  `MainScreen` turns the matched child plus the search into the `MainLocation` that `MainPage` takes
  (`screens/main-location.ts`, round-trip tested in `test/renderer/`). A layout route rather than a
  component per path is what keeps `MainPage` mounted across a navigation — the flows it hoists and
  the sidebar scroll survive.

`OnboardingGuard` on the root redirects to `/onboarding` while the account or the passcode is
missing, and only in that direction (below). The `wallet` settings section without a portfolio
redirects to `account` from `MainScreen` with `<Navigate replace>`. A deep link is `MainScreen`'s
`onNavigate` called with the `MainLocation` that `resolveDeepLink` parsed out of the URL (or, for the
import of a Demo wallet, the modal that the parsed `DeepLinkTarget` opens) — the URL
is data to parse, never a location to load; "Deep links" below has the whole path.

`AppLock` replaces the whole tree with the lock screen rather than hiding it: modals, toasts and the
loader are portalled to `document.body`, so anything left mounted would paint over the lock. The
`router` is module-level and so is its memory history — unmounting `RouterProvider` loses React
state (an open flow's inner step), not the location; after unlock the user is back on the same route
with the same `?modal=`.

`MainScreen` owns a `Suspense` with no fallback below the route component, and it sits there on
purpose. The first `MainScreen` after onboarding suspends on data the persister has never held, and
the only boundary above it is the router's own — the root match's, or one per match once a
`pendingComponent` / `defaultPendingComponent` exists — which is reconciled across routes: the
welcome tree is then hidden, not unmounted, and React hides a suspended tree by `display: none` on
its top-most host nodes only, so the welcome card, a modal portalled from inside the page's root
`div`, kept painting on a blank window for as long as the main data took (SAF-831). A boundary
under the route component is mounted fresh with the component-type change, so the welcome tree is
deleted and the window stays on `background.primary` until main renders. Do not move it to a router
pending component: that reintroduces the shared boundary. A transition cannot hold the previous
screen either — the router's store is read through `useSyncExternalStore`, which renders every
navigation synchronously.

**The passcode flow lives in `src/renderer/features/`**, one feature per factor and per scenario:
`passcode` (hooks, lockout, the prompt store, `PasscodeSetupFlow`, `ChangePasscodeFlow`), `biometry`
and `app-lock` (`AppLock` plus the lock-screen toggle). It is the counterpart of mobile's
`entities/security` + `features/{security,biometry}`, and the direction is one-way: a feature
imports `shared/` and `platform/`, never the reverse. `@safely/web-ui` supplies the screens, which
take props, and the flows that need nothing but `@safely/ux` — putting a passcode hook or a
`PasscodeStorage`-shaped contract back into that package is the regression this split exists to
prevent. A shared flow that has to ignore a cancelled gate catches `SecurityCheckCancelledError`
from `@safely/ux`, which is what `securityGate` rejects with; the composition of the factors stays
here.

Its storage is `shared/storage/structured/{regular,encrypted}.ts`, the counterpart of
`apps/mobile/src/shared/storage/structured/`: one zod shape per scope over a `desktop_security`
node, exposed both as a per-key hook (`useDesktopLayerRegularStorage`) and as a plain object
(`desktopLayerRegularStorage`) — the security gate runs outside React and needs the latter. The
generic behind both is `createStructuredStorage` / `useStructuredStorage` in `@safely/ux`, shared
with mobile, so parse-on-read and parse-on-write are written once.

The platform-free pieces it composes from come from `@safely/ux` and are shared with mobile:
`nextLockoutState` / `defaultLockoutPolicy` / `sLockoutState` / `NO_LOCKOUT`,
`lockoutRemainingCopy`, `PASSCODE_LENGTH`, `useSubmitWhenComplete`, `useEnteredBackground`. The
split is deliberate and `fsd-layers.md` states the rule; do not move a hook that binds a query key
to a storage location up into `ux`.

The presence check is the secret backend's (`SecretBackend.verifyPresence`, reached through the
`safely:biometry:*` channels): Electron's `systemPreferences.canPromptTouchID` / `promptTouchID` in
`KeychainBackend` on macOS, Windows Hello's consent prompt through the addon on Windows. Two things
about it: a cancelled prompt and a broken sensor both answer `false`, because the caller's next move
is the passcode either way; and the reason string crosses IPC already translated, since macOS
renders it as "Safely is trying to <reason>" while Windows prints it as given — the key is chosen
per platform in `features/biometry/biometry-texts.ts`, as are the names of the factor — and main has
no i18n. That is why the i18next instance is a module value in `src/renderer/i18n.ts` — the gate
translates outside React.

**Either factor clears the lockout.** A successful Touch ID resets the failed-attempt counter
exactly as a correct passcode does. Without that the counter only ever grows for anyone who mistypes
and then uses the sensor, and the lockout screen renders instead of the keypad — which is where the
biometry key lives — so the escape hatch disappears at the moment it is needed. `apps/mobile` clears
it the same way (`features/app-lock/LockOverlay.tsx`, `PasscodePromptContent.tsx`).

The settings row names it from the `biometry.fingerprint.ios.*` keys, and the `ios` there is correct
rather than a stray paste: macOS brands the sensor Touch ID exactly as iOS does, while
`biometry.fingerprint.other` says "Fingerprint unlock", which is the wrong product name on a Mac.
The keypad button is not ours to name — `Passcode` in `@safely/web-ui` renders it from
`biometry.default.title`, because that component is shared with a target whose factor will not be
Touch ID.

## Security invariants

Do not weaken these without a threat-model note:

- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `app.enableSandbox()`.
- Every passcode screen is wrapped in `<ScreenProtection>`, the way mobile wraps the seed phrase in
  `CapturePreventionView`. The handle travels one way: the app hands `platform.protectScreen` to
  `ScreenProtectionProvider` in `app/AppProviders.tsx`, and the provider turns
  `setContentProtection` on while at least one such screen is mounted, so macOS keeps the window out
  of recordings and screenshots. Holders are counted rather than flagged because the screens
  overlap; a screen that shows a keypad and omits the component leaks it to a screen share.
- The preload is transport only. Every capability is a named channel with a zod-validated payload;
  never expose a generic "invoke anything" bridge. Inputs are validated in main (authoritative). The
  one non-channel member of the bridge is `appInfo`, a value injected as a process argument — no
  capability comes that way.
- CSP is built in `src/main/security.ts`, with a looser policy only while the dev server runs.
  `style-src 'unsafe-inline'` is required by `@floating-ui` inside Base UI; scripts get no such
  exemption in production — `script-src` admits `'self'` and `'wasm-unsafe-eval'` (the Flame
  module), never `'unsafe-eval'`. `connect-src` is an allowlist — `'self'` plus `https://*.safely.app`,
  where every endpoint the boot config hands out lives — so a new backend host fails loudly (the
  renderer's console errors are forwarded to the main log) instead of silently widening the policy.
- The **packaged** renderer gets its CSP from the `safely://` protocol handler's own response
  headers, not from the `webRequest` listener: responses served by a custom protocol handler do not
  necessarily pass through it, and a policy that quietly stops applying in the packaged build is
  worse than none.
- `window.open`, `<webview>` and navigation outside the app origin are denied for every web
  contents.
- A session accepts only **one** `onHeadersReceived` listener — a second registration silently
  replaces the first — so the CSP and the CORS relaxation share the single listener in
  `src/main/security.ts`. Adding another there is how the CSP disappears without a trace.
- **CORS is supplied by the platform, not by the backends.** They send no usable
  `Access-Control-Allow-Origin` — React Native never needed one, a browser context does — so the
  listener rewrites it for `*.safely.app` responses. Details that matter if you touch it:
    - Preflights _are_ visible to `webRequest` (electron/electron#22407, Electron ≥ 9), so an
      `OPTIONS` the backend answers with 404/405 is rewritten into `HTTP/1.1 200 OK` plus the allow
      headers. Verified against the real sync API: a GET carrying `Authorization` reaches the
      server.
    - `Authorization` is listed explicitly in `access-control-allow-headers`. The `*` wildcard
      covers every header **except** that one, and both the sync API and its SSE stream send it.
    - **Every custom request header a `@safely/core` client sends has to be in that list**
      (`ALLOWED_REQUEST_HEADERS`): the backend's own allow headers are dropped with the rest, so a
      header missing there fails the preflight inside Chromium and the request never leaves the
      renderer — a proxy outside the app shows a successful `OPTIONS` and no `POST`.
      `test/main/security.test.ts` pins the list.
    - Existing `access-control-*` headers from the backend are dropped, not respected: the sync API
      answers with its own host as the origin (`Access-Control-Allow-Origin: sync.safely.app`),
      which no browser accepts, and two values are invalid as well. When the backends serve a
      correct policy, this block can go — and it must go for a future web build, which has no
      privileged process.
    - Wildcards are legal here only because no request carries credentials (no cookies, no client
      certs). Do not introduce `credentials: 'include'` without revisiting this.
- Permissions are denied by default. The **camera** is the one media exception: granted to the top
  frame for a video-only request, refused when the microphone is asked for alongside it. The check
  handler is looser than the request handler on purpose — `desktop-qr.md` has both halves. **HID**
  is its own branch: the check handler opens `navigator.hid`, and the device permission handler
  grants Ledger's vendor id and nothing else — `desktop-ledger.md`.
- Fuses in `forge.config.ts` disable `RunAsNode`, the inspector and `NODE_OPTIONS`, and enable asar
  integrity validation.

## Why the app loads from `safely://app`

In production the renderer is served by a custom privileged scheme (`src/main/app-protocol.ts`), not
`file://`: a file page gets an opaque origin, which makes IndexedDB and localStorage — where the
wallet keeps synced state — unreliable, and weakens CSP. The dev server is a different origin
(`http://localhost:*`), so browser storage does not carry over between `start` and a packaged build;
`src/main/paths.ts` keeps the dev profile in a separate `userData` directory for the same reason.

## Deep links

Two kinds, the same two mobile handles, both arriving in main and nowhere else. On macOS a URL
never comes through argv or `second-instance`; on Windows the `safely://` link comes **only** that
way — `process.argv` on a cold start, the `second-instance` argv afterwards — because the MSIX
manifest declares the scheme and the OS launches the app with the link as an argument.
`DeepLinkReceiver.receiveArguments` takes the one argument that parses as a URL of our scheme and
nothing else, so a switch cannot ride in with a link:

- `safely://…` through `app.on('open-url')`. The bundle declares the scheme with `protocols` in
  `forge.config.ts` (`CFBundleURLTypes`), and macOS registers only what the Info.plist declares, so
  `setAsDefaultProtocolClient` runs only when packaged and **`pnpm start` never receives a link** —
  a `package:mas` build does, `open safely:///tab/updates` from a terminal drives it. The same
  scheme serves the renderer (`app-protocol.ts`), which is a different mechanism: a link is a string
  handed to the app, never a request the handler answers, and `safely://app/…` resolves to no route.
- `https://link.safely.app/…` through `app.on('continue-activity')` with the type
  `NSUserActivityTypeBrowsingWeb` and the URL in `details.webpageURL`. `will-continue-activity` is
  not handled on purpose: AppKit calls `continue` regardless of its answer, which only decides who
  draws the Handoff indicator. The entitlement is `com.apple.developer.associated-domains` on the
  main plist — a **capability**, so the profiles have to grant it (`desktop-signing.md`) — and the
  domain's `apple-app-site-association` has to list `3ZVCUSJU6R.com.safely.wallet-desktop` next to
  the mobile app ID; Apple's CDN fetches the file within a day and devices re-check weekly, so a
  change there is not visible at once. A link clicked in Safari on the same domain stays in Safari
  by Apple's rule; one from Mail, Messages or Notes opens the app.

`DeepLinkReceiver` (`src/main/deep-links.ts`) subscribes **before `ready`** — on a cold start the
URL arrives before the window exists — and keeps one slot, last wins. It pushes nothing but a
notification (`deepLink.received`, plus revealing the window); the renderer **pulls** the URL with
`deepLinks.take()`, and the slot empties on the take. Pull rather than push because the renderer is
often not listening when the link arrives — cold start, the lock screen, onboarding, a `reload()` —
and the slot simply waits. `useDeepLinks(onLink, isEnabled)` (`features/deep-link`) is that pull:
it takes on mount and on each notification, **but only while the screen can act** — not while the
passcode prompt is open, not while `isEnabled` is false — and otherwise leaves the URL in main's
slot; nothing is parked in the renderer. Two screens use it: `MainScreen` takes everything (a route
becomes `onNavigate`, the import of a Demo wallet opens `ImportFlameDevnetWalletModal` next to
`MainPage`); `WelcomeScreen` takes only between onboarding steps and acts only on that import — it
is the one link that starts an onboarding (the phrase becomes the first portfolio, passcode and
biometry follow) — and drops a route, which means nothing without an account. `AppLock` unmounts
the tree while locked and `OnboardingGuard` keeps `MainScreen` off it until onboarded, so a link
applies right after unlock and a route that arrived during onboarding applies when the flow itself
reaches main — never before, which is how the biometry step would be skipped. The modal receives
the phrase and the name as the raw link parameters and parses them itself with the `@safely/ux`
parsers mobile uses; the link puts them in the query or the fragment, and `resolveDeepLink` reads
both through `fragmentToQuery` from `@safely/ux`, the same helper mobile's linking options apply.

The path vocabulary is shared: `DEEP_LINK_PATHS` in `@safely/ux` (`shared/linking`) is mobile's
`linking.path` tree built by `defineDeepLinkPaths`: a node's `segment` is what mobile declares, its
`path` the full route `resolveDeepLink` maps onto a `MainView`, accepting `safely://tab/…`,
`safely:///tab/…` and the https form alike. A path desktop has no screen for is ignored with a
warning that **never includes the URL**: a link can carry a seed phrase in its fragment. The scheme and the host come from
`@safely/ux` too (`APP_URL_SCHEME`, `UNIVERSAL_LINK_HOST`); main takes the scheme through the
`@safely/ux/deep-link` subpath; the entitlement restates the host and `forge.config.ts` the scheme
(`mobile-app.md`).
Not yet verified on a signed build: whether `continue-activity` fires in the MAS sandbox is what the
first TestFlight build shows (the profile already carries Associated Domains).

Closing the window ends the whole app — renderer, sync engine and main process. There is no
`window-all-closed` handler, and Electron's default without one is to quit, on macOS as everywhere
else: `pnpm start` exits 0 the moment the window closes — measured, not assumed. Staying alive
windowless is the macOS convention and would take that handler; until it exists, the next launch is
a cold start that boots the engine from scratch and re-reads everything from the store, and
`revealMainWindow` (`src/main/index.ts`) only ever reveals a window that is still there — `activate`
or a second launch on a hidden or minimised one. The one window it can find missing is the one
startup is still creating: before `createStores` it does nothing (startup shows the window anyway),
after it joins the creation in flight (`ensureMainWindow`, so a Dock click never builds a second
window) and shows and focuses the result. So nothing
may depend on renderer memory outliving the window: whatever has to survive is written through a
store before it matters. Hiding (Cmd+H) keeps the renderer and lets Chromium throttle its timers —
`backgroundThrottling` stays at its default — and main reports the hide and the show to the renderer
as app-state events. A single instance lock guarantees one sync engine per machine. Neither path
needs store handling, there being no unlocked state to lock, but a renderer-side passcode session
would have to expire on one of them.

The window comes back where it was closed: `WindowStateStore` (`src/main/window-state.ts`) keeps
the normal bounds and the full-screen flag under `main..windowState` in the `regular` store,
written 500 ms after the last resize or move and once more on `close`, and `createMainWindow`
spreads them over the defaults; a position that no longer overlaps a display by 100px keeps only
the size. A store that cannot be read (a corrupt `regular.json`) yields the defaults with a warning
instead of an error: the window must still open, because the renderer is what reaches the store
again and shows `FatalError`. Being in the store, it goes with `clearAllData` — a wiped app opens like a fresh one.

The renderer's logger writes to its devtools console, which is invisible when the app is driven from
a terminal, so `src/main/window.ts` forwards renderer console messages, `did-fail-load` and
`render-process-gone` into the main logger. That is how a renderer that dies during boot stays
diagnosable.

## Log files

Both processes log through `FileTransport` from `@safely/sync` — the mobile policy and the record
format in one class, which mobile now drives too (`FileTransport.parse` reads a line back): nothing
below WARN reaches the disk on its own, a warning is written alone, an error together with the
up-to-1000 records that preceded it. Both transports sit behind `SanitizedTransport` (now in
`@safely/core`, the one `@safely/core` import main makes) — main's file receives the forwarded
renderer console too. The renderer hands its lines to main over the one-way `logs.append` channel
(`ipcRenderer.send`: a record must never wait on the disk); main's logger is built complete at
import — `app.getPath('logs')` is usable before `ready` (measured on Electron 43), so the first
record main writes is already on disk, including a keychain failure that exits during module
evaluation. Its device field is `os.hostname()`, not `scutil`: nothing that spawns a process belongs
on the import path. `src/main/logs/log-file-store.ts` owns `app.getPath('logs')` —
`~/Library/Logs/Safely` under `pnpm start`, and the same path inside the sandbox container
(`~/Library/Containers/com.safely.wallet-desktop/Data/Library/Logs/Safely`) in a packaged build
(on a Windows/Linux target `logs` resolves under `userData`, and the path would then have
to go through `useSeparateDevUserData()` like the stores): one `safely-<day>.ndjson` per UTC day,
seven days kept, 2 MB in total — a cap on what a leaked directory can hold, the same budget as
mobile; retention is enforced on start and before anything leaves the directory (`read`, `share`),
where mobile does it on start and `share` only. Erasing is a two-process affair: `appClearData`
deletes the files and resets main's context buffer, and the renderer resets its own in
`clearAllData` — a buffer that survives an erase writes the pre-erase context back on the next
error. In development the forwarded renderer console duplicates a renderer warning in main's file —
the renderer only has a console transport there.

**Sharing the logs reveals the folder on macOS and saves a copy on Windows** (the `logs.share`
handler in `src/main/ipc.ts`). The MSIX redirects writes under `%APPDATA%` into
`%LOCALAPPDATA%\Packages\<family>\LocalCache\Roaming`, the app sees the path it asked for, and
Explorer, which runs outside the package, is handed a folder that does not exist ("Location is not
available"). Deriving the real path from the install directory was considered and rejected: it
rests on the package layout, and a registered loose layout does not parse. So a save dialog asks
where, and `LogFileStore.exportTo` writes one file with the retained records **sorted by time** —
on disk they are not, because an error brings its earlier context with it, and the two processes
number `s` separately. That copy is outside the retention budget and outside an erase, by the
nature of sharing; the path comes only from the dialog, and the file is never opened afterwards.
Gaps in `s` are not lost records: TRACE and DEBUG take a number and are filtered out of a packaged
build.

## Build

`electron-forge` (7.x) + `vite` (6.x) — `pnpm --filter @safely/desktop start | package | make`.

- **Each native addon is built by one script**: `build:native:mas` is `node-gyp rebuild -C
  native/keychain`, `build:native:win32` is the same over `native/windows-security`. `package:<target>` and
  `make:<target>` run theirs first; `start` needs neither, because development is aliased to the
  stub. The build tooling belongs to the app:
  `node-gyp` and `node-addon-api` are its devDependencies, and `binding.gyp` still resolves the
  headers because gyp runs `<!(…)` commands with the gyp file's directory as the working directory,
  from which node resolution walks up into `apps/desktop/node_modules`.
- **`native/keychain` is a plain folder, and turning it back into a workspace package is a
  regression.** pnpm gives every workspace project whose root holds a `binding.gyp` an implicit
  `install` script of `node-gyp rebuild` — the `gypfile` flag has nothing to do with it — so as a
  package it compiled on every `pnpm install` in the monorepo and failed the Linux CI job on the
  Objective-C++ sources; the only way to suppress that is an explicit `"install": "exit 0"`. A
  package bought nothing in return: nothing imports the addon by name, main loads the binary by
  path, and the surface it needs is declared in `src/main/plugins/keychain/types.ts`.
- **The packager copies `.vite` and nothing else** — the forge vite plugin sets that `ignore` itself
  and overrides any of ours. So `node_modules` never reaches the app: the addon ships as
  `extraResource` and is loaded from `process.resourcesPath` through `createRequire`, never an
  `import`. An asar unpack glob does not work here (`**/*.node` misses the dot-directory).
- **@electron/rebuild is off** — `rebuildConfig: { onlyModules: [] }`, an empty list that matches no
  module. The addon is N-API, so the Node-built binary loads in Electron unchanged, and forge's
  rebuild only blurred the picture: `start` rebuilt in the project tree, `package` inside the copied
  app directory where there is no `node_modules`, and the `.forge-meta` marker it leaves behind made
  `start` skip the rebuild after a source change.
- **The dev/prod plugin split is the bundler's**, not the code's: the development stub is a string
  inside `vite.main.config.ts`, resolved in place of `store/secret-backend` — the module that picks
  the platform's backend, so neither addon is loaded — by a plugin registered only for `serve`.
  Nothing branches at runtime, no module in `src/` can import the stub, and a packaged build has
  nothing to resolve it with. The test doubles are separate files that `src/` never exports
  (`test/main/store/macos/fake-keychain.ts`, `windows/fake-hello.ts`); `desktop-secret-store.md` has the reasoning
  and the trade-off.
- **The camera needs three build-time entries**, in `forge.config.ts` and `signing/`:
  `usageDescription.Camera` (Electron's own plist carries a generic string, which is what the macOS
  prompt would otherwise show), `extendInfo` plus `extendHelperInfo` with
  `NSCameraUseContinuityCameraDeviceType`, and `com.apple.security.device.camera` on the main
  entitlement plist — the helpers only inherit its sandbox (`desktop-signing.md`).
  `verify-signature.sh` gates the entitlement and the absence of a microphone one; `desktop-qr.md`
  says which of the three is actually load-bearing.
- **The Ledger needs `com.apple.security.device.usb`** on the main entitlement plist, gated by
  `verify-signature.sh` too; `desktop-ledger.md` has the WebHID side.
- `package:mas` produces the sandboxed MAS app (`out/Safely-mas-arm64/`), `make:mas` wraps it into the
  **`.pkg` App Store Connect takes** and needs `SAFELY_INSTALLER_IDENTITY` for that. Signing is
  env-driven and listed at the top of `forge.config.ts`: `SAFELY_SIGN_IDENTITY` turns it on,
  `SAFELY_SIGN_PROFILE` is mandatory with it (forge throws on one without the other, because a
  signature without its profile reaches nothing), `SAFELY_SIGN_KEYCHAIN` is for CI's throwaway
  keychain. The icon is `assets/icon.icns`, built from the designer's iconset with `iconutil -c
  icns`; `iconutil -c iconset` takes it apart again. Unsigned stays valid because the profiles
  are uncommitted, and signing is a prerequisite of the store rather than a cosmetic step: the
  hardened runtime is what keeps another process out of our memory, and the data protection keychain
  needs an embedded provisioning profile with `com.apple.application-identifier`. Never add
  `com.apple.security.cs.disable-library-validation` or `get-task-allow` to a production build —
  `signing/verify-signature.sh` fails on both, and CI runs it as a gate. A development-signed
  download needs its quarantine flag removed by hand.
- **The build number reaches the app twice, from one variable.** `SAFELY_BUILD_NUMBER` — CI passes
  the counter it allocated (`../../.github/workflows/desktop-build.yml`) — becomes
  `packagerConfig.buildVersion`, and macOS renders `Version 0.0.1 (42)` in the About panel out of
  Info.plist with no code involved; it is also a vite `define` in `vite.main.config.ts`, which
  `src/main/about-panel.ts` hands to `setAboutPanelOptions` so the panel is right in `pnpm start`
  too, where the bundle is Electron's own. Unset, `CFBundleVersion` falls back to `appVersion`
  (packager's default), so both keys read the package version, the panel has nothing to put in
  parentheses, and the code path says `local`. Two things bite: the global is replaced **only in the
  main bundle**, so a renderer read compiles and throws at runtime; and the About item comes from
  Electron's default menu, so a `Menu.setApplicationMenu` without `role: 'about'` silently removes
  it.
- **Store builds are signed only in CI, with Mac App Distribution, and reach testers through
  TestFlight** (`../../.github/workflows/desktop-build.yml`, `desktop-signing.md`); a
  developer signs a local build with their own development identity. Two consequences for anything
  that touches the build: CI proves the signature is well-formed and
  nothing more — whether securityd honours it is only visible when the app runs — and a change to
  the entitlements or the bundle id has to reach the provisioning profile before the workflow can
  sign again.
- **The vite version is pinned by forge**: forge 7 is published as CommonJS and does
  `require('vite')`, and vite ≥ 7 no longer has a `require` export condition. Don't bump vite past 6
  until forge 8 is stable.
- Entries in `forge.config.ts` are **objects** (`{ main: 'src/main/index.ts' }`) because the output
  file name comes from the entry key and main and preload share `.vite/build/`; two entries named
  `index` would silently overwrite each other.
- `vite.renderer.config.ts` is this app's own config — there is no shared preset in `@safely/web-ui`
  any more, so the React plugin, `dedupe`, `optimizeDeps.exclude` for the source-shipping workspace
  packages and `preserveSymlinks` all live here.
- The renderer sets `resolve.preserveSymlinks: false`, overriding forge's default. With pnpm, `true`
  would resolve react twice (broken hooks) and make the shared stylesheet look like a `node_modules`
  file to Panda's PostCSS plugin, which skips those.
- Panda is wired in `postcss.config.cjs` and points at the single config in `packages/web-ui`. The
  callable plugin is `require('@pandacss/postcss').default`; the object plugin form fails.
- Two workspace-level settings exist only for forge: `hoistPattern: ['*']` (already pnpm's default —
  forge refuses to package unless it is stated explicitly) and the `@electron/node-gyp` override
  (forge's transitive `@electron/rebuild` declares it as a git URL, which `blockExoticSubdeps`
  rejects). Neither changes the installed layout.
- `pnpm install` does not always run electron's postinstall; if `node_modules/electron/dist` is
  missing, run `node install.js` inside that package. Only `pnpm start` needs it: `package:mas`
  downloads Electron's MAS build on its own and packages without `electron/dist` — measured
  locally, which is why the TestFlight workflow has no such step.
- `productName` in `package.json` decides `app.getName()`, the `userData` directory and the bundle
  name — without it they would all be the scoped package name.
