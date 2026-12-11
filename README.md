# Showup

**Refundable RSVP deposits for free events, in tUSD8 on QDay Aevum testnet.**

Guests lock a small deposit to RSVP. The moment they're scanned at the door, it comes back. After the event, the deposits of everyone who didn't come are split between everyone who did. The money sits in a contract the whole time, never with the host.

- **Contract (Aevum testnet, chain 44005):** [`0x9FC1adCE9Ef4b4d89f00341eCdB2543Fa1364E17`](https://explorer-test.qday.info/address/0x9FC1adCE9Ef4b4d89f00341eCdB2543Fa1364E17)
- **Live app:** https://showup-two-ivory.vercel.app
- **Demo video:** https://youtu.be/pB3AG8YKEaU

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

## How it's built

```
contracts/src/Showup.sol        the contract: events, deposits, door-key check-ins, no-show pool, refunds
contracts/test/Showup.t.sol     20 unit tests + a fuzz test that the contract always ends at zero
contracts/test/fork/            the whole flow against the REAL tUSD8 on a fork of Aevum
web/src/app/                    Next.js app: home, host, event page, door scanner, how it works
web/src/app/api/relay/route.ts  the relayer: only Showup, only four functions, simulated first, rate-limited
web/src/lib/showup.ts           reads, guest list from logs, door keys, ticket QR format
web/scripts/e2e.mjs             the end-to-end run above, through the relayer
packages/aevum/                 chain config, tUSD8 helpers, generated Showup ABI
```

**Gasless by design.** Guests sign; the relayer sends. The relayer can't misuse a signature:

- The RSVP authorization's nonce is `keccak256(contract, eventId, guest)`, and `receiveWithAuthorization` means only the Showup contract can pull the funds. A signature can't be replayed for another event or front-run into a plain transfer.
- The check-in signature is EIP-712 `CheckIn(eventId, guest)` from the event's door key. A signature for one guest can't check in another.
- Claims and refunds need no signature at all, because the money can only go to the guest.

**Door keys.** The door key is a throwaway key made in the host's browser and registered when the event is created. It can sign check-ins for that one event and nothing else, and it never holds money. A host can share it with a volunteer as a link; the key travels in the URL `#fragment`, which browsers never send to a server.

**Aevum specifics.** Compiled for Shanghai (checked by `tools/check-shanghai.mjs`), legacy transactions, and logs read in ≤1,000-block chunks for the guest list.

## Run it yourself

You need Node 22+, pnpm and Foundry.

```bash
git clone --recursive https://github.com/Rampop01/showup.git && cd showup
make install
make check                                  # build, Shanghai check, unit tests, fork tests on real tUSD8

cp web/.env.example web/.env.local          # already points at the Aevum deployment
# add RELAYER_PRIVATE_KEY=<a fresh test wallet with a little tQDAY> for gasless mode
pnpm dev                                    # http://localhost:3000
```

To deploy your own copy: `cast wallet import aevum-deployer --interactive`, fund it from the faucet, then `make deploy-aevum ACCOUNT=aevum-deployer`.

## Known limits

- **Sybil hosts.** A host can't RSVP with their host or door address, but could RSVP with other wallets and check them in to take a share of the no-show pool. That pool only exists if real guests flake, and every check-in is public. A production version would add a one-person-one-RSVP identity check.
- **Pass sharing.** The pass QR is a wallet address, so a guest could hand their pass to someone else. The deposit still goes back to the guest's wallet, so that's a guest swapping their spot, not theft.
- **Relayer limits live in memory.** On a serverless host each instance has its own copy. Keep only a little tQDAY in the relayer wallet.
- **Explorer verification** isn't available on Aevum yet. The deployed bytecode comes from `contracts/src/Showup.sol` at the commit linked in the submission.

## Credit and license

MIT. Built on the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, PQA Labs), whose chain config, chunked log reader, EIP-3009 helpers, relayer rails and network switcher Showup keeps. Third-party packages and their licenses are listed in [NOTICE.md](NOTICE.md).
