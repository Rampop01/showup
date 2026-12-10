// End-to-end run of Showup on Aevum testnet through the app's own relayer.
//
//   HOST_KEY=0x… GUEST_FILE=guests.json APP=http://localhost:3123 node scripts/e2e.mjs setup
//   … wait until the event ends …
//   EVENT_ID=<id> HOST_KEY=0x… GUEST_FILE=guests.json APP=… node scripts/e2e.mjs claim
//
// setup: funds two throwaway guest wallets with tUSD8, creates an event that starts in 5 minutes
// and ends 10 minutes later, RSVPs both guests gasless (they hold no tQDAY), and checks in guest A
// at the door. Guest B is the no-show. claim: pays guest A their share of B's deposit.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseEventLogs, parseUnits, formatUnits } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const RPC = "https://rpc-test.qday.info";
const CHAIN = { id: 44005, name: "QDay Aevum Testnet", nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const SHOWUP = process.env.SHOWUP ?? "0x9FC1adCE9Ef4b4d89f00341eCdB2543Fa1364E17";
const APP = process.env.APP ?? "http://localhost:3123";
const abi = JSON.parse(readFileSync(new URL("../../contracts/out/Showup.sol/Showup.json", import.meta.url))).abi;
const erc20 = [
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "v", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
];

const pub = createPublicClient({ chain: CHAIN, transport: http(RPC, { timeout: 60_000, retryCount: 5 }) });
const host = createWalletClient({ account: privateKeyToAccount(process.env.HOST_KEY), chain: CHAIN, transport: http(RPC, { timeout: 60_000, retryCount: 5 }) });

const guestFile = process.env.GUEST_FILE;
const guests = existsSync(guestFile)
  ? JSON.parse(readFileSync(guestFile, "utf8"))
  : (() => {
      const g = { a: generatePrivateKey(), b: generatePrivateKey() };
      writeFileSync(guestFile, JSON.stringify(g), { mode: 0o600 });
      return g;
    })();
const A = privateKeyToAccount(guests.a);
const B = privateKeyToAccount(guests.b);

async function send(req) {
  const hash = await host.writeContract({ ...req, type: "legacy" });
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (r.status !== "success") throw new Error(`reverted: ${hash}`);
  return r;
}

async function relay(body) {
  const res = await fetch(`${APP}/api/relay`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chainId: 44005, ...body }, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${body.action}: ${data.error}`);
  await pub.waitForTransactionReceipt({ hash: data.hash, timeout: 120_000 });
  console.log(`  ${body.action.padEnd(7)} ${data.hash}`);
  return data.hash;
}

async function rsvp(guest, id, deposit) {
  const nonce = await pub.readContract({ address: SHOWUP, abi, functionName: "rsvpNonce", args: [id, guest.address] });
  const validBefore = BigInt(Math.floor(Date.now() / 1000) + 900);
  const signature = await guest.signTypedData({
    domain: { name: "tUSD8", version: "2", chainId: 44005, verifyingContract: TUSD8 },
    types: { ReceiveWithAuthorization: [
      { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
      { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
    ] },
    primaryType: "ReceiveWithAuthorization",
    message: { from: guest.address, to: SHOWUP, value: deposit, validAfter: 0n, validBefore, nonce },
  });
  return relay({ action: "rsvp", eventId: id, guest: guest.address, validAfter: 0n, validBefore, signature });
}

const bal = async (a) => formatUnits(await pub.readContract({ address: TUSD8, abi: erc20, functionName: "balanceOf", args: [a] }), 6);

if (process.argv[2] === "setup") {
  const deposit = parseUnits("1", 6);
  for (const g of [A, B]) {
    if (Number(await bal(g.address)) < 1) {
      const r = await send({ address: TUSD8, abi: erc20, functionName: "transfer", args: [g.address, parseUnits("1.2", 6)] });
      console.log(`  fund    ${r.transactionHash} -> ${g.address}`);
    }
  }
  const door = generatePrivateKey();
  const doorAcct = privateKeyToAccount(door);
  const start = BigInt(Math.floor(Date.now() / 1000) + 300);
  const r = await send({ address: SHOWUP, abi, functionName: "createEvent", args: [process.env.TITLE ?? "Showup end-to-end check", process.env.VENUE ?? "Aevum testnet", start, start + 600n, deposit, 10, doorAcct.address] });
  const id = parseEventLogs({ abi, eventName: "EventCreated", logs: r.logs })[0].args.eventId;
  console.log(`  create  ${r.transactionHash} -> event ${id}`);
  writeFileSync(`${guestFile}.door-${id}`, door, { mode: 0o600 });

  await rsvp(A, id, deposit);
  await rsvp(B, id, deposit);
  const doorSig = await doorAcct.signTypedData({
    domain: { name: "Showup", version: "1", chainId: 44005, verifyingContract: SHOWUP },
    types: { CheckIn: [{ name: "eventId", type: "uint256" }, { name: "guest", type: "address" }] },
    primaryType: "CheckIn",
    message: { eventId: id, guest: A.address },
  });
  await relay({ action: "checkin", eventId: id, guest: A.address, doorSig });
  console.log(`event ${id}: A=${A.address} (${await bal(A.address)} tUSD8), B=${B.address} (${await bal(B.address)} tUSD8)`);
  console.log(`ends at ${new Date(Number(start + 600n) * 1000).toISOString()}`);
} else if (process.argv[2] === "resume") {
  // setup created the event but stopped before the relayer calls: finish them.
  const id = BigInt(process.env.EVENT_ID);
  const doorAcct = privateKeyToAccount(readFileSync(`${guestFile}.door-${id}`, "utf8").trim());
  const deposit = parseUnits("1", 6);
  await rsvp(A, id, deposit);
  await rsvp(B, id, deposit);
  const doorSig = await doorAcct.signTypedData({
    domain: { name: "Showup", version: "1", chainId: 44005, verifyingContract: SHOWUP },
    types: { CheckIn: [{ name: "eventId", type: "uint256" }, { name: "guest", type: "address" }] },
    primaryType: "CheckIn",
    message: { eventId: id, guest: A.address },
  });
  await relay({ action: "checkin", eventId: id, guest: A.address, doorSig });
  console.log(`event ${id}: A=${A.address} (${await bal(A.address)} tUSD8), B=${B.address} (${await bal(B.address)} tUSD8)`);
} else if (process.argv[2] === "claim") {
  const id = BigInt(process.env.EVENT_ID);
  await relay({ action: "claim", eventId: id, guest: A.address });
  console.log(`A now has ${await bal(A.address)} tUSD8, B has ${await bal(B.address)} tUSD8`);
}
