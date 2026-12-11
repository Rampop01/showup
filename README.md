# Showup

**Refundable RSVP deposits for free events, in tUSD8 on QDay Aevum testnet.**

Guests lock a small deposit to RSVP. The moment they're scanned at the door, it comes back. After the event, the deposits of everyone who didn't come are split between everyone who did. The money sits in a contract the whole time, never with the host.

- **Contract (Aevum testnet, chain 44005):** [`0x9FC1adCE9Ef4b4d89f00341eCdB2543Fa1364E17`](https://explorer-test.qday.info/address/0x9FC1adCE9Ef4b4d89f00341eCdB2543Fa1364E17)
- **Live app:** https://showup-two-ivory.vercel.app
- **Demo video:** https://youtu.be/pB3AG8YKEaU

> **How the video was made.** It is the live app on Aevum testnet, and every transaction in it is real. To record it in one take, the browser was driven by a script: the wallet popup is a scripted test wallet rather than MetaMask, and the door scanner's camera was fed a video of the guest's QR pass (the app still decoded it, signed the check-in and sent it on-chain). The "after the event" scene shows an earlier event (SU-002, *Live relayer check*), because the event created on camera runs for 3 hours.

## Contents

- [The problem](#the-problem) · [What Showup does](#what-showup-does) · [User flow](#user-flow)
- [Why it needs a chain](#why-it-needs-a-chain) · [On-chain proof](#on-chain-proof-aevum-testnet) · [Try it](#try-it)
- [Architecture](#architecture) · [Contract reference](#contract-reference) · [Relayer API](#relayer-api) · [Security model](#security-model)
- [Run it yourself](#run-it-yourself) · [Configuration](#configuration) · [Deploy](#deploy) · [Tests](#tests)
- [Known limits](#known-limits) · [Credit and license](#credit-and-license)

---

## The problem

Free events have a no-show problem. Anyone who has run a free meetup, training or workshop knows the pattern: a long RSVP list, a much shorter room. The host has already paid for food, chairs, a bigger venue and printed badges for 200. RSVPs cost nothing, so they mean nothing.

The usual fixes don't fit free events. Charging for tickets keeps out the people the event is for. Manually chasing RSVPs doesn't scale. A deposit only works if guests trust that whoever holds it will give it back, and with a person holding the money, that trust usually isn't there.

## What Showup does

1. **A host creates an event** with a title, venue, time, capacity and a deposit, say 1 tUSD8. Their browser generates a **door key** and registers its address with the event on-chain.
2. **Guests RSVP** by signing one EIP-3009 `ReceiveWithAuthorization` for exactly the deposit. Showup's relayer submits it, so **guests never need gas**. The deposit is locked in the contract.
3. **At the door**, the host's phone, or a volunteer's, scans the guest's pass QR. The scanner reads the chain, signs `CheckIn(eventId, guest)` with the door key, and the contract **sends the deposit straight back** to the guest.
4. **When the event ends**, every guest who came claims an **equal share of the no-shows' deposits**.

If the host cancels, or the event ends with nobody checked in, everyone takes their deposit back.

The host never receives a deposit, so a host has no reason to hope people stay home. Guests who come lose nothing and get a little extra. Guests who flake pay the people who showed up.

## User flow

**1. Find or host an event.** The home page lists upcoming events. Each card shows the deposit and how many people are going.

![Home page](docs/screens/01-home.jpg)

**2. Host creates the event.** Name, venue, start time, length, capacity and deposit (0.5 to 5 tUSD8). The ticket preview updates as you type. Creating is one transaction, and the only one the host pays gas for. The browser also makes a door key for the scanner.

![Host form](docs/screens/02-host-form.jpg)

**3. The event is live.** The host gets an invite link to share, a door scanner, and a door link for volunteers. Going, checked in, still locked and bonus per guest update live from the chain.

![Event created](docs/screens/03-event-live.jpg)

**4. Guest RSVPs with one signature.** The guest opens the invite link, connects a wallet and signs one tUSD8 authorization for exactly the deposit. No gas: the relayer sends it. The deposit is now locked in the contract.

![Guest signs the RSVP](docs/screens/04-rsvp-sign.jpg)

**5. Guest gets a door pass.** Their event page turns into a QR pass.

![Door pass](docs/screens/05-door-pass.jpg)

**6. Door scan.** On event day the host, or a volunteer with the door link, opens the scanner and points the phone at the pass. The door key signs the check-in and the contract sends the deposit back at once.

![Door scanner admits the guest](docs/screens/06-door-scan.jpg)

**7. Guest is refunded.** The guest's page turns green: "You showed up", and the deposit is back in their wallet.

![Guest refunded](docs/screens/07-refunded.jpg)

**8. After the event, no-shows pay the people who came.** Everyone who checked in claims an equal share of the no-shows' deposits. Here one guest came and one didn't, so the guest who came gets 1 tUSD8 back plus 1 tUSD8 bonus.

![Claim the no-show pool](docs/screens/08-claim.jpg)

**9. Everything is on Aevum.** Every RSVP, check-in and payout is a transaction to the Showup contract, viewable on the QDay explorer.

![Showup contract on the QDay explorer](docs/screens/09-explorer.jpg)

## Why it needs a chain

The whole product is "a deposit you can trust to come back." With a person or a company holding it, you have to trust them. Here:

- Funds only ever move to the guest who paid them (check-in, refund) or to guests who came (no-show pool). There's no owner, no admin, no fee, and no upgrade path.
- The rules are public and enforced: check-in opens one hour before the start and closes at the end; the no-show pool opens only after the end.
- Every RSVP, check-in and payout is an event on Aevum, so the host's attendance numbers can be checked by anyone.

## On-chain proof (Aevum testnet)

An end-to-end run through the app's own relayer. The guest wallets hold **no tQDAY**: every guest action is gasless.

| Step | Transaction |
|---|---|
| Deploy `Showup` | [`0x9fe92320…cbee77`](https://explorer-test.qday.info/tx/0x9fe92320161a8b40586b7332dcdb45ec03923da00270d05f5fbdffd5a2cbee77) |
| Host creates event #0 | [`0x4361aa4e…c94d2a`](https://explorer-test.qday.info/tx/0x4361aa4e3aec2212436fa067c02e97d3c95c50637f3b8cd096014b626dc94d2a) |
| Guest A RSVPs (gasless) | [`0x611feeba…4f6e43`](https://explorer-test.qday.info/tx/0x611feebad6a1dafca4c4e50fda937521b7a448a8e51d4865f5ec8af3384f6e43) |
| Guest B RSVPs (gasless) | [`0x6c87f0fe…039a5a`](https://explorer-test.qday.info/tx/0x6c87f0fecc7fdefadd7983bb161d9728befedd5b9eab1526f4d22a2f8d039a5a) |
| Door scans guest A, deposit returned | [`0x1c371946…25cf5d0`](https://explorer-test.qday.info/tx/0x1c37194627fa63f0cf9b1390f18467da3b8060ca7ec3707ef590d652125cf5d0) |
| Guest A claims guest B's deposit (+1 tUSD8) | [`0x33fe922c…1f8ae5`](https://explorer-test.qday.info/tx/0x33fe922cc754cba8ae48dbf58b88dd2f260382da1adbad49c645ada2721f8ae5) |

## Try it

1. Get test tokens: join the [QDay Discord](https://discord.gg/bYPhjmrSfK), react ✅ in `#verify`, then `/faucet <your address>` (1 tQDAY + 5 tUSD8).
2. **Host:** open the app → *Host an event* → pick "Starts in 20 min (demo)" → create. Creating is the one transaction that costs gas.
3. **Guest** (a second wallet, or a friend): open the invite link → *RSVP*. You sign once; no gas.
4. **Door:** on the host's device open *Door scanner* → *Start scanning* → scan the guest's pass. The guest's page turns green and their deposit is back.
5. When the event ends, the guest who came presses *Claim* and receives the no-shows' deposits.

## Architecture

```
            ┌──────────────── browser (Next.js app) ────────────────┐
  host ───▶ │ host page: create event, door key made + kept locally  │──── createEvent (host pays gas) ───┐
  guest ──▶ │ event page: sign EIP-3009 RSVP, show QR pass, claim     │──┐                                  │
  door ───▶ │ door page: camera scan → door key signs CheckIn         │──┤ signatures only                  ▼
            └─────────────────────────────────────────────────────────┘  │                    ┌──────────────────────┐
                                                                          ▼                    │  Showup contract     │
                                                       ┌──────────────────────────┐  tx        │  (Aevum testnet)     │
                                                       │ /api/relay (server)      │──────────▶ │  holds every deposit │
                                                       │ only Showup, 4 functions │            └──────────┬───────────┘
                                                       │ simulate → send → hash   │                       │ transfer
                                                       └──────────────────────────┘                       ▼
                                                                                              tUSD8 (EIP-3009 token)
```

The app reads everything straight from the chain: event data with `getEvent` (polled every 4 s), and the guest list from `Rsvped`, `CheckedIn` and `ShareClaimed` logs, read in 1,000-block chunks from the deploy block. There is no database. The server's only job is the relayer.

### What happens in one RSVP → check-in → claim

```mermaid
sequenceDiagram
    participant G as Guest wallet
    participant A as Showup app
    participant R as Relayer (/api/relay)
    participant C as Showup contract
    participant T as tUSD8
    G->>A: Open invite link, press RSVP
    A->>G: Ask for ReceiveWithAuthorization(to=Showup, value=deposit, nonce=rsvpNonce)
    G-->>A: Signature (no gas)
    A->>R: {action: rsvp, eventId, guest, signature}
    R->>C: rsvpWithAuthorization(...)
    C->>T: receiveWithAuthorization → deposit moves into Showup
    Note over G,C: Event day. The door scanner reads the QR pass.
    A->>A: Door key signs CheckIn(eventId, guest) (EIP-712)
    A->>R: {action: checkin, eventId, guest, doorSig}
    R->>C: checkIn(eventId, guest, doorSig)
    C->>T: transfer deposit back to guest
    Note over G,C: Event ends.
    A->>R: {action: claim, eventId, guest}
    R->>C: claimShare(eventId, guest)
    C->>T: transfer share of no-show pool to guest
```

## Contract reference

[`contracts/src/Showup.sol`](contracts/src/Showup.sol): Solidity 0.8.24, OpenZeppelin `EIP712("Showup","1")`, `SignatureChecker`, `SafeERC20`. One contract holds every event. There's no owner and no upgrade path.

### Timeline of an event

```
 createEvent        startsAt − 1h        startsAt                    endsAt
     │──── RSVPs open ────────────────────────│                           │
     │                     │─────────── door check-ins open ────────────│
     │                                                                 │── claimShare / refund (empty event) ──▶
     │──────────────── host may cancel (refund for everyone not yet checked in) ──────│
```

### Guest status

| Status | Meaning | How you get there |
|---|---|---|
| `None` | Not RSVPed | |
| `Going` | Deposit locked in the contract | `rsvp` or `rsvpWithAuthorization` |
| `Arrived` | Checked in, deposit already returned | `checkIn` with a door-key signature |
| `Claimed` | Arrived and took their share of the no-show pool | `claimShare` after `endsAt` |
| `Refunded` | Took the deposit back | `refund` after a cancel, or after an event where nobody checked in |

A `Going` guest who never arrives forfeits the deposit to the no-show pool.

### Functions

| Function | Who calls it | What it does / rules |
|---|---|---|
| `createEvent(title, venue, startsAt, endsAt, deposit, capacity, doorKey)` | Host | Title 1–120 bytes, venue ≤120, start in the future, end after start, deposit > 0, capacity > 0, door key ≠ 0. Returns `eventId`. |
| `cancel(eventId)` | Host only | Before `endsAt`. Everyone still `Going` can then `refund`. |
| `rsvp(eventId)` | Guest (pays gas) | Pulls the deposit with `transferFrom` (needs an approval). |
| `rsvpWithAuthorization(eventId, guest, validAfter, validBefore, v, r, s)` | Anyone (relayer) | Calls tUSD8 `receiveWithAuthorization` for exactly the deposit, with nonce `rsvpNonce(eventId, guest)`. |
| `checkIn(eventId, guest, doorSig)` | Anyone (relayer) | Doors open 1 h before start, close at end. Guest must be `Going`; `doorSig` must be the event's door key signing `CheckIn(eventId, guest)`. Sends the deposit back at once. |
| `claimShare(eventId, guest)` | Anyone | After `endsAt`, guest must be `Arrived`. Pays `pool / arrived`; the last claimer also gets the rounding dust. |
| `refund(eventId, guest)` | Anyone | Only if cancelled, or ended with 0 arrivals. Guest must be `Going`. |

RSVP rules: closed at `startsAt`, no RSVP from the host or door-key address, one per wallet, up to `capacity`.

Views: `getEvent`, `eventCount`, `statusOf(eventId, guest)`, `sharePreview(eventId) → (pool, perGuest)`, `rsvpNonce`, `checkInDigest`, and the constants `DOORS_OPEN_EARLY`, `MAX_TEXT`, `CHECKIN_TYPEHASH`.

Events: `EventCreated`, `Rsvped`, `CheckedIn`, `ShareClaimed`, `Refunded`, `Cancelled`. Custom errors (`Full`, `DoorsClosed`, `BadDoorSignature`, `NotOver`, …) are turned into plain sentences in the app by [`web/src/lib/errors.ts`](web/src/lib/errors.ts).

### The money, worked through

Deposit 1 tUSD8. 40 people RSVP, 30 come.

| | Amount |
|---|---|
| Locked at RSVP | 40 × 1 = 40 tUSD8 |
| Returned at the door | 30 × 1 = 30 tUSD8, each the moment they're scanned |
| No-show pool | 10 × 1 = 10 tUSD8 |
| Each of the 30 claims | 10 / 30 = 0.333333 tUSD8 (the last claimer gets the 0.00001 dust) |
| Left in the contract after all claims | 0 |
| Paid to the host | 0, always |

## Relayer API

[`web/src/app/api/relay/route.ts`](web/src/app/api/relay/route.ts). Guests and door scanners only sign; this route sends the transaction from a test wallet that pays the gas.

`GET /api/relay` → `{ "enabled": true, "relayer": "0x…" }`

`POST /api/relay` with JSON, returning `{ "hash": "0x…" }` or `{ "error": "…" }`:

| `action` | Extra fields | Calls |
|---|---|---|
| `rsvp` | `validAfter`, `validBefore`, `signature` (signature window at most 1 hour) | `rsvpWithAuthorization` |
| `checkin` | `doorSig` (65-byte hex) | `checkIn` |
| `claim` | | `claimShare` |
| `refund` | | `refund` |

Every request also carries `eventId` and `guest`. Before sending, the route:

1. accepts only those four calls, and only to the configured Showup address;
2. simulates the call and returns the contract's revert reason instead of wasting gas;
3. rate-limits: 30 requests a minute per IP, 6 a minute per guest, and a daily cap (`RELAYER_DAILY_TX_LIMIT`, default 500);
4. refuses a second identical request while the first is still in flight.

Transactions are legacy (Aevum has no EIP-1559).

## Security model

**The relayer can't misuse a signature.**

- The RSVP authorization's nonce is `keccak256(contract, eventId, guest)`, and `receiveWithAuthorization` means only the Showup contract can pull the funds. A signature can't be replayed for another event or front-run into a plain transfer.
- The check-in signature is EIP-712 `CheckIn(eventId, guest)` from the event's door key. A signature for one guest can't check in another.
- Claims and refunds need no signature at all, because the money can only go to the guest.

**Door keys.** The door key is a throwaway key made in the host's browser (kept in that browser's `localStorage`) and registered when the event is created. It can sign check-ins for that one event and nothing else, and it never holds money. A host can share it with a volunteer as a link; the key travels in the URL `#k=` fragment, which browsers never send to a server. The worst a leaked door key can do is check in a guest who RSVPed, which only returns that guest's own deposit.

**Pass QR.** A pass is `showup:<chainId>:<eventId>:<guest>`. The scanner checks the chain before signing: wrong event, not RSVPed and already-in are all shown on screen, and nothing is sent.

**Where money can go.** Out of the contract, tUSD8 moves only to (a) the guest who paid it (check-in, refund) or (b) guests who came (no-show pool). There's no withdraw, fee, owner or admin function.

## Project layout

```
contracts/src/Showup.sol           the contract
contracts/test/Showup.t.sol        19 unit tests + a fuzz test of the contract's balance
contracts/test/fork/               the whole flow against the REAL tUSD8 on a fork of Aevum
contracts/script/Deploy.s.sol      deploys Showup (MockUSD8 too on a local chain)
packages/aevum/                    chain config, tUSD8 + EIP-3009 helpers, generated Showup ABI
web/src/app/page.tsx               home: hero, how it works, event board
web/src/app/host/page.tsx          host form with live ticket preview, door key creation
web/src/app/e/[id]/page.tsx        event page: guest panel (RSVP → pass → refunded → claim), host panel, guest list
web/src/app/e/[id]/door/page.tsx   door scanner: camera QR (jsQR) + manual admit list
web/src/app/how/page.tsx           FAQ
web/src/app/api/relay/route.ts     the relayer
web/src/lib/showup.ts              chain reads, guest list from logs, door keys, ticket format, formatting
web/scripts/e2e.mjs                end-to-end run (create → RSVP ×2 → check-in → claim) through any deployment
tools/                             Shanghai opcode check, ABI generator
```

## Run it yourself

You need Node 22+, pnpm and Foundry.

```bash
git clone --recursive https://github.com/Rampop01/showup.git && cd showup
make install
make check                                  # build, Shanghai check, unit tests, fork tests on real tUSD8, typecheck

cp web/.env.example web/.env.local          # already points at the Aevum deployment
# add RELAYER_PRIVATE_KEY=<a fresh test wallet with a little tQDAY> for gasless mode
pnpm dev                                    # http://localhost:3000
```

Run `make help` for every target. Besides the live testnet, you can run against:

- **A fork of Aevum** (real tUSD8, free): `make fork`, then `make deploy-fork`, and `make deal TO=<addr>` for test tUSD8 and gas. Set `NEXT_PUBLIC_NETWORKS=fork`.
- **An empty local chain** (MockUSD8): `make anvil`, then `make deploy-local`, and `make mint TO=<addr> SHOWUP=<addr>`. Set `NEXT_PUBLIC_NETWORKS=local`.

## Configuration

`web/.env.local` (copy [`web/.env.example`](web/.env.example)):

| Variable | Required | Meaning |
|---|---|---|
| `NEXT_PUBLIC_NETWORKS` | yes | `aevum`, `fork` and/or `local`, comma-separated; the first is the default |
| `NEXT_PUBLIC_SHOWUP_AEVUM` | no | Showup address on Aevum. Defaults to the deployment above |
| `NEXT_PUBLIC_DEPLOY_BLOCK_AEVUM` | no | Where the guest-list log scan starts. Defaults to `5366729` |
| `NEXT_PUBLIC_SHOWUP_FORK` / `_LOCAL`, `NEXT_PUBLIC_DEPLOY_BLOCK_FORK` | for those networks | Addresses from `make deploy-fork` / `make deploy-local` |
| `NEXT_PUBLIC_WC_PROJECT_ID` | no | WalletConnect project ID, for mobile wallets |
| `NEXT_PUBLIC_REPO_URL` | no | Where the "Source" link points |
| `RELAYER_PRIVATE_KEY` | for gasless mode | Server-only. A **test** wallet with a little tQDAY. Without it, guests send their own transactions |
| `RELAYER_DAILY_TX_LIMIT` | no | Relayer cap per day per server process (default 500) |
| `TRUSTED_IP_HEADER` | no | Header carrying the real client IP for rate limits (Vercel: `x-vercel-forwarded-for`) |

## Deploy

**Contract.** `cast wallet import aevum-deployer --interactive`, fund it from the faucet, then `make deploy-aevum ACCOUNT=aevum-deployer`. Put the printed address and block in the env vars above, then run `pnpm abi` if you changed the contract.

**App.** The live app runs on Vercel: import the repo, set the root directory to `web`, add `NEXT_PUBLIC_NETWORKS=aevum`, `RELAYER_PRIVATE_KEY` and `TRUSTED_IP_HEADER=x-vercel-forwarded-for`, and deploy. Check `GET /api/relay` reports `"enabled": true`.

**Check a deployment end to end** using one funded test wallet:

```bash
cd web
# HOST_KEY: a test wallet with tQDAY + tUSD8. It creates the event and funds two throwaway guests
# (saved to GUEST_FILE) with tUSD8 only: the guests never hold gas.
HOST_KEY=0x… GUEST_FILE=guests.json APP=https://your-app.example node scripts/e2e.mjs setup   # create event, 2 gasless RSVPs, 1 check-in
EVENT_ID=<id> HOST_KEY=0x… GUEST_FILE=guests.json APP=https://your-app.example node scripts/e2e.mjs claim   # after the end
```

## Tests

`make check` runs all of it.

- **Unit tests** (`make test`): event creation and input checks; RSVP (with approval, gasless, closes at start, capacity, host can't RSVP, no double RSVP); a gasless signature can't be reused for another event; check-in (returns the deposit at once, doors open 1 h early, needs the door key, signature bound to the guest, only once, must have RSVPed); no-show pool split and the dust going to the last claimer; no-shows can't refund; cancel and empty-event refunds; cancel not allowed after the end.
- **Fuzz test**: random RSVP/arrival counts; the contract's balance always equals what it still owes, and is zero once everyone is paid.
- **Fork test** (`make test-fork`): the whole flow against the real tUSD8 contract on a fork of Aevum, with real EIP-3009 signatures.
- **Shanghai check**: the compiled bytecode uses no opcodes Aevum doesn't support.
- **End to end**: `web/scripts/e2e.mjs` against the live app; results in the proof table above.

## Known limits

- **Sybil hosts.** A host can't RSVP with their host or door address, but could RSVP with other wallets and check them in to take a share of the no-show pool. That pool only exists if real guests flake, and every check-in is public. A production version would add a one-person-one-RSVP identity check.
- **Pass sharing.** The pass QR is a wallet address, so a guest could hand their pass to someone else. The deposit still goes back to the guest's wallet, so that's a guest swapping their spot, not theft.
- **Relayer limits live in memory.** On a serverless host each instance has its own copy. Keep only a little tQDAY in the relayer wallet.
- **Explorer verification** isn't available on Aevum yet. The deployed bytecode comes from `contracts/src/Showup.sol` at the commit linked in the submission.

## Credit and license

MIT. Built on the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, PQA Labs), whose chain config, chunked log reader, EIP-3009 helpers, relayer rails and network switcher Showup keeps. Third-party packages and their licenses are listed in [NOTICE.md](NOTICE.md).
