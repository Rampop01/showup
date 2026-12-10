"use client";

import { showupAbi } from "@aevum-kit/aevum";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { parseEventLogs, parseUnits } from "viem";
import { useAccount, useBalance, useConfig } from "wagmi";
import { simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { ArrowIcon, ClockIcon, PinIcon } from "@/components/Icons";
import { explain } from "@/lib/errors";
import { useNetwork } from "@/lib/network";
import { DECIMALS, eventCode, newDoorKey, saveDoorKey, when } from "@/lib/showup";

const DURATIONS = [1, 2, 3, 4, 6];
const DEPOSITS = ["0.5", "1", "2", "5"];

/** A datetime-local value for `minutes` from now, rounded up to the next 5 minutes. */
function soon(minutes: number) {
  const d = new Date(Date.now() + minutes * 60_000);
  d.setSeconds(0, 0);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function HostPage() {
  const router = useRouter();
  const config = useConfig();
  const { net } = useNetwork();
  const { address, isConnected, chainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const gas = useBalance({ address, chainId: net.chain.id, query: { enabled: Boolean(address) } });

  const [title, setTitle] = useState("");
  const [venue, setVenue] = useState("");
  const [start, setStart] = useState("");
  const [hours, setHours] = useState(3);
  const [deposit, setDeposit] = useState("1");
  const [capacity, setCapacity] = useState("50");
  const [busy, setBusy] = useState<null | "sign" | "confirm">(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setStart(soon(24 * 60)), []);

  const startTs = start ? Math.floor(new Date(start).getTime() / 1000) : 0;
  const endTs = startTs + hours * 3600;
  const cap = Number(capacity);
  const valid = title.trim().length > 0 && startTs > Date.now() / 1000 && Number(deposit) > 0 && Number.isInteger(cap) && cap > 0;
  const onChain = isConnected && chainId === net.chain.id;
  const noGas = gas.data !== undefined && gas.data.value === 0n;

  async function create() {
    if (!address || !net.showup) return;
    setError(null);
    try {
      setBusy("sign");
      const door = newDoorKey();
      const args = [
        title.trim(),
        venue.trim(),
        BigInt(startTs),
        BigInt(endTs),
        parseUnits(deposit, DECIMALS),
        cap,
        door.address,
      ] as const;
      const { request } = await simulateContract(config, { account: address, address: net.showup, abi: showupAbi, functionName: "createEvent", args, chainId: net.chain.id });
      const hash = await writeContract(config, request);
      saveDoorKey(net.chain.id, hash, door.key); // in case the page closes before the receipt
      setBusy("confirm");
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
      const [log] = parseEventLogs({ abi: showupAbi, eventName: "EventCreated", logs: receipt.logs });
      if (!log) throw new Error("The event was created but its number wasn't found. Check the explorer.");
      const id = log.args.eventId;
      saveDoorKey(net.chain.id, id.toString(), door.key);
      router.push(`/e/${id}?created=1`);
    } catch (e) {
      setError(explain(e));
      setBusy(null);
    }
  }

  const preview = startTs ? when(startTs) : null;

  return (
    <main className="shell">
      <div>
        <span className="eyebrow">Host an event</span>
        <h1 style={{ fontSize: "clamp(36px, 6vw, 60px)", fontWeight: 800, lineHeight: 1, marginTop: 14 }}>Make your RSVPs count.</h1>
        <p className="muted" style={{ fontSize: 17, marginTop: 12, maxWidth: 560 }}>
          You never touch the deposits. Guests get theirs back at your door, and the no-shows&apos; go to the people who came.
        </p>
      </div>

      <div className="split">
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!isConnected) openConnectModal?.();
            else void create();
          }}
        >
          <label className="field">
            Event name
            <input className="input big" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Lagos Builders Meetup" maxLength={120} required />
          </label>
          <label className="field">
            Where
            <input className="input" value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Co-Creation Hub, Yaba" maxLength={120} />
          </label>
          <div className="row2">
            <label className="field">
              Starts
              <input className="input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required />
            </label>
            <label className="field">
              Capacity
              <input className="input" type="number" min={1} max={100000} value={capacity} onChange={(e) => setCapacity(e.target.value)} required />
            </label>
          </div>
          <div className="seg" style={{ marginTop: -4 }}>
            <button type="button" aria-pressed={false} onClick={() => setStart(soon(20))}>Starts in 20 min (demo)</button>
            <button type="button" aria-pressed={false} onClick={() => setStart(soon(24 * 60))}>Tomorrow</button>
          </div>
          <div className="field" role="group" aria-label="Duration">
            <span style={{ fontWeight: 600, fontSize: 14 }}>How long</span>
            <div className="seg">
              {DURATIONS.map((h) => (
                <button key={h} type="button" aria-pressed={hours === h} onClick={() => setHours(h)}>{h}h</button>
              ))}
            </div>
            <span className="hint muted" style={{ fontSize: 13 }}>Check-in opens 1 hour before the start and closes at the end.</span>
          </div>
          <div className="field" role="group" aria-label="Deposit">
            <span style={{ fontWeight: 600, fontSize: 14 }}>Deposit per guest (tUSD8)</span>
            <div className="seg">
              {DEPOSITS.map((d) => (
                <button key={d} type="button" aria-pressed={deposit === d} onClick={() => setDeposit(d)}>{d}</button>
              ))}
            </div>
            <span className="hint muted" style={{ fontSize: 13 }}>Big enough that people think twice, small enough that nobody minds.</span>
          </div>

          {error && <div className="note bad" role="alert">{error}</div>}
          {onChain && noGas && (
            <div className="note yellow">
              Creating an event is one transaction, so your wallet needs a little tQDAY for gas. Get it free from the QDay Discord faucet
              (<span className="mono">/faucet</span>). Guests never need gas.
            </div>
          )}

          <button className="btn yellow big block" type="submit" disabled={Boolean(busy) || (isConnected && !valid) || !net.showup}>
            {busy ? <span className="spinner" /> : null}
            {busy === "sign" ? "Confirm in your wallet…" : busy === "confirm" ? "Putting it on Aevum…" : isConnected ? "Create event" : "Connect wallet to create"}
            {!busy && <ArrowIcon width={18} height={18} />}
          </button>
          <p className="muted" style={{ fontSize: 13 }}>
            Creating the event also makes a <strong>door key</strong> in this browser. It signs check-ins at your door and never holds money.
            Open the door scanner on this device, or share its link with a volunteer.
          </p>
        </form>

        <aside className="stack" style={{ position: "sticky", top: 88 }}>
          <span className="eyebrow">Preview</span>
          <div className="ticket yellow">
            <div className="ticket-main">
              <span className="mono" style={{ fontSize: 12, color: "rgba(22,20,15,.6)" }}>{eventCode(0n).replace("001", "NEW")}</span>
              <h3>{title.trim() || "Your event"}</h3>
              <span className="venue"><PinIcon width={15} height={15} />{venue.trim() || "Venue"}</span>
              <span className="venue"><ClockIcon width={15} height={15} />{preview ? `${preview.full} · ${hours}h` : "–"}</span>
              <div className="row" style={{ fontSize: 14 }}>
                <strong>{deposit || "–"} tUSD8</strong> deposit · {capacity || "–"} spots
              </div>
            </div>
            <div className="ticket-stub">
              <span className="m">{preview?.month ?? "—"}</span>
              <span className="d">{preview?.date ?? "–"}</span>
              <span className="t">{preview?.time ?? ""}</span>
            </div>
          </div>
          <div className="note">
            If 40 people RSVP at {deposit || "1"} tUSD8 and 30 come, each of the 30 gets their deposit back plus{" "}
            <strong>{(Number(deposit || 1) * 10 / 30).toFixed(2)} tUSD8</strong> from the 10 who didn&apos;t.
          </div>
        </aside>
      </div>
    </main>
  );
}
