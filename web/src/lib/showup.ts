"use client";

import { getLogsChunked, showupAbi } from "@aevum-kit/aevum";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, getAbiItem, type Address, type Hash, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { useAccount, usePublicClient, useReadContract, useReadContracts } from "wagmi";
import { useNetwork } from "./network";

export const DECIMALS = 6;

export type Status = "none" | "going" | "arrived" | "claimed" | "refunded";
const STATUS: Status[] = ["none", "going", "arrived", "claimed", "refunded"];

export interface ShowupEvent {
  id: bigint;
  host: Address;
  doorKey: Address;
  deposit: bigint;
  startsAt: number; // unix seconds
  endsAt: number;
  capacity: number;
  going: number;
  arrived: number;
  claims: number;
  cancelled: boolean;
  paidOut: bigint;
  title: string;
  venue: string;
}

export type Phase = "upcoming" | "doors" | "live" | "over" | "cancelled";

/** Where an event is in its life, from the chain's rules (doors open 1 hour before the start). */
export function phaseOf(e: ShowupEvent, now = Date.now() / 1000): Phase {
  if (e.cancelled) return "cancelled";
  if (now >= e.endsAt) return "over";
  if (now >= e.startsAt) return "live";
  if (now >= e.startsAt - 3600) return "doors";
  return "upcoming";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toEvent(id: bigint, raw: any): ShowupEvent {
  return {
    id,
    host: raw.host,
    doorKey: raw.doorKey,
    deposit: raw.deposit,
    startsAt: Number(raw.startsAt),
    endsAt: Number(raw.endsAt),
    capacity: Number(raw.capacity),
    going: Number(raw.going),
    arrived: Number(raw.arrived),
    claims: Number(raw.claims),
    cancelled: raw.cancelled,
    paidOut: raw.paidOut,
    title: raw.title,
    venue: raw.venue,
  };
}

/** One event plus the viewer's status in it. Polls, so the page moves when the door scans you. */
export function useEvent(id: bigint | undefined) {
  const { net } = useNetwork();
  const { address } = useAccount();
  const enabled = id !== undefined && Boolean(net.showup);
  const q = useReadContracts({
    contracts:
      enabled && net.showup
        ? [
            { address: net.showup, abi: showupAbi, functionName: "getEvent", args: [id!], chainId: net.chain.id },
            {
              address: net.showup,
              abi: showupAbi,
              functionName: "statusOf",
              args: [id!, address ?? "0x0000000000000000000000000000000000000000"],
              chainId: net.chain.id,
            },
          ]
        : [],
    query: { enabled, refetchInterval: 4000 },
  });
  const raw = q.data?.[0];
  const event = raw?.status === "success" ? toEvent(id!, raw.result) : undefined;
  const statusRaw = q.data?.[1]?.status === "success" ? Number(q.data[1].result) : 0;
  return {
    event,
    status: (address ? STATUS[statusRaw] : "none") as Status,
    missing: raw?.status === "failure",
    isLoading: q.isLoading,
    refetch: q.refetch,
  };
}

/** Every event, newest first. Event counts on a testnet stay small, so one multicall is fine. */
export function useEvents() {
  const { net } = useNetwork();
  const count = useReadContract({
    address: net.showup,
    abi: showupAbi,
    functionName: "eventCount",
    chainId: net.chain.id,
    query: { enabled: Boolean(net.showup), refetchInterval: 10000 },
  });
  const n = Number(count.data ?? 0n);
  const ids = Array.from({ length: n }, (_, i) => BigInt(n - 1 - i));
  const all = useReadContracts({
    contracts: ids.map((id) => ({ address: net.showup!, abi: showupAbi, functionName: "getEvent", args: [id], chainId: net.chain.id }) as const),
    query: { enabled: n > 0, refetchInterval: 10000 },
  });
  const events = (all.data ?? []).flatMap((r, i) => (r.status === "success" ? [toEvent(ids[i], r.result)] : []));
  return { events, isLoading: count.isLoading || (n > 0 && all.isLoading) };
}

export interface Guest {
  address: Address;
  rsvpTx: Hash;
  arrivedTx?: Hash;
  sharePaid?: bigint;
}

const rsvpedEvent = getAbiItem({ abi: showupAbi, name: "Rsvped" });
const checkedInEvent = getAbiItem({ abi: showupAbi, name: "CheckedIn" });
const sharedEvent = getAbiItem({ abi: showupAbi, name: "ShareClaimed" });

/** The guest list, from the contract's events (Aevum serves logs 1,000 blocks at a time). */
export function useGuests(id: bigint | undefined) {
  const { net } = useNetwork();
  const client = usePublicClient({ chainId: net.chain.id });
  return useQuery({
    queryKey: ["guests", net.chain.id, id?.toString()],
    enabled: Boolean(client && net.showup && id !== undefined),
    refetchInterval: 8000,
    queryFn: async () => {
      const fromBlock = net.deployBlock ?? 0n;
      const args = { eventId: id };
      const [rsvps, arrivals, shares] = await Promise.all([
        getLogsChunked(client!, { address: net.showup!, event: rsvpedEvent, args, fromBlock }),
        getLogsChunked(client!, { address: net.showup!, event: checkedInEvent, args, fromBlock }),
        getLogsChunked(client!, { address: net.showup!, event: sharedEvent, args, fromBlock }),
      ]);
      const byGuest = new Map<string, Guest>();
      for (const l of rsvps) byGuest.set(l.args.guest!.toLowerCase(), { address: l.args.guest!, rsvpTx: l.transactionHash! });
      for (const l of arrivals) {
        const g = byGuest.get(l.args.guest!.toLowerCase());
        if (g) g.arrivedTx = l.transactionHash!;
      }
      for (const l of shares) {
        const g = byGuest.get(l.args.guest!.toLowerCase());
        if (g) g.sharePaid = l.args.amount;
      }
      return [...byGuest.values()];
    },
  });
}

// ---------------------------------------------------------------- relayer

export type RelayAction =
  | { action: "rsvp"; eventId: bigint; guest: Address; validAfter: bigint; validBefore: bigint; signature: Hex }
  | { action: "checkin"; eventId: bigint; guest: Address; doorSig: Hex }
  | { action: "claim" | "refund"; eventId: bigint; guest: Address };

export async function relay(chainId: number, body: RelayAction): Promise<Hash> {
  const res = await fetch("/api/relay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chainId, ...body }, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
  });
  const data = (await res.json().catch(() => ({}))) as { hash?: Hash; error?: string };
  if (!res.ok || !data.hash) throw new Error(data.error ?? "The relayer didn't accept that.");
  return data.hash;
}

