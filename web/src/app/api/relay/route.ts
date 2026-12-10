import { NextResponse } from "next/server";
import {
  BaseError,
  createPublicClient,
  createWalletClient,
  http,
  isAddress,
  isHex,
  parseSignature,
  type Hex,
} from "viem";
import { nonceManager, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { aevumFork, isAnvilAccount, localAnvil, showupAbi } from "@aevum-kit/aevum";
import { defaultNetwork, networkByChainId, type Network } from "@/lib/env";
import { explain } from "@/lib/errors";

/**
 * Showup's relayer. Guests and door scanners only sign; this route sends the transaction and pays
 * the gas from RELAYER_PRIVATE_KEY, so nobody needs tQDAY to RSVP, check in or get paid.
 *
 * Anyone on the internet can call this route, and every transaction it sends costs YOUR gas.
 * The rails, in the order they run:
 *  1. Only YOUR Showup contract, and only these four functions:
 *       rsvp     -> rsvpWithAuthorization (the guest's EIP-3009 signature for exactly the deposit)
 *       checkin  -> checkIn (the event's door-key signature)
 *       claim    -> claimShare (money only ever goes to the guest)
 *       refund   -> refund (money only ever goes to the guest)
 *     It never forwards arbitrary calls.
 *  2. Not already being submitted.
 *  3. Simulated first, so a bad signature, a closed door or a double claim costs nothing.
 *  4. Rate limits per IP and per guest, and a daily cap on transactions.
 *
 * The limits live in this process's memory. On serverless hosts every instance has its own copy:
 * they slow an attacker down but don't stop one. Keep only a little tQDAY in the relayer.
 */
export const runtime = "nodejs";

const MAX_WINDOW_SECONDS = 3600n;
const PER_IP_PER_MINUTE = 30;
const PER_GUEST_PER_MINUTE = 6;
const DAILY_TX_LIMIT = Number(process.env.RELAYER_DAILY_TX_LIMIT ?? 500);
const IN_FLIGHT_MS = 120_000;
const LOCAL_CHAINS = new Set<number>([localAnvil.id, aevumFork.id]);
const isDev = process.env.NODE_ENV !== "production";

// One account for the whole process, so viem's nonce manager can hand out nonces to
// concurrent requests without two transactions colliding.
let cachedAccount: PrivateKeyAccount | null | undefined;
function relayer(): PrivateKeyAccount | undefined {
  if (cachedAccount !== undefined) return cachedAccount ?? undefined;
  const raw = process.env.RELAYER_PRIVATE_KEY?.trim();
  const key = (raw?.startsWith("0x") ? raw : `0x${raw ?? ""}`) as Hex;
  cachedAccount = raw && isHex(key) && key.length === 66 ? privateKeyToAccount(key, { nonceManager }) : null;
  return cachedAccount ?? undefined;
}

/** anvil's default keys are public. On a real network, bots would empty that relayer in seconds. */
function usable(account: PrivateKeyAccount | undefined, net: Network): PrivateKeyAccount | undefined {
  if (!account) return undefined;
  if (isAnvilAccount(account.address) && !LOCAL_CHAINS.has(net.chain.id)) return undefined;
  return account;
}

// ---- in-memory limits (see the note at the top) ----
const hits = new Map<string, number[]>();
function limited(bucket: string, max: number): boolean {
  const now = Date.now();
  const recent = (hits.get(bucket) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(bucket, recent);
  if (hits.size > 10_000) {
    for (const [k, times] of hits) if (times.every((t) => now - t >= 60_000)) hits.delete(k);
  }
  return recent.length > max;
}

let day = "";
let sentToday = 0;
function overDailyLimit(): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    sentToday = 0;
  }
  return sentToday >= DAILY_TX_LIMIT;
}

const inFlight = new Map<string, number>();
function claimInFlight(key: string): boolean {
  const now = Date.now();
  for (const [k, t] of inFlight) if (now - t > IN_FLIGHT_MS) inFlight.delete(k);
  if (inFlight.has(key)) return false;
  inFlight.set(key, now);
  return true;
}

/**
 * The caller's IP. Clients can write any X-Forwarded-For they like, so never trust its first entry.
 * Set TRUSTED_IP_HEADER to the header your host sets itself (Vercel: x-vercel-forwarded-for,
 * Cloudflare: cf-connecting-ip). Otherwise this takes the entry your own proxy appended last.
 */
function clientIp(req: Request): string {
  const trusted = process.env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (trusted) return req.headers.get(trusted)?.split(",")[0]?.trim() || "unknown";
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",").at(-1)?.trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

