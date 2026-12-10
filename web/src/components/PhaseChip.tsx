import type { Phase } from "@/lib/showup";

const LABEL: Record<Phase, string> = { upcoming: "RSVPs open", doors: "Doors open", live: "Happening now", over: "Ended", cancelled: "Cancelled" };

export function PhaseChip({ phase }: { phase: Phase }) {
  return (
    <span className={`chip ${phase}`}>
      {(phase === "live" || phase === "doors") && <span className="dot" />}
      {LABEL[phase]}
    </span>
  );
}
