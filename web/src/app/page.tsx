"use client";

import Link from "next/link";
import { EventTicket } from "@/components/EventTicket";
import { ArrowIcon } from "@/components/Icons";
import { useNetwork } from "@/lib/network";
import { money, phaseOf, useEvents } from "@/lib/showup";

export default function Home() {
  const { net } = useNetwork();
  const { events, isLoading } = useEvents();
  const open = events.filter((e) => ["upcoming", "doors", "live"].includes(phaseOf(e)));
  const past = events.filter((e) => !["upcoming", "doors", "live"].includes(phaseOf(e)));

  const totals = events.reduce(
    (t, e) => ({
      rsvps: t.rsvps + e.going,
      arrived: t.arrived + e.arrived,
      redistributed: t.redistributed + (phaseOf(e) === "over" ? BigInt(e.going - e.arrived) * e.deposit : 0n),
    }),
    { rsvps: 0, arrived: 0, redistributed: 0n },
  );

  return (
    <main className="shell">
      <section className="hero">
        <div>
          <span className="eyebrow">Free events · tUSD8 deposits · QDay Aevum</span>
          <h1>
            RSVPs that <span className="hl">mean it.</span>
          </h1>
          <p className="lede">
            200 people RSVP to your free meetup. 60 turn up. Showup fixes the maths: guests lock a small deposit to RSVP, get it back the
            moment they&apos;re scanned at the door, and split the no-shows&apos; deposits after the event. Nobody holds the money but the
            contract.
          </p>
          <div className="ctas">
            <Link href="/host" className="btn yellow big">Host an event <ArrowIcon width={18} height={18} /></Link>
            <Link href="/how" className="btn ghost big">How it works</Link>
          </div>
        </div>
        <HeroTicket rsvps={totals.rsvps} arrived={totals.arrived} redistributed={totals.redistributed} />
      </section>

      <section className="how" aria-label="How it works">
        <div className="how-step">
          <span className="n">1</span>
          <h3>RSVP with a deposit</h3>
          <p>Sign once in your wallet to lock, say, 1 tUSD8. No gas needed: the relayer sends it.</p>
        </div>
        <div className="how-step">
          <span className="n">2</span>
          <h3>Get scanned, get it back</h3>
          <p>Show your pass at the door. The host&apos;s phone scans it and your deposit returns on the spot.</p>
        </div>
        <div className="how-step">
          <span className="n">3</span>
          <h3>Split the no-shows</h3>
          <p>When the event ends, everyone who came shares the deposits of everyone who didn&apos;t.</p>
        </div>
      </section>

      <section className="stack">
        <div className="section-head">
          <h2>On the board</h2>
          <span className="muted">{net.chain.name}</span>
        </div>
        {!net.showup ? (
          <div className="empty"><h3>No contract configured</h3><p>Set NEXT_PUBLIC_SHOWUP_AEVUM in web/.env.local.</p></div>
        ) : isLoading ? (
          <div className="ticket-grid">{[0, 1].map((i) => <div key={i} className="skeleton" style={{ height: 168 }} />)}</div>
        ) : open.length === 0 ? (
          <div className="empty">
            <h3>Nothing on the board yet</h3>
            <p>Host the first one. It takes a minute.</p>
            <Link href="/host" className="btn yellow">Host an event</Link>
          </div>
        ) : (
          <div className="ticket-grid">{open.map((e, i) => <EventTicket key={e.id.toString()} e={e} highlight={i === 0} />)}</div>
        )}
      </section>

      {past.length > 0 && (
        <section className="stack">
          <div className="section-head"><h2>Past events</h2></div>
          <div className="ticket-grid">{past.map((e) => <EventTicket key={e.id.toString()} e={e} />)}</div>
        </section>
      )}
    </main>
  );
}

function HeroTicket({ rsvps, arrived, redistributed }: { rsvps: number; arrived: number; redistributed: bigint }) {
  return (
    <div style={{ position: "relative", padding: "12px 4px" }}>
      <div className="ticket yellow" style={{ transform: "rotate(-3deg)", ["--stub" as string]: "118px" }}>
        <div className="ticket-main" style={{ padding: 26 }}>
          <span className="chip" style={{ background: "rgba(22,20,15,.1)", color: "var(--ink)", alignSelf: "start" }}>Live on Aevum testnet</span>
          <div className="stack" style={{ gap: 14 }}>
            <Stat k="RSVPs locked" v={rsvps.toLocaleString()} />
            <Stat k="Showed up" v={arrived.toLocaleString()} />
            <Stat k="Paid to people who came" v={`${money(redistributed)} tUSD8`} />
          </div>
        </div>
        <div className="ticket-stub">
          <span className="m">ADMIT</span>
          <span className="d">1</span>
          <span className="t">if you come</span>
        </div>
      </div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <div className="mono" style={{ fontSize: 11.5, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(22,20,15,.6)" }}>{k}</div>
      <div style={{ font: "800 34px/1.05 var(--font-display)", letterSpacing: "-0.03em" }}>{v}</div>
    </div>
  );
}
