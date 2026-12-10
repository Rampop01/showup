"use client";

import Link from "next/link";
import { countdown, eventCode, money, phaseOf, when, type ShowupEvent } from "@/lib/showup";
import { PinIcon } from "./Icons";
import { PhaseChip } from "./PhaseChip";

export function EventTicket({ e, highlight = false }: { e: ShowupEvent; highlight?: boolean }) {
  const w = when(e.startsAt);
  const phase = phaseOf(e);
  const noShows = e.going - e.arrived;
  return (
    <Link href={`/e/${e.id}`} className={`ticket${highlight ? " yellow" : ""}`}>
      <div className="ticket-main">
        <div className="row">
          <PhaseChip phase={phase} />
          <span className="mono muted" style={{ fontSize: 12 }}>{eventCode(e.id)}</span>
        </div>
        <h3>{e.title}</h3>
        {e.venue && <span className="venue"><PinIcon width={15} height={15} />{e.venue}</span>}
        <div className="row" style={{ gap: 14, fontSize: 13.5 }}>
          <span><strong>{money(e.deposit)}</strong> tUSD8 deposit</span>
          <span className="muted">·</span>
          <span>{e.going}/{e.capacity} going</span>
          {phase === "over" && noShows > 0 && <><span className="muted">·</span><span>{noShows} no-show{noShows === 1 ? "" : "s"}</span></>}
          {phase === "upcoming" && <><span className="muted">·</span><span className="muted">in {countdown(e.startsAt - Date.now() / 1000)}</span></>}
        </div>
      </div>
      <div className="ticket-stub" aria-label={w.full}>
        <span className="m">{w.month}</span>
        <span className="d">{w.date}</span>
        <span className="t">{w.time}</span>
      </div>
    </Link>
  );
}
