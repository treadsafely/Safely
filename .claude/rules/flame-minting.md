---
paths:
    - 'apps/mobile/src/entities/flame-mint/**'
    - 'apps/mobile/src/features/flame-mint/**'
    - 'apps/mobile/src/features/chart/MintPriceChart/**'
    - 'apps/mobile/src/screens/*Mint*/**'
    - 'packages/core/{src,test}/**/*-mint/**'
    - 'packages/ux/src/entities/flame-mint/**'
    - 'packages/ux/src/features/mint-flow/**'
    - 'packages/ux/src/shared/api/useFlameMint*'
---

# Flame minting

How minting works, the rules the client follows, and the spec the mint service has to be brought to.
**❓ Qn** marks a point with no settled answer; all of them are in
[Open questions](#open-questions).

Sources: `flame-spec` `main` @ `54b3dcdf` (2026-12-16), `consensus/seal-chain.md`;
`safely-flame-mint-backend` `main` @ `63f186c8` (2026-12-14). Re-check both before relying on a
number.

## How it works

FLM is minted by burning BTC in favour of a Flame node: the burn gives the node voting weight, and
the reward goes straight to the Flame address written into the burn. The wallet signs the whole
chain of burns in advance, one tx per period (`D` blocks, today 144), each spending the reserve
output of the previous one. The mint service stores the chain and broadcasts each tx, the first one
included, when its lock height comes; the client never broadcasts a tx of the chain. It has no keys:
it can be on time, late or silent, but cannot change an amount or an address.

```
Wallet                        Mint service                    Bitcoin
  | signs tx0..txN                 |                              |
  | PUT /commitments/{id} -------> | validates, stores            |
  |                                | every 30 s: lock <= tip?     |
  |                                | tx0, tx1, ... -------------> |
  | GET /commitments, /burns ----> | history                      |
  | reserve refund ---------------------------------------------> |
  | DELETE /commitments/{id} ----> | stops broadcasting           |
```

The reserve is the account's own address `2/0` (P2WPKH). The wallet scan covers chains 0 and 1 only,
so money there is not part of the balance the user sees.

### What Flame requires of a burn

- Included in block `b`, a burn votes at heights `max(genesis + 1, start, b + 6)` to
  `start + duration − 1`, inclusive. So it must be in a block by `start − 6`; every block later
  loses one of its `duration` heights, while the BTC is burned in full.
- `144 <= duration <= 65535` and `amount >= duration`, or Flame ignores the burn and Bitcoin still
  destroys it. Weight per height is `V = floor(amount / duration)`; the rest of the division (less
  than `duration` sat) burns without weight.
- The first output that is not `OP_RETURN` carries the burn. The node takes it over by spending that
  output into its own chain, and heights missed before it does are lost. ❓ Q2
- Burns in blocks before `genesis − 288` are ignored.
- The reward is `(subsidy + block fees) × V / N[h]` for each height the node sealed in time, where
  `N[h]` is the sum of `V` over all burns scheduled at `h` and the subsidy is 50 FLM before the
  first halving. It is paid in Flame block `start + 243`.

### BURN record

The script is exactly `6a 42` and one 66-byte push. Flame reads the first direct push only: a record
split over several pushes burns the BTC for nothing.

| Bytes | Field          | Value                                                 |
| ----- | -------------- | ----------------------------------------------------- |
| 0–3   | selector       | `BURN`                                                |
| 4–59  | reward address | the wallet's spend key, a 56-byte decaf448 public key |
| 60–63 | start          | u32 LE                                                |
| 64–65 | duration       | u16 LE, `D` from the plan                             |

**Key.** Flame keys are on decaf448 since `@runflame/wallet-*` `0.0.1-rc.57` (flame-lib PR #80).
`FlameMintBurnScriptEncoder` takes the plan's receiving address (`t1…` + `i1…`, 98 characters each,
bech32m of one 56-byte key, so longer than bech32m's default limit of 90), checks both halves and
writes the first, which equals the wallet's `predicate`. The mint service checks the same:
`flame_address` must be a Flame tracking or receiving address of 56-byte keys, or
`422 chain_invalid`. Wallets created before rc.57 hold ristretto255 keys and addresses of 32 bytes
that the SDK, the node and the service all refuse; nothing migrates them.

### Timing

Our letters; in `flame-spec` `G` is genesis and `L` the last height of a burn.

| Letter | Meaning                                        | Set in                                                         | Value          |
| ------ | ---------------------------------------------- | -------------------------------------------------------------- | -------------- |
| `F`    | notice Flame requires before `start`           | boot config `burn_notice_blocks`, service `BURN_NOTICE_BLOCKS` | 6              |
| `G`    | our slack for a late confirmation              | boot config `burn_gap_blocks`                                  | 10, at most 20 |
| `L`    | last block that confirms the burn without loss | computed, `start − F`                                          |                |

`D`, the duration of a burn and the step of the chain, is not a setting but a field of the plan:
`burn_duration_blocks` in the API, `durationBlocks` in the client, 144 to 65535, the same in every
tx of a chain. The UI offers no choice yet: a start takes `FLAME_MINT_DEFAULT_DURATION_BLOCKS` (144)
and a change keeps the value of the current plan. `burn_per_period_sats` is the amount of one burn,
so for `D` blocks; the app shows and takes amounts per day and converts them in mobile
`entities/flame-mint/burn-rate.ts` (a day is 144 blocks whatever `D` is).

```
lock_height = L − 1 − G
start       = lock_height + 1 + G + F

tip < lock_height             wait
lock_height <= tip < L        may broadcast if fees allow, the service picks the cutoff
past the cutoff               never broadcast, the chain is stalled
```

With lock 1000: no loss if confirmed in 1001–1011, start 1017. How long before `L` the service stops
broadcasting is its own setting: the client does not know it and the contract does not fix it.

## Availability

Minting needs both chains. `useIsMintAvailable` / `useActiveMintWallet` (ux `entities/flame-mint`)
answer only for a BIP-39 portfolio (signable BTC) that also has a Flame wallet; the plan's Flame
address is that wallet's `receivingAddress`. The mint tab is registered with
`if: useIsMintAvailable`, so today only a testnet wallet created since v8 shows it.

## Nodes

- **Nodes come only from a link**, never from a form: `safely://add-mint-node?…` or
  `https://link.safely.app/add-mint-node?…` with exactly `node_btc_address`, `allowed_flame_wallet`
  and `name` (`parseMintNodeLinkParams` in core, a strict zod object — an extra, missing or repeated
  key rejects the whole link). A deep link opens `AddMintNodeModal` through its `linking.path`; the
  same URL in a QR code is the external-input scheme `mint-node` (`MINT_NODE_LINK_PREFIXES` restate
  the ux scheme and host), and the home scanner navigates to the same modal. An invalid link, or no
  account to write to, is an error toast and the modal closes. There is no node commission anywhere.
- **A node is identified by its BTC address**, the one burns are paid to; there is no separate node
  id in the models, the storage, the API or the navigation. The address is compared as a string, so
  it is kept in the form `BtcAddress.normalize` returns: a QR code may carry bech32 in upper case,
  and the link parser normalizes it. A stored node in any other form is skipped. A node that changes
  its address is a new node to us; a node has one permanent address for all its users.
- **The address is where burns are picked up, not a seal chain id.** Flame follows outpoints: each
  burn starts its own chain at the node's output, and the node merges it into its main chain by
  spending both in one tx. The controlling script may change after that. So a node has to watch the
  address, pick a burn up before its `start` (heights missed by then are lost), and keep the key of
  an old address while chains signed to it are alive. The address proves neither that the node is
  working nor who owns it: the user trusts the source of the link. The BFT key (`ID01`) is no id for
  us, since a node may rotate it and a link cannot prove it belongs to the address.
- **Nodes live in synced storage** (`mintNodes`, sync-storage v8) like contacts, keyed by
  `btcAddress`, so a link for a known node adds its Flame wallet to that node's `flameWallets` (an
  indexed array, so concurrent adds merge) and unarchives it, while a link that changes nothing is
  `MintNodeAlreadyAddedError`. Settings → Flame nodes (shown when minting is available) only renames
  and archives; archiving keeps the entry, so past setups and burns still resolve its name.
- `useMintNodeList` returns all nodes, `useMintNodes` the unarchived, and `useAvailableMintNodes`
  those that list the active wallet's Flame address — the only ones the setup form offers: none
  disables Next, one shows no picker, more open a `PopupMenu`. With no available node, no minted FLM
  and no active mint the mint tab shows `MintNoNodes` instead of its content.

## The burn chain (`FlameMintCommitmentBuilder`)

- **A chain takes all the money**: the first tx spends every non-dust UTXO of the wallet and the
  reserve. Change between periods goes to the reserve address, never to the wallet.
- **Sizes are fixed in the client, rates come from the service** (`GET /v1/mint/fee-rates`,
  `MintFeeRates`), read once per chain and signed into every tx of it; the service cannot raise them
  later. Nothing limits the length of a chain: when fees outgrow the signed rates, the service holds
  the txs ([item 3](#3-late-transactions)). There is no fallback: without the rates nothing is
  signed, and a rate outside 1–1000 sat/vB is refused, since the service is not trusted with money.

    | Payment     | Amount                                                                     |
    | ----------- | -------------------------------------------------------------------------- |
    | network fee | real size of the tx × `burn_tx_sat_vb`; the forecast takes 218 vB          |
    | node output | `max(546, 68 vB × node_output_sat_vb)`, rounded up (`flameMintNodeOutput`) |

    68 vB is what spending a P2WPKH output costs, 546 sat the dust limit of P2PKH, the highest of
    all address types. The transfer before a change and the refund are sent at once, so they take
    the rate from the BTC API instead: fast for the transfer, normal for the refund.

- **One unlock per submit.** Each tx of the chain is signed on its own, since the next one spends
  its reserve output and its fee depends on the signed size. So the flow takes a signing resource
  once (`builder.unlockSigning()` → `SignableBtcWallet.unlockSigning()`, an `IBtcSigningResource`
  held with `using`) and hands it to `sign`, `signReserveConsolidation` and `signRefund`: the key is
  unlocked when the resource is taken and wiped when it is disposed. A stop takes it before it knows
  whether there is anything to refund.
- **Every tx is `BURN`, the node, then change.** The node's output must be the first one that is not
  `OP_RETURN`: that output carries the burn's voting rights, so without it they stay with our own
  reserve and earn nothing.
- **The last burn is at most the plan's rate and above dust.** After the full burns, what is left is
  burned by one partial tx. The remainder is counted after the network fee and the node output:

    | Remainder                                        | Last tx                                                      |
    | ------------------------------------------------ | ------------------------------------------------------------ |
    | above 294 sat (P2WPKH dust) and at least `D` sat | a partial burn of all of it, no change                       |
    | anything less                                    | none of its own: the last full burn returns it to the wallet |
    | the same, and the wallet change would be dust    | the last full burn leaves it to the miners                   |

    A chain may be a single partial burn. If even that does not fit, signing fails with
    `FlameMintInsufficientFundsError`. The builder rejects a plan below `D` sat per period, the
    limit of Flame. The setup form asks for at least 5000 sat a day (`MIN_BURN_PER_DAY_SATS`), as
    every tx also costs the node output and the network fee; the last partial burn may be smaller,
    and the service does not check this minimum.

- **A burn starts `1 + burn_gap_blocks + burn_notice_blocks` after its lock height**
  (`FlameMintBurnScriptEncoder`): 1 block because `nLockTime` L confirms at L+1 at the earliest, the
  gap is our slack for late confirmation, and the notice is Flame's rule for how far ahead of its
  start a burn must be confirmed (6 blocks by `flame-spec` `consensus/seal-chain.md`) — each block
  later costs one of its voting heights. Both are in `blockchains.flame.<network>.mint` of the boot
  config; they are signed into the `OP_RETURN`, so they have no default and a mint entry without
  either is dropped. Lock heights stay `D` apart whatever the values, so burns stay back to back.

## Start, change, stop

- **Start**: the first lock height is the tip, so the service sends tx 0 on its next pass after the
  PUT, like every other tx of the chain. A start right after a stop still overlaps the period
  already paid for. ❓ Q7
- **Change**: the new chain starts when the period already paid for ends (`next_lock_height` of the
  active commitment, or the tip if that has passed). It is therefore locked to a future height and
  cannot cancel the old one itself, so a separate tx (`signReserveConsolidation`) first moves the
  wallet and the reserve into one reserve output. It is broadcast only after the new chain is
  signed. If the service then refuses the new chain, the old one is already dead: the client stops
  it on the service too, and the money waits in the reserve for the next start.
- **Stalled**: the service did not send a burn in time, mostly because of fees (`stalled`). The
  client treats the commitment as the one in force (`resolveActiveMintCommitment`), so a change
  replaces it at fresh rates and a stop returns the reserve; the mint tab shows "Needs attention"
  and no end date.
- **Stop**: every reserve UTXO goes back to the wallet's main address (`signRefund`), then the
  service is told. The refund alone already makes the chain invalid.

### No local copy

The client keeps nothing about a commitment: no head, no signed txs, no queue of requests. The state
is the service's list plus the reserve in Bitcoin, read again before every action. Reconciling a
local copy with both was tried and dropped as too complex. Only the nodes are stored.

- The tx that cancels the old chain (transfer or refund) goes to Bitcoin first, then the PUT or
  DELETE, three attempts. Nothing is sent again after a restart (`MintCommitmentRegistrar`).
- **A change whose PUT fails**: the old chain is already dead, so the client also tries to DELETE it
  and shows the error. The money waits in the reserve and the next submit takes it from there.
- **A stop whose DELETE fails** still counts as done once the refund is out. The service ends the
  chain when it sees the reserve spent, until then the tab shows it as active. With nothing to
  refund the stop fails instead.

## Known client gaps

Not questions, just not done:

- Requests are signed with the first derivation, while the reserve belongs to the active one. The
  service identifies the wallet by the signature, so it rejects a chain of any other derivation.
- If the app dies between the cancelling tx and the PUT, the new chain is lost: the service ends the
  old one once it sees the reserve spent, and the user starts again.
- If the service loses a commitment, the app shows minting as not started and does not warn.
- After a failed change the money waits in the reserve with no active commitment, and the UI can
  only start again, not return it to the wallet.
- A tx 0 the network refuses is not visible: the service keeps the reason in its `last_error`, which
  the API does not return, so the tab shows the chain as awaiting funding until it stalls.
- The push about a stalled chain opens the mint tab of the active wallet, which may be another one.
- Next stays disabled while the price or the fee rates are unknown. The mint tab is shown even when
  the boot config has no mint service.

## Mint service: how it works today

One instance serves one BTC network, on Postgres and `safely-bitcoin-backend`. A wallet, identified
by the xpub in the request signature (`Authorization: Safely-RO …`), has at most one unfinished
commitment. Repeating a PUT with the same id and body returns the stored one.

```
PUT --> awaiting_funding --(tx0 confirmed)--> active --> ended        (`stalled` comes with item 3)
                |                                         ^
                +-----------------------------------------+
```

| `end_reason` | When                                                             |
| ------------ | ---------------------------------------------------------------- |
| `changed`    | a new commitment of the same wallet arrived                      |
| `stopped`    | DELETE, or the reserve was spent elsewhere                       |
| `exhausted`  | the last tx confirmed                                            |
| `failed`     | 10 refused broadcasts in a row while the reserve still has money |

Every 30 s, per wallet: re-send txs that dropped out of the mempool, send in order everything with
`lock_height <= tip` up to the first failure, end the chain once its last tx confirms.

| Method                             | Signed | Purpose                              |
| ---------------------------------- | ------ | ------------------------------------ |
| `GET /v1/mint/price/current`       | no     | price, `null` for now                |
| `GET /v1/mint/price/chart`         | no     | chart, empty for now                 |
| `PUT /v1/mint/commitments/{id}`    | yes    | start or change                      |
| `DELETE /v1/mint/commitments/{id}` | yes    | stop broadcasting                    |
| `GET /v1/mint/commitments`         | yes    | history, newest first                |
| `GET /v1/mint/burns`               | yes    | broadcast burns, newest first, paged |

Errors: 400 `bad_request`; 401 `unauthorized`, `timestamp_skew`, `nonce_reused`; 404
`commitment_not_found`; 409 `commitment_conflict`; 422 `chain_invalid`, `network_not_live`; 503
`unavailable`. The client treats a 4xx other than 408 and 429 as a final refusal and may retry the
rest.

Storage: `commitments` (plan, reserve address, `replaces`, `body_hash`, lifecycle), `commitment_txs`
(`txid`, `raw_tx`, `lock_height`, reserve output, `seen_at`, `confirmed_height`, attempts) and
`auth_nonces`. `seen_at` is the time of the burn; a burn is listed from then on, confirmed or not.

## Mint service: required changes

Nothing has to stay compatible: not the API, not the data, not the chains already signed. The whole
change ships at once on a new database.

### 1. BURN record and start

Today: `start = lock_height + 9`, `duration` u32, 68 bytes.

- Accept only the exact script above. A record split over several pushes is refused.
- Compute `G = start − lock_height − 1 − F` and require `G <= 20` and a `G` that leaves room to
  broadcast before the service's own cutoff; `lock_height` and `start` grow by exactly `D`. `G` is
  the client's choice.
- `D` is `plan.burn_duration_blocks`, a new required integer field of the plan in the PUT and in
  every response, 144 to 65535. `duration` of every burn equals it, or `422 chain_invalid`. New
  column `commitments.burn_duration_blocks`. Do not assume 144 anywhere.
- The burn is at least `D` sat.
- New column `commitment_txs.start_height bigint NOT NULL`. Compute `L` from it, do not store it.

### 2. Boot config

```json
"flame": { "testnet": { "mint": {
    "api_url": "https://…",
    "burn_notice_blocks": 6,
    "burn_gap_blocks": 10
} } }
```

All three are required, or the client drops the mint service. `burn_notice_blocks` must equal
`BURN_NOTICE_BLOCKS`.

### 3. Late transactions

Today a tx is broadcast however late it is.

- Apply the rule from [Timing](#timing) before the first send and before a re-send.
- **Check fees before every first send.** The fees are signed and a burn cannot be undone, while an
  unsent tx burns nothing. Take a fee forecast for the next blocks and hold the tx while either
  fails:
    - the tx itself should confirm by `L` at its own rate;
    - its node output should pay for being spent (68 vB) at the lowest rate expected before `start`,
      as the node can wait for a cheap block. How far above that to tolerate is a service setting.
      ❓ Q2
- While a tx is held the commitment stays `active`. Check again on every block and send as soon as
  both pass.
- **Past the cutoff mark the commitment `stalled`** and never send its remaining txs, even if fees
  fall: skipping one is impossible, the next spends its change. The same for a tx that is late for
  any other reason: an outage, or the network refusing it. A refusal before the cutoff is retried on
  the next block; `end_reason` `failed` no longer exists.
- `stalled` is a new `status` (column `commitments.stalled_at`), not an end: `ended_at` and
  `end_reason` stay `null`, it still counts as the wallet's unfinished commitment, the money waits
  in the reserve. It leaves the status by a new PUT, a DELETE, or the reserve being spent elsewhere.
- On entering `stalled` send one push, see [item 10](#10-push-about-a-stalled-chain).
- A PUT whose tx 0 is already late gets `422 chain_invalid`, unless tx 0 is on the network.
- A tx still in the mempool past the deadline cannot be recalled: keep the chain and wait. If it
  confirms after `L`, log and count the lost heights and go on.

### 4. The node is an address

- `plan.node_btc_address` replaces `plan.node_id` in the PUT and every response, and
  `burns[].node_btc_address` replaces `node_id`. The address is the only node id: the service keeps
  no node list. It must be an address of the instance's network, or `422 chain_invalid`. Store and
  return bech32 in lower case, the client matches its nodes by the exact string.
- Output 0 is the burn with nothing deducted. Output 1 pays the node: the same in every tx of the
  chain and at least the dust limit of its address type, or the network would not relay the tx. Do
  not compare it with the current rate, it may have moved since the client read it.
- There is no node commission: `GET /v1/mint/nodes`, `totals.node_fee_sats` and the code
  `node_unavailable` are gone.

### 5. Changing a plan

A start and a change are checked alike, and the chain decides instead of `replaces`: the service
ignores that field (the client still sends it).

- New field `next_lock_height` (number or `null`) in every commitment: `lock_height` of the last
  broadcast tx + `D` of that commitment, even if it is the last in the chain; with none broadcast,
  `lock_height` of tx 0; `null` once ended.
- `lock_height` of tx 0 is at most `tip + D`, where `D` is the larger of the new plan's and that of
  the wallet's latest commitment, ended ones included: a change waits for the old period to end.
  Whether it overlaps the paid period is up to the client. If tx 0 spends the reserve address, check
  its signature with the value of that UTXO. Its input is not visible yet: `503`.
- A new commitment ends the wallet's unfinished one with `changed` if the old one can burn nothing
  more: the input of its next unsent tx is spent, none of its txs reached the network, or all are
  sent. Otherwise `409 commitment_conflict`. A change repeated after a lost PUT needs no rule of its
  own.
- **End a chain as `stopped` once its reserve output is spent outside it.** Check every block: the
  client does not repeat a lost DELETE. The output is missing from the UTXOs of the reserve while
  its parent tx (for tx 0 of a change, the transfer) is on the network. Re-send txs dropped from the
  mempool first, or their outputs look spent too.
- Keep as it is today: DELETE of an ended commitment answers 200 and changes nothing, of an unknown
  one 200 with `commitment: null`; a repeated PUT with the same id and body returns the stored
  commitment. The client relies on both when it repeats a request.

### 6. The last transaction

- Outputs: burn, node and at most one change output, never the reserve. All other txs: burn, node,
  reserve, nothing else, tx 0 included.
- The burn equals `burn_per_period_sats` in every tx but the last, where it is between `D` sat and
  `burn_per_period_sats`. A chain of one tx may be partial too.
- New column `commitment_txs.burn_sats`. `totals.burned_sats` and `burns[].burned_sats` come from
  it, not from a multiplication.

### 7. Flame data

Today: price `null`, empty chart, `minted_flm` `"0"` or `null`.

- Price is `N[h] / 50` sat per FLM before the first halving, without Flame fees. Bitcoin data is
  enough: every `BURN` since `genesis − 288`. `N[h]` is final from block `h − 6`.
- `minted_flm` is the sum of the rewards above, followed from output 1 of each burn tx and not by
  the node's address (the chain may move to another script). It needs a Flame node that reads the
  66-byte `BURN`. Answer `null` until the payout block.

### 8. Genesis

- `FLAME_GENESIS_HEIGHT` is required; until the height is announced every PUT gets
  `422 network_not_live`. It is a setting of the service: the client does not know it.
- Require `start >= genesis + 1` of tx 0, same answer otherwise. With `G <= 20` such a burn is also
  late enough not to be ignored.

### 9. Fee rates

New `GET /v1/mint/fee-rates`, not signed:

```json
{ "burn_tx_sat_vb": 12.5, "node_output_sat_vb": 20 }
```

- `burn_tx_sat_vb` is the rate for the burn txs of a new chain. They are signed now and sent over
  the next weeks, so it is a forecast with a margin and never below the current fast fee: tx 0 goes
  out at once.
- `node_output_sat_vb` is the rate at which the node will spend its output to take the burn over.
- Both are numbers from 1 to 1000, fractions allowed. How to compute them is up to the service. With
  no data answer `503`, not a made-up number: the client then does not sign.

### 10. Push about a stalled chain

The notifications service already maps a wallet to its devices: the client subscribes with the zpub
of every mainnet derivation. So the mint service calls it with the wallet's zpub, and the client
subscribes to nothing new.

- One push per commitment, in the language of the device. Text: the next burn was not sent in time,
  the BTC is safe, open the app to continue.
- `data.url` is `safely:///tab/mint`, which opens the mint tab; `target_ref` and the templates put
  the wallet name in, as for transactions.
- Needs an internal call between the two services, which does not exist yet.
- Not covered: testnet wallets and accounts with notifications off have no subscription. They see
  the status in the app.

### Tests

- Vector shared with the client. Spend key 56 × `0x11`, lock 1000, D 144, F 6, G 10, the whole
  script: `6a42` `4255524e` + `11`×56 + `f9030000` + `9000`.
- F 6: G 10 and 20 pass; G 21, a G too small for the service's cutoff and a `start` step other than
  `D` fail.
- `D` 144, 1008 and 65535 pass, 143 and 65536 fail, and so does a record whose `duration` differs
  from the plan. With 1008 the vector ends with `f003` instead of `9000`.
- Fail: u32 `duration`, two pushes, `OP_PUSHDATA1`, extra bytes.
- Broadcast in the example above: tip 999 waits, 1000 sends, the first tip past the cutoff (at the
  latest 1011) gives `stalled`; a tx already in the mempool then keeps the chain active.
- Fees: a tx whose own rate or node output is too low for the forecast is held and the status stays
  `active`; it goes out once the forecast falls within the window; past the cutoff `stalled`, one
  push, and nothing is sent after fees fall. From `stalled` both a new PUT and DELETE work.
- Tx 0 with `start = genesis` fails, `genesis + 1` passes.
- Fail: no node output, an output below the dust limit of its address type, different node outputs
  within one chain, the reserve before the node.
- Last tx: full burn with and without change and a partial burn pass; a reserve output, a burn below
  `D` sat or above the plan fail, and so does a partial burn anywhere else. `burned_sats` is the sum
  of outputs 0.
- PUT: tx 0 at the tip and up to `tip + D` passes, `tip + D + 1` fails; with an old `D` of 1008 and
  a new one of 144 the limit is `tip + 1008`. While the old reserve is unspent it gets 409 and the
  old chain goes on.
- Repeated change: the first transfer is out, its PUT never came, the second transfer spends the
  first; the PUT passes. The same PUT twice changes nothing.
- The reserve is spent by a refund and no DELETE comes: `stopped` by the next block, also before tx
  0 of a change is sent. A tx dropped from the mempool is sent again and does not end the chain.

## Open questions

For the protocol team:

- **❓ Q2. Picking a burn up.** Does a node spend each burn output on its own or in batches, and
  from what address type? We pay for 68 vB (P2WPKH); a P2WSH node needs more, and a burn nobody
  picks up earns nothing. How much of its own money is a node ready to add for the weight? The
  service holds burns by that tolerance.

For us:

- **❓ Q7. Stop, then start.** The new chain starts at the tip and overlaps the paid period, so part
  of a day burns at double rate. Should a start wait for that period to end?
- **❓ Q12. Size of a chain.** Nothing limits its length: 1 BTC at 5000 sat a day is over 10 000
  txs, some 8 MB in one PUT. Limit the number of periods in a chain (the rest of the money stays in
  the wallet or the reserve)?
