"use client";

import { addressUrl, authorizationWindow, checkoutTypedData, erc20Abi, showupAbi, txUrl } from "@aevum-kit/aevum";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Address, Hash } from "viem";
import { useAccount, useConfig, useReadContract } from "wagmi";
import { readContract, signTypedData, simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { Avatar } from "@/components/Avatar";
import { Confetti } from "@/components/Confetti";
import { CheckIcon, ClockIcon, CoinIcon, PinIcon, ScanIcon, UsersIcon } from "@/components/Icons";
import { PhaseChip } from "@/components/PhaseChip";
import { Qr } from "@/components/Qr";
import { explain } from "@/lib/errors";
import { useNetwork } from "@/lib/network";
import {
  countdown,
  eventCode,
  loadDoorKey,
  money,
  phaseOf,
  relay,
  short,
  ticketPayload,
  useEvent,
  useGuests,
  when,
  type Guest,
  type ShowupEvent,
  type Status,
} from "@/lib/showup";

export default function EventPage() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const id = /^\d+$/.test(params.id) ? BigInt(params.id) : undefined;
  const { net } = useNetwork();
  const { address } = useAccount();
  const { event, status, missing, isLoading, refetch } = useEvent(id);
  const guests = useGuests(id);
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, []);

  if (id === undefined || missing) {
    return (
      <main className="shell">
        <div className="empty"><h3>No such event</h3><Link href="/" className="btn">See all events</Link></div>
      </main>
    );
  }
  if (isLoading || !event) {
    return (
      <main className="shell">
        <div className="skeleton" style={{ height: 120 }} />
        <div className="skeleton" style={{ height: 90 }} />
        <div className="skeleton" style={{ height: 300 }} />
      </main>
    );
  }

  const phase = phaseOf(event, now);
  const w = when(event.startsAt);
  const end = when(event.endsAt);
  const isHost = address?.toLowerCase() === event.host.toLowerCase();
  const pool = BigInt(event.going - event.arrived) * event.deposit;
  const perGuest = event.arrived > 0 ? pool / BigInt(event.arrived) : 0n;
  const mine = guests.data?.find((g) => g.address.toLowerCase() === address?.toLowerCase());

  return (
    <main className="shell">
      {search.get("created") && isHost && <CreatedNote id={id} />}

      <section className="event-hero">
        <div className="datebox" aria-hidden="true">
          <div className="m">{w.month}</div>
          <div className="d">{w.date}</div>
          <div className="w">{w.day}</div>
        </div>
        <div>
          <div className="row" style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
            <PhaseChip phase={phase} />
            <span className="mono muted" style={{ fontSize: 12.5 }}>{eventCode(event.id)}</span>
            {phase === "upcoming" && <span className="muted" style={{ fontSize: 14 }}>starts in {countdown(event.startsAt - now)}</span>}
            {phase === "doors" && <span className="muted" style={{ fontSize: 14 }}>starts in {countdown(event.startsAt - now)}</span>}
            {phase === "live" && <span className="muted" style={{ fontSize: 14 }}>ends in {countdown(event.endsAt - now)}</span>}
          </div>
          <h1>{event.title}</h1>
          <div className="event-meta">
            {event.venue && <span><PinIcon />{event.venue}</span>}
            <span><ClockIcon />{w.full} – {end.time}</span>
            <span><CoinIcon />{money(event.deposit)} tUSD8 refundable deposit</span>
          </div>
        </div>
      </section>

      <section className="stats" aria-label="Numbers">
        <div className="stat"><div className="k">Going</div><div className="v num">{event.going}<small>/ {event.capacity}</small></div></div>
        <div className="stat"><div className="k">Checked in</div><div className="v num" style={{ color: "var(--green)" }}>{event.arrived}</div></div>
        <div className="stat">
          <div className="k">{phase === "over" ? "No-show pool" : "Still locked"}</div>
          <div className="v num">{money(pool)}<small>tUSD8</small></div>
        </div>
        <div className="stat">
          <div className="k">Bonus per guest</div>
          <div className="v num" style={{ color: perGuest > 0n ? "var(--green)" : undefined }}>
            {event.cancelled ? "–" : `+${money(perGuest)}`}<small>{phase === "over" ? "final" : "so far"}</small>
          </div>
        </div>
      </section>

      <div className="split">
        <div className="stack">
          {isHost ? (
            <HostPanel event={event} phase={phase} />
          ) : (
            <GuestPanel event={event} status={status} phase={phase} perGuest={perGuest} mine={mine} onChange={() => void refetch()} />
          )}
        </div>
        <GuestList event={event} guests={guests.data} loading={guests.isLoading} phase={phase} perGuest={perGuest} me={address} explorer={net.hasExplorer} />
      </div>
    </main>
  );
}