// ---------------------------------------------------------------- door keys

/**
 * The door key is a throwaway key made in the host's browser. The contract trusts it to sign
 * check-ins for one event, and it never holds money. It lives in this browser's storage, and the
 * host can hand it to a volunteer's phone as a link (the key travels in the #fragment, which
 * browsers never send to a server).
 */
const doorStorageKey = (chainId: number, ref: string) => `showup:door:${chainId}:${ref}`;

export function newDoorKey(): { key: Hex; address: Address } {
  const key = generatePrivateKey();
  return { key, address: privateKeyToAccount(key).address };
}

export function saveDoorKey(chainId: number, ref: string, key: Hex) {
  try {
    localStorage.setItem(doorStorageKey(chainId, ref), key);
  } catch {
    // Storage blocked: the host can still use the door link shown after creating the event.
  }
}

export function loadDoorKey(chainId: number, ref: string): Hex | undefined {
  try {
    const v = localStorage.getItem(doorStorageKey(chainId, ref));
    return v && /^0x[0-9a-fA-F]{64}$/.test(v) ? (v as Hex) : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- tickets

/** What a guest's ticket QR holds. The door checks it against the chain before signing anything. */
export function ticketPayload(chainId: number, eventId: bigint, guest: Address) {
  return `showup:${chainId}:${eventId}:${guest}`;
}

export function parseTicket(text: string): { chainId: number; eventId: bigint; guest: Address } | undefined {
  const m = /^showup:(\d+):(\d+):(0x[0-9a-fA-F]{40})$/.exec(text.trim());
  return m ? { chainId: Number(m[1]), eventId: BigInt(m[2]), guest: m[3] as Address } : undefined;
}

// ---------------------------------------------------------------- formatting

export function money(v: bigint | undefined, digits = 2): string {
  if (v === undefined) return "–";
  const n = Number(formatUnits(v, DECIMALS));
  return n.toLocaleString("en-US", { minimumFractionDigits: n % 1 === 0 && digits === 2 ? 0 : digits, maximumFractionDigits: Math.max(digits, 2) });
}

export function short(value: string, head = 6, tail = 4): string {
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}

export function when(ts: number): { day: string; date: string; month: string; time: string; full: string } {
  const d = new Date(ts * 1000);
  return {
    day: d.toLocaleDateString("en-GB", { weekday: "short" }),
    date: d.toLocaleDateString("en-GB", { day: "2-digit" }),
    month: d.toLocaleDateString("en-GB", { month: "short" }).toUpperCase(),
    time: d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
    full: d.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }),
  };
}

export function countdown(seconds: number): string {
  if (seconds <= 0) return "now";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}

export function eventCode(id: bigint): string {
  return `SU-${(Number(id) + 1).toString().padStart(3, "0")}`;
}