const isUint = (v: unknown): v is string => typeof v === "string" && /^\d{1,78}$/.test(v);
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** The configured network a request is for. No chainId means the default network. */
function networkFor(chainId: unknown): Network | undefined {
  if (chainId === undefined || chainId === null || chainId === "") return defaultNetwork;
  return networkByChainId(Number(chainId));
}

/** GET /api/relay?chainId=… tells the app whether gasless mode is available on that network. */
export async function GET(req: Request) {
  const net = networkFor(new URL(req.url).searchParams.get("chainId"));
  const account = net ? usable(relayer(), net) : undefined;
  return NextResponse.json({ enabled: Boolean(account && net?.showup), relayer: account?.address ?? null });
}

type Action = "rsvp" | "checkin" | "claim" | "refund";
const ACTIONS = new Set<Action>(["rsvp", "checkin", "claim", "refund"]);

export async function POST(req: Request) {
  if (limited(`ip:${clientIp(req)}`, PER_IP_PER_MINUTE)) return fail("Too many requests. Wait a minute.", 429);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail("Invalid JSON.");
  }

  const net = networkFor(body.chainId);
  if (!net) return fail("This network isn't enabled in the app.");
  const account = usable(relayer(), net);
  const showup = net.showup;
  if (!account || !showup) {
    return fail(
      isDev
        ? `Gasless mode is off on ${net.label}. Set RELAYER_PRIVATE_KEY (not an anvil key, except on local chains) and NEXT_PUBLIC_SHOWUP_${net.key.toUpperCase()} in web/.env.local.`
        : "The relayer isn't available right now. Try again shortly.",
      503,
    );
  }

  const { action, eventId, guest } = body;
  if (!(typeof action === "string" && ACTIONS.has(action as Action)) || !isUint(eventId) || !(typeof guest === "string" && isAddress(guest))) {
    return fail("Malformed request.");
  }
  if (limited(`guest:${guest.toLowerCase()}`, PER_GUEST_PER_MINUTE)) return fail("Too many requests for this guest. Wait a minute.", 429);
  const id = BigInt(eventId);

  let call;
  switch (action as Action) {
    case "rsvp": {
      const { validAfter, validBefore, signature } = body;
      if (!isUint(validAfter) || !isUint(validBefore) || !(typeof signature === "string" && isHex(signature))) return fail("Malformed RSVP.");
      const now = BigInt(Math.floor(Date.now() / 1000));
      if (BigInt(validBefore) > now + MAX_WINDOW_SECONDS) return fail("Signature window is too long (max 1 hour).");
      let v: bigint | undefined, r: Hex, s: Hex, yParity: number | undefined;
      try {
        ({ v, r, s, yParity } = parseSignature(signature));
      } catch {
        return fail("Invalid signature.");
      }
      const vNum = v !== undefined ? Number(v) : 27 + (yParity ?? 0);
      call = { functionName: "rsvpWithAuthorization", args: [id, guest, BigInt(validAfter), BigInt(validBefore), vNum, r, s] } as const;
      break;
    }
    case "checkin": {
      const { doorSig } = body;
      if (!(typeof doorSig === "string" && isHex(doorSig) && doorSig.length === 132)) return fail("Malformed door signature.");
      call = { functionName: "checkIn", args: [id, guest, doorSig] } as const;
      break;
    }
    case "claim":
      call = { functionName: "claimShare", args: [id, guest] } as const;
      break;
    case "refund":
      call = { functionName: "refund", args: [id, guest] } as const;
      break;
  }

  const transport = http();
  const client = createPublicClient({ chain: net.chain, transport });
  const wallet = createWalletClient({ account, chain: net.chain, transport });

  const flightKey = `${net.chain.id}:${action}:${eventId}:${guest.toLowerCase()}`;
  if (!claimInFlight(flightKey)) return fail("This is already being submitted.", 409);
  try {
    if (overDailyLimit()) {
      inFlight.delete(flightKey);
      return fail("The relayer reached its daily limit. Try again tomorrow.", 503);
    }
    const tx = { account, address: showup, abi: showupAbi, ...call } as const;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await client.simulateContract(tx as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hash = await wallet.writeContract({ ...(tx as any), type: "legacy" });
    sentToday++;
    return NextResponse.json({ hash });
  } catch (e) {
    inFlight.delete(flightKey);
    if (e instanceof BaseError && /insufficient funds/i.test(e.message)) {
      console.error("[relay] relayer is out of gas", account.address);
      return fail("The relayer is out of gas. Tell the host.", 503);
    }
    return fail(explain(e));
  }
}