// ------------------------------------------------------------------------------------------ guest

function GuestPanel({
  event,
  status,
  phase,
  perGuest,
  mine,
  onChange,
}: {
  event: ShowupEvent;
  status: Status;
  phase: ReturnType<typeof phaseOf>;
  perGuest: bigint;
  mine?: Guest;
  onChange: () => void;
}) {
  const config = useConfig();
  const { net } = useNetwork();
  const { address, isConnected, chainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastTx, setLastTx] = useState<Hash | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const prev = useRef(status);

  // The door scanned us: the page polls, so this flips while the guest is standing at the door.
  useEffect(() => {
    if (prev.current === "going" && status === "arrived") setCelebrate(true);
    if (prev.current === "arrived" && status === "claimed") setCelebrate(true);
    prev.current = status;
  }, [status]);
  useEffect(() => {
    if (!celebrate) return;
    const t = setTimeout(() => setCelebrate(false), 3500);
    return () => clearTimeout(t);
  }, [celebrate]);

  const token = useReadContract({ address: net.showup, abi: showupAbi, functionName: "token", chainId: net.chain.id, query: { enabled: Boolean(net.showup) } });
  const balance = useReadContract({
    address: token.data,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: net.chain.id,
    query: { enabled: Boolean(token.data && address), refetchInterval: 5000 },
  });
  const relayStatus = useQuery({
    queryKey: ["relay", net.chain.id],
    queryFn: async () => (await fetch(`/api/relay?chainId=${net.chain.id}`)).json() as Promise<{ enabled: boolean }>,
  });
  const gasless = relayStatus.data?.enabled ?? true;

  const onChain = isConnected && chainId === net.chain.id;
  const tooPoor = balance.data !== undefined && balance.data < event.deposit;

  async function run(label: string, fn: () => Promise<Hash | undefined>) {
    setError(null);
    setBusy(label);
    try {
      const hash = await fn();
      if (hash) {
        setLastTx(hash);
        await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
      }
      onChange();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function rsvp() {
    if (!address || !net.showup || !token.data) return;
    if (gasless) {
      const nonce = await readContract(config, { address: net.showup, abi: showupAbi, functionName: "rsvpNonce", args: [event.id, address], chainId: net.chain.id });
      const { validAfter, validBefore } = authorizationWindow(900);
      const signature = await signTypedData(config, {
        account: address,
        ...checkoutTypedData(net.chain.id, token.data, { from: address, to: net.showup, value: event.deposit, validAfter, validBefore, nonce }),
      });
      setBusy("Sending your RSVP…");
      return relay(net.chain.id, { action: "rsvp", eventId: event.id, guest: address, validAfter, validBefore, signature });
    }
    // Without a relayer: approve exactly the deposit, then RSVP. The guest pays gas.
    const allowance = await readContract(config, { address: token.data, abi: erc20Abi, functionName: "allowance", args: [address, net.showup], chainId: net.chain.id });
    if (allowance < event.deposit) {
      const h = await writeContract(config, { address: token.data, abi: erc20Abi, functionName: "approve", args: [net.showup, event.deposit], chainId: net.chain.id, type: "legacy" });
      await waitForTransactionReceipt(config, { hash: h, chainId: net.chain.id });
    }
    const { request } = await simulateContract(config, { account: address, address: net.showup, abi: showupAbi, functionName: "rsvp", args: [event.id], chainId: net.chain.id });
    return writeContract(config, request);
  }

  const sent = lastTx && net.hasExplorer ? <a className="txlink" href={txUrl(lastTx)} target="_blank" rel="noreferrer">View transaction ↗</a> : null;
  const err = error ? <div className="note bad" role="alert">{error}</div> : null;

  // ---- not connected
  if (!isConnected) {
    return (
      <Panel title={phase === "upcoming" || phase === "doors" ? "Save your spot" : "Are you on the list?"}>
        <p className="muted">Connect your wallet to RSVP or see your pass.</p>
        <button className="btn yellow big block" onClick={() => openConnectModal?.()}>Connect wallet</button>
      </Panel>
    );
  }

  // ---- arrived / claimed: the green pass
  if (status === "arrived" || status === "claimed") {
    const claimed = status === "claimed";
    return (
      <>
        {celebrate && <Confetti />}
        <div className="pass arrived">
          <div className="big-tick"><CheckIcon /></div>
          <div style={{ textAlign: "center" }}>
            <h3 style={{ fontSize: 28 }}>{claimed ? "All settled." : "You showed up."}</h3>
            <p style={{ marginTop: 6, opacity: 0.9 }}>
              {claimed
                ? `Your ${money(event.deposit)} tUSD8 came back at the door, plus ${money(mine?.sharePaid)} tUSD8 from the no-shows.`
                : `Your ${money(event.deposit)} tUSD8 deposit is back in your wallet.`}
            </p>
          </div>
          {!claimed && (
            <>
              <div className="perf" />
              {phase === "over" ? (
                <button
                  className="btn yellow big block"
                  disabled={Boolean(busy)}
                  onClick={() => void run("Claiming…", () => relay(net.chain.id, { action: "claim", eventId: event.id, guest: address! }))}
                >
                  {busy ? <><span className="spinner" />{busy}</> : `Claim your +${money(perGuest)} tUSD8`}
                </button>
              ) : (
                <p style={{ textAlign: "center", fontSize: 14, opacity: 0.9 }}>
                  Bonus so far: <strong>+{money(perGuest)} tUSD8</strong>. Claim it when the event ends at {when(event.endsAt).time}.
                </p>
              )}
            </>
          )}
          {err}
          {sent}
        </div>
      </>
    );
  }

  // ---- going: show the pass, or settle after the event
  if (status === "going") {
    const refundable = event.cancelled || (phase === "over" && event.arrived === 0);
    if (refundable) {
      return (
        <Panel title={event.cancelled ? "This event was cancelled" : "Nobody was checked in"}>
          <p className="muted">Your {money(event.deposit)} tUSD8 deposit is yours to take back.</p>
          <button
            className="btn yellow big block"
            disabled={Boolean(busy)}
            onClick={() => void run("Refunding…", () => relay(net.chain.id, { action: "refund", eventId: event.id, guest: address! }))}
          >
            {busy ? <><span className="spinner" />{busy}</> : `Take back ${money(event.deposit)} tUSD8`}
          </button>
          {err}
          {sent}
        </Panel>
      );
    }
    if (phase === "over") {
      return (
        <Panel title="You missed this one">
          <p className="muted">
            Your {money(event.deposit)} tUSD8 deposit went to the {event.arrived} {event.arrived === 1 ? "person" : "people"} who came. That&apos;s
            the deal that makes RSVPs mean something. See you at the next one.
          </p>
        </Panel>
      );
    }
    return (
      <div className="pass">
        <div className="who">
          <span>{eventCode(event.id)} · ADMIT ONE</span>
          <span>{short(address!)}</span>
        </div>
        <h3>{event.title}</h3>
        <Qr value={ticketPayload(net.chain.id, event.id, address!)} label="Your door pass QR code" />
        <div className="perf" />
        <p style={{ textAlign: "center", color: "#d8d0c1", fontSize: 14.5 }}>
          Show this at the door. The moment it&apos;s scanned, your <strong style={{ color: "#fff" }}>{money(event.deposit)} tUSD8</strong> comes
          back. {phase === "upcoming" ? `Doors open ${when(event.startsAt - 3600).time}.` : "Doors are open."}
        </p>
      </div>
    );
  }

  // ---- refunded
  if (status === "refunded") {
    return <Panel title="Deposit refunded"><p className="muted">Your {money(event.deposit)} tUSD8 is back in your wallet.</p></Panel>;
  }

  // ---- not on the list
  if (phase === "cancelled") return <Panel title="Cancelled"><p className="muted">The host called this one off.</p></Panel>;
  if (phase === "live" || phase === "over") {
    return <Panel title="RSVPs are closed"><p className="muted">RSVPs close when the event starts.</p></Panel>;
  }
  const full = event.going >= event.capacity;
  return (
    <Panel title="Save your spot">
      <div className="note">
        Lock <strong>{money(event.deposit)} tUSD8</strong>. You get it back the moment you&apos;re scanned at the door, plus a share of the
        no-shows&apos; deposits after the event. {gasless && "You only sign. No gas needed."}
      </div>
      {onChain && balance.data !== undefined && (
        <p className="muted" style={{ fontSize: 13.5 }}>Your balance: <strong className="num">{money(balance.data)} tUSD8</strong></p>
      )}
      {tooPoor && <div className="note yellow">You need {money(event.deposit)} tUSD8. Get test tUSD8 from the QDay Discord faucet (<span className="mono">/faucet</span>).</div>}
      <button className="btn yellow big block" disabled={Boolean(busy) || full || tooPoor || !onChain} onClick={() => void run("Sign in your wallet…", rsvp)}>
        {busy ? <><span className="spinner" />{busy}</> : full ? "Event is full" : `RSVP · lock ${money(event.deposit)} tUSD8`}
      </button>
      {err}
      {sent}
    </Panel>
  );
}

// ------------------------------------------------------------------------------------------ host

function HostPanel({ event, phase }: { event: ShowupEvent; phase: ReturnType<typeof phaseOf> }) {
  const config = useConfig();
  const { net } = useNetwork();
  const { address } = useAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [doorKey, setDoorKey] = useState<string | undefined>();
  useEffect(() => setDoorKey(loadDoorKey(net.chain.id, event.id.toString())), [net.chain.id, event.id]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const eventLink = `${origin}/e/${event.id}`;
  const doorLink = doorKey ? `${origin}/e/${event.id}/door#k=${doorKey}` : null;

  async function copy(what: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  }

  async function cancel() {
    if (!address || !net.showup || !confirm("Cancel this event? Every guest can take their deposit back.")) return;
    setBusy(true);
    setError(null);
    try {
      const { request } = await simulateContract(config, { account: address, address: net.showup, abi: showupAbi, functionName: "cancel", args: [event.id], chainId: net.chain.id });
      const hash = await writeContract(config, request);
      await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  const doorsOpen = phase === "doors" || phase === "live";
  return (
    <Panel title="You're hosting">
      {phase !== "over" && phase !== "cancelled" && (
        <Link href={`/e/${event.id}/door`} className={`btn big block ${doorsOpen ? "yellow" : ""}`}>
          <ScanIcon width={20} height={20} /> Open the door scanner
        </Link>
      )}
      {!doorsOpen && phase === "upcoming" && <p className="muted" style={{ fontSize: 13.5 }}>Check-in opens at {when(event.startsAt - 3600).time}, one hour before the start.</p>}
      <div className="stack" style={{ gap: 10 }}>
        <button className="btn ghost block" onClick={() => void copy("event", eventLink)}>{copied === "event" ? "Copied ✓" : "Copy invite link"}</button>
        {doorLink ? (
          <button className="btn ghost block" onClick={() => void copy("door", doorLink)}>{copied === "door" ? "Copied ✓" : "Copy door link for a volunteer"}</button>
        ) : (
          <div className="note yellow">This browser doesn&apos;t hold the door key. Open the scanner on the device you created the event with, or use the door link you saved.</div>
        )}
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        The door link carries the door key: anyone holding it can check guests in, but it can never move money anywhere except back to guests.
      </p>
      {phase !== "over" && phase !== "cancelled" && (
        <button className="btn danger small" disabled={busy} onClick={() => void cancel()} style={{ alignSelf: "start" }}>
          {busy ? "Cancelling…" : "Cancel event"}
        </button>
      )}
      {error && <div className="note bad">{error}</div>}
    </Panel>
  );
}

function CreatedNote({ id }: { id: bigint }) {
  return (
    <div className="note good" role="status">
      <strong>Your event is live on Aevum.</strong> Share the invite link. On the day, open the door scanner on this device (it holds the door
      key for {eventCode(id)}).
    </div>
  );
}

// ------------------------------------------------------------------------------------------ list

function GuestList({
  event,
  guests,
  loading,
  phase,
  perGuest,
  me,
  explorer,
}: {
  event: ShowupEvent;
  guests?: Guest[];
  loading: boolean;
  phase: ReturnType<typeof phaseOf>;
  perGuest: bigint;
  me?: Address;
  explorer: boolean;
}) {
  const sorted = [...(guests ?? [])].sort((a, b) => Number(Boolean(b.arrivedTx)) - Number(Boolean(a.arrivedTx)));
  const pctArrived = event.capacity ? (event.arrived / event.capacity) * 100 : 0;
  const pctGoing = event.capacity ? ((event.going - event.arrived) / event.capacity) * 100 : 0;
  return (
    <section className="card stack" aria-label="Guest list">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ display: "flex", gap: 10, alignItems: "center" }}><UsersIcon width={22} height={22} /> Guest list</h2>
        <span className="mono muted" style={{ fontSize: 13 }}>{event.going}/{event.capacity}</span>
      </div>
      <div className="meter" aria-hidden="true">
        <span className="a" style={{ width: `${pctArrived}%` }} />
        <span className="g" style={{ width: `${pctGoing}%` }} />
      </div>
      <div className="meter-legend">
        <span><i style={{ background: "var(--green)" }} />Checked in</span>
        <span><i style={{ background: "var(--yellow-deep)" }} />{phase === "over" ? "No-show" : "Going"}</span>
        <span><i style={{ background: "var(--paper-2)" }} />Open spots</span>
      </div>
      <div className="guest-list">
        {loading && <div className="skeleton" style={{ height: 44 }} />}
        {!loading && sorted.length === 0 && <p className="muted" style={{ padding: "12px 0" }}>No RSVPs yet. Be the first.</p>}
        {sorted.map((g) => {
          const isMe = g.address.toLowerCase() === me?.toLowerCase();
          const label = g.arrivedTx
            ? g.sharePaid !== undefined
              ? `+${money(g.sharePaid)}`
              : phase === "over"
                ? `+${money(perGuest)} to claim`
                : "Checked in"
            : phase === "over" && !event.cancelled && event.arrived > 0
              ? "No-show"
              : "Going";
          const tone = g.arrivedTx ? "good" : label === "No-show" ? "cancelled" : "";
          return (
            <div className="guest" key={g.address}>
              <Avatar address={g.address} />
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                {explorer ? (
                  <a className="addr" href={addressUrl(g.address)} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>{short(g.address)}</a>
                ) : (
                  <span className="addr">{short(g.address)}</span>
                )}
                {isMe && <span className="muted" style={{ fontSize: 12 }}>you</span>}
              </div>
              <span className={`chip ${tone}`}>{g.arrivedTx && <CheckIcon width={12} height={12} />}{label}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card stack">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
