import { addressUrl } from "@aevum-kit/aevum";
import type { Metadata } from "next";
import Link from "next/link";
import { networks, repoUrl } from "@/lib/env";

export const metadata: Metadata = { title: "How it works" };

const faqs: { q: string; a: string }[] = [
  {
    q: "Who holds the deposits?",
    a: "Only the Showup contract on Aevum. The host never receives a deposit, so a host has no reason to want no-shows. There is no owner, no admin key, no fee and no upgrade path.",
  },
  {
    q: "Do guests need gas?",
    a: "No. A guest signs one EIP-3009 authorization for exactly the deposit, bound to that event and their address, and Showup's relayer sends it. Check-ins, claims and refunds are sent by the relayer too. Only the host pays gas, once, to create the event.",
  },
  {
    q: "How does the door know it's really you?",
    a: "Your pass is a QR code of your wallet address and the event. The host's scanner holds a door key that the contract registered when the event was created. It reads the chain, checks you RSVP'd and haven't been checked in, signs CheckIn(event, you), and the contract returns your deposit on the spot. A signature for one guest can't check in another.",
  },
  {
    q: "What happens to no-shows' deposits?",
    a: "When the event ends, the deposits of everyone who RSVP'd and never checked in are split equally between everyone who did. Anyone can trigger the payout, and it only ever goes to the guest. The last guest to claim also gets the rounding dust, so the contract ends at zero.",
  },
  {
    q: "What if the host cancels, or nobody comes?",
    a: "If the host cancels, every guest who hasn't been checked in takes their full deposit back. If the event ends with nobody checked in at all (say the venue fell through), everyone gets their deposit back too.",
  },
  {
    q: "Can a host cheat?",
    a: "A host can't take deposits, and can't RSVP to their own event with their host or door address. A host could RSVP with other wallets and check them in to farm the no-show pool. That pool only exists if real guests flake, and it's visible on-chain. A production version would add a per-person identity check.",
  },
];

export default function HowPage() {
  const showup = networks[0].showup;
  return (
    <main className="shell" style={{ maxWidth: 820 }}>
      <div>
        <span className="eyebrow">How it works</span>
        <h1 style={{ fontSize: "clamp(36px, 6vw, 58px)", fontWeight: 800, lineHeight: 1, marginTop: 14 }}>A promise with a little money behind it.</h1>
        <p className="muted" style={{ fontSize: 17.5, marginTop: 14 }}>
          Free events in Lagos, Nairobi or anywhere else have the same problem: RSVPs are free, so they mean nothing. Hosts order food, chairs
          and space for 200 and get 60. Showup puts a small, refundable deposit behind every RSVP. People who come lose nothing and gain
          something. People who don&apos;t pay the ones who did.
        </p>
      </div>

      <section className="card stack">
        <h2>The flow</h2>
        <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 10, color: "var(--ink-2)" }}>
          <li><strong>Host creates an event</strong>: title, venue, time, deposit, capacity. A door key is made in their browser.</li>
          <li><strong>Guests RSVP</strong> by signing a tUSD8 authorization. The deposit is locked in the contract.</li>
          <li><strong>At the door</strong>, the host&apos;s phone scans the guest&apos;s pass. The deposit goes straight back.</li>
          <li><strong>After the event</strong>, guests who came claim an equal share of the no-shows&apos; deposits.</li>
        </ol>
      </section>

      <section className="stack">
        {faqs.map((f) => (
          <details key={f.q} className="card" style={{ padding: "18px 22px" }}>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 17, fontFamily: "var(--font-display)" }}>{f.q}</summary>
            <p style={{ marginTop: 10, color: "var(--ink-2)" }}>{f.a}</p>
          </details>
        ))}
      </section>

      <section className="note">
        Runs on QDay Aevum testnet (chain 44005) with tUSD8.{" "}
        {showup && <>Contract: <a className="mono" href={addressUrl(showup)} target="_blank" rel="noreferrer">{showup}</a>. </>}
        Source: <a href={repoUrl} target="_blank" rel="noreferrer">{repoUrl.replace("https://", "")}</a>.
      </section>

      <Link href="/host" className="btn yellow big" style={{ alignSelf: "start" }}>Host an event</Link>
    </main>
  );
}
