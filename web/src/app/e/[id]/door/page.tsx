"use client";

import { showupAbi } from "@aevum-kit/aevum";
import jsQR from "jsqr";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { isAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { useConfig } from "wagmi";
import { readContract } from "wagmi/actions";
import { Avatar } from "@/components/Avatar";
import { CheckIcon, ScanIcon, XIcon } from "@/components/Icons";
import { explain } from "@/lib/errors";
import { useNetwork } from "@/lib/network";
import { eventCode, loadDoorKey, money, parseTicket, phaseOf, relay, saveDoorKey, short, useEvent, useGuests } from "@/lib/showup";

type Result = { kind: "ok" | "no" | "wait"; title: string; detail: string; guest?: Address };

export default function DoorPage() {
  const params = useParams<{ id: string }>();
  const id = /^\d+$/.test(params.id) ? BigInt(params.id) : undefined;
  const config = useConfig();
  const { net } = useNetwork();
  const { event, refetch } = useEvent(id);
  const guests = useGuests(id);

  const [key, setKey] = useState<Hex | undefined>();
  const [result, setResult] = useState<Result | null>(null);
  const [camera, setCamera] = useState<"off" | "starting" | "on" | "denied">("off");
  const [manual, setManual] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busyRef = useRef(false);
  const recent = useRef(new Map<string, number>());
  const admitted = useRef(new Map<string, number>());

  // The door key arrives in the #fragment (volunteer link) or sits in this browser (host's device).
  useEffect(() => {
    if (id === undefined) return;
    const m = /k=(0x[0-9a-fA-F]{64})/.exec(window.location.hash);
    if (m) {
      saveDoorKey(net.chain.id, id.toString(), m[1] as Hex);
      setKey(m[1] as Hex);
      history.replaceState(null, "", window.location.pathname); // don't leave the key in the address bar
    } else {
      setKey(loadDoorKey(net.chain.id, id.toString()));
    }
  }, [id, net.chain.id]);

  const door = key ? privateKeyToAccount(key) : undefined;
  const keyMatches = Boolean(door && event && door.address.toLowerCase() === event.doorKey.toLowerCase());

  const admit = useCallback(
    async (guest: Address) => {
      if (!event || !door || !net.showup || busyRef.current) return;
      const k = guest.toLowerCase();
      const last = recent.current.get(k);
      if (last && Date.now() - last < 5000) return; // the same QR stays in frame for a while
      // A guest we just let in may still be standing in front of the camera: keep the welcome on screen.
      const admittedAt = admitted.current.get(k);
      if (admittedAt && Date.now() - admittedAt < 120_000) return;
      recent.current.set(k, Date.now());
      busyRef.current = true;
      setResult({ kind: "wait", title: "Checking…", detail: short(guest), guest });
      try {
        const status = Number(await readContract(config, { address: net.showup, abi: showupAbi, functionName: "statusOf", args: [event.id, guest], chainId: net.chain.id }));
        if (status === 0) {
          setResult({ kind: "no", title: "Not on the list", detail: `${short(guest)} hasn't RSVP'd to this event.`, guest });
          return;
        }
        if (status >= 2) {
          setResult({ kind: "no", title: "Already in", detail: `${short(guest)} was checked in earlier.`, guest });
          return;
        }
        const doorSig = await door.signTypedData({
          domain: { name: "Showup", version: "1", chainId: net.chain.id, verifyingContract: net.showup },
          types: { CheckIn: [{ name: "eventId", type: "uint256" }, { name: "guest", type: "address" }] },
          primaryType: "CheckIn",
          message: { eventId: event.id, guest },
        });
        await relay(net.chain.id, { action: "checkin", eventId: event.id, guest, doorSig });
        admitted.current.set(k, Date.now());
        setResult({ kind: "ok", title: "Welcome in!", detail: `${money(event.deposit)} tUSD8 is on its way back to ${short(guest)}.`, guest });
        if (navigator.vibrate) navigator.vibrate(120);
        void refetch();
        void guests.refetch();
      } catch (e) {
        recent.current.delete(k);
        setResult({ kind: "no", title: "Couldn't check in", detail: explain(e), guest });
      } finally {
        busyRef.current = false;
      }
    },
    [config, door, event, guests, net.chain.id, net.showup, refetch],
  );

  const onScan = useCallback(
    (text: string) => {
      const t = parseTicket(text);
      if (!t) return setResult({ kind: "no", title: "Not a Showup pass", detail: "Ask the guest to open their pass on the event page." });
      if (t.chainId !== net.chain.id || t.eventId !== id) {
        const k = `wrong:${text}`;
        const last = recent.current.get(k);
        if (last && Date.now() - last < 5000) return;
        recent.current.set(k, Date.now());
        return setResult({ kind: "no", title: "Wrong event", detail: `This pass is for ${eventCode(t.eventId)}.` });
      }
      void admit(t.guest);
    },
    [admit, id, net.chain.id],
  );

  async function startCamera() {
    setCamera("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      const v = videoRef.current!;
      v.srcObject = stream;
      await v.play();
      setCamera("on");
    } catch {
      setCamera("denied");
    }
  }

  // Scan loop: grab a frame, look for a QR code, ~8 times a second.
  useEffect(() => {
    if (camera !== "on") return;
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const v = videoRef.current;
      if (!v || v.readyState < 2 || t - last < 120) return;
      last = t;
      const c = (canvasRef.current ??= document.createElement("canvas"));
      const size = Math.min(v.videoWidth, v.videoHeight);
      c.width = c.height = Math.min(size, 640);
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(v, (v.videoWidth - size) / 2, (v.videoHeight - size) / 2, size, size, 0, 0, c.width, c.height);
      const code = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: "dontInvert" });
      if (code?.data) onScan(code.data);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [camera, onScan]);

  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  if (id === undefined) return <main className="shell"><div className="empty"><h3>No such event</h3></div></main>;
  const phase = event ? phaseOf(event) : undefined;
  const waiting = (guests.data ?? []).filter((g) => !g.arrivedTx);

  return (
    <div className="door">
      <div className="shell">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <span className="mono" style={{ color: "#8f877a", fontSize: 12 }}>DOOR · {eventCode(id)}</span>
            <h1>{event?.title ?? "…"}</h1>
          </div>
          <Link href={`/e/${id}`} className="btn ghost small">Event page</Link>
        </div>

        {!key && (
          <div className="door-result no">
            <div className="ic"><XIcon /></div>
            <div><h3>No door key on this device</h3><p>Open the scanner on the device that created the event, or use the door link the host shared.</p></div>
          </div>
        )}
        {key && event && !keyMatches && (
          <div className="door-result no">
            <div className="ic"><XIcon /></div>
            <div><h3>This key isn&apos;t this event&apos;s door</h3><p>Ask the host for the right door link.</p></div>
          </div>
        )}
        {event && phase === "upcoming" && (
          <div className="door-result wait"><div><h3>Doors aren&apos;t open yet</h3><p>Check-in opens one hour before the start.</p></div></div>
        )}
        {event && (phase === "over" || phase === "cancelled") && (
          <div className="door-result wait"><div><h3>{phase === "over" ? "This event has ended" : "This event was cancelled"}</h3><p>The door is closed.</p></div></div>
        )}

        <div className="counter">
          <div><div className="k">Checked in</div><div className="v num">{event?.arrived ?? "–"}</div></div>
          <div><div className="k">To come</div><div className="v num">{event ? event.going - event.arrived : "–"}</div></div>
          <div><div className="k">Deposit</div><div className="v num">{event ? money(event.deposit) : "–"}</div></div>
        </div>

        <div className="viewfinder">
          <video ref={videoRef} playsInline muted />
          {camera === "on" ? (
            <>
              <div className="frame" />
              <div className="scanline" />
            </>
          ) : (
            <div className="placeholder">
              <div style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "center" }}>
                <ScanIcon width={44} height={44} />
                {camera === "denied" ? (
                  <p>Camera blocked. Allow camera access in your browser settings, or check guests in from the list below.</p>
                ) : (
                  <button className="btn yellow big" disabled={!keyMatches || camera === "starting"} onClick={() => void startCamera()}>
                    {camera === "starting" ? "Starting camera…" : "Start scanning"}
                  </button>
                )}
              </div>
            </div>
          )}
          {result && (
            <div className={`door-result overlay ${result.kind}`} key={`${result.kind}${result.title}${result.guest}`} role="status" aria-live="polite">
              <div className="ic">{result.kind === "ok" ? <CheckIcon /> : result.kind === "no" ? <XIcon /> : <span className="spinner" />}</div>
              <div><h3>{result.title}</h3><p>{result.detail}</p></div>
            </div>
          )}
        </div>

        {keyMatches && (
          <details style={{ background: "#221f19", borderRadius: 16, padding: "14px 16px" }}>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>Guest can&apos;t show their pass? ({waiting.length} still to come)</summary>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
              <form
                style={{ display: "flex", gap: 8 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (isAddress(manual.trim())) void admit(manual.trim() as Address);
                  setManual("");
                }}
              >
                <input className="input" placeholder="Paste wallet address 0x…" value={manual} onChange={(e) => setManual(e.target.value)} />
                <button className="btn yellow" type="submit">Admit</button>
              </form>
              {waiting.map((g) => (
                <div key={g.address} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Avatar address={g.address} size={28} />
                  <span className="mono" style={{ fontSize: 13.5 }}>{short(g.address)}</span>
                  <button className="btn ghost small" style={{ marginLeft: "auto" }} onClick={() => void admit(g.address)}>Admit</button>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
