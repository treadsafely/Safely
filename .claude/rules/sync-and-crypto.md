---
paths:
  - 'packages/sync/**/*.ts'
  - 'packages/slottree/**/*.ts'
  - 'packages/sync-storage/**/*.ts'
---

# Sync, state format and cryptography

This is the riskiest part of the repository: a mistake here doesn't break the current session, it
breaks cross-device compatibility or user privacy. The format and the protocol are specified —
change the spec and the code together, never the code alone.

- `packages/sync/doc/spec.md` — key hierarchy, offline/online account creation, device onboarding and
  reconnect, device list and its signatures, snapshots and proofs, server validation, SSE stream.
- `packages/sync/doc/threat-model.md` — what compromise of each key means, trust boundaries, known
  limitations (notably device revocation) and what is out of scope.
- `packages/slottree/docs/spec.md` — slot types, stamps (author + time), merge protocol;
  `implementation.md` and `versioning-examples.md` cover the implementation and versioning examples.

## Invariants

- The server only ever sees ciphertext and metadata. Nothing decrypted goes into API calls,
  analytics or logs; keys and secrets must not leak through error messages (`filterSensitiveData`).
- Cryptography comes from `@noble/*` and `@scure/*` via `catalog:` (hashes, curves, ciphers, bip32,
  bip39, btc-signer). Don't write your own primitives, key encodings or KDFs.
- On-device secret encryption goes through `ISecretEncryptor` (`packages/core/src/di`), i.e. the
  platform's secure storage — not JS-side constants. It has two subtypes, told apart by the `kind`
  discriminant and picked by what the secret unlocks: a mnemonic takes an `ISecureSecretEncryptor`
  (`BaseSecureSecretEncryptor`/`UnlockableSecureSecretEncryptor` in ux, binding a secure storage
  to `@safely/sync`'s `IVaultSecretEncryptor` over `VaultKey`, behind the presence check); synced
  data that must read without the passcode (the Flame view key) takes an `ISilentSecretEncryptor`
  (`SilentSecretEncryptor` over the account data key cached in `encrypted`, `AccountDataKey`,
  spec §1.4). Type a new consumer with the subtype it needs, never the base interface, and never put
  anything that can move funds behind the silent one. `IVaultSecretEncryptor` takes the storage per
  call and is not a core encryptor: a domain consumer never takes it directly.
- slottree's cbor encoding is deterministic: changing the encoding or field order changes merge
  results and hashes. That is a new format version, not an in-place edit.
- User-state schemas are versioned: `packages/sync-storage/src/v1` … `v8`, and `actual-version.ts`
  re-exports the newest one. A new field or a different shape means a new version plus a migration
  plus migration tests (`packages/sync-storage/test/v<N>/`, through the public slottree API: build a
  snapshot with the previous version list, open it with `syncedStorageVersions`, check both
  directions); older versions must stay readable.
- **`src/v<N>` imports from `src/v<N-1>` only** — prefer its barrel (`'../../v<N-1>'`) and
  `structure.ts`; never `v<N-2>` or older. Each version re-exports everything it keeps, so the
  previous one always has what you need; skipping a version
  silently picks up a schema that a later version has already replaced (e.g. v1's `sPortfolioType`
  without `LEDGER`). Lint does not catch this.
- A version that has shipped is frozen: a further change is a new version, never an edit to that
  one — two branches editing the same v-N produce schemas no merge can reconcile.
- A downgrade projection patches the entries of a record, never the record itself: `update` on the
  whole field rebuilds the subtree, which drops tombstones (a revoked device reappears) and flattens
  the child stamps, so later edits stop winning the merge. `updateEach` throws on a `null` field —
  guard a nullable record with `when`.
- A value the older schema cannot express is mapped onto the nearest one it can, not dropped: v5
  projects the free-form `platform` of `devicesMeta` onto v4's `ios`/`android` enum, because an app
  on the older version must still see the device in its list and be able to revoke it.
- An item the older schema cannot express at all (v7's `FLAME_DEVNET` portfolio for v6) is hidden
  with `deleteEach`, never with `update(['portfolios'], list => list.filter(…))` (v2 did that for
  `LEDGER`; don't copy it). `update` re-stamps the whole array with its old stamp and loses its
  tombstones, so the older clients stop receiving *every* later edit and deletion of the items they
  do support. `deleteEach` drops only the matched items and leaves the rest as they are.
- Upgrading drops data only when the type itself is retired: v8's `projectUp` deletes v7's
  `FLAME_DEVNET` portfolios on purpose — Flame moved into testnet BIP-39 portfolios, and turning a
  devnet wallet into one would need its phrase (for the BTC xpub), which a projection cannot reach.
- `packages/sync/src/api/generated/**` is the generated OpenAPI client (`apis/`, `models/`,
  `runtime.ts`). Hand edits get overwritten — change the API spec/generation instead, and keep
  wrappers and domain logic outside `generated/`.
- Sync lifecycle logic is the xstate machine in `packages/sync/src/sync-machine`; add behaviour as a
  state/transition, not as an external flag.
- Both sides of a pairing learn the other's identity public key, because a "device linked" screen has
  no other handle on the device it just met. `ISyncAccount.connectToNewDevice` answers the **new**
  device's ikPub; its name arrives later over sync, so `useConnectAccountToNewDevice` waits for
  `devicesMeta[ikPubHex]` to land (bounded, and it resolves anyway on timeout) before returning the
  hex. The other direction travels inside the onboarding message payload, which now carries the
  sender's own ikPub after the master key, and reaches the UI as `OnboardedAccount.inviterIkPub` —
  `null` on reconnection, and on a payload written before the field existed. That field is **appended,
  not versioned**: the payload's `0x01` header stays, and an older receiver skips the trailing bytes
  because the master key carries its own length, so a new sender still onboards an old device. Append
  the next field the same way. It is a claim rather than a proof — the onboarding key is derived from
  the ephemeral exchange alone — so use it only to look a device up in the synced device list, never
  as authorisation; `packages/sync/doc/spec.md` §2.2 has the reasoning.

## Tests

Merge and versioning are covered by property-based tests (fast-check) in
`packages/slottree/test/properties/**`. After changing slottree or sync-storage, run the whole
package's suite (`pnpm --filter @safely/slottree run test`), not just the file you touched — the
invariants cross-check each other.
