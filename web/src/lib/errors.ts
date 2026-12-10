import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";

const SHOWUP_ERRORS: Record<string, string> = {
  BadEvent: "Check the event details: a title, a start in the future, an end after the start, a deposit and a capacity.",
  NoEvent: "There's no event with this number.",
  NotHost: "Only the host can do that.",
  IsCancelled: "This event was cancelled.",
  RsvpClosed: "RSVPs closed when the event started.",
  Full: "This event is full.",
  HostCannotRsvp: "Hosts can't RSVP to their own event.",
  AlreadyRsvped: "You've already RSVP'd to this event.",
  NotGoing: "This guest hasn't RSVP'd, or is already checked in.",
  DoorsClosed: "The door is closed. Check-in opens an hour before the start and closes at the end.",
  BadDoorSignature: "This scanner isn't the event's door. Open the door page on the host's device.",
  NotOver: "The event hasn't ended yet.",
  NotArrived: "Only guests who checked in can claim, and only once.",
  NoRefund: "Refunds open only if the event is cancelled, or ends with nobody checked in.",
  AlreadyOver: "This event has already ended.",
  ZeroAddress: "An address is missing.",
};

/** Turns wallet / RPC / revert errors into one sentence a user can act on. */
export function explain(error: unknown): string {
  if (!(error instanceof Error)) return "Something went wrong. Try again.";
  // MetaMask won't add a network whose RPC URL another saved network already uses.
  const dup = /same RPC endpoint as existing network for chain \w+ \('([^']*)'\)/.exec(fullMessage(error));
  if (dup) return `Your wallet already has a network ("${dup[1]}") using the same RPC address. Edit or remove that network in your wallet, then try again.`;
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return "You cancelled the request in your wallet. Nothing was sent.";
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      if (name && name in SHOWUP_ERRORS) return SHOWUP_ERRORS[name];
      const reason = revert.reason ?? "";
      if (/invalid signature/i.test(reason)) return "The signature doesn't match this RSVP. Sign again.";
      if (/expired/i.test(reason)) return "Your signature expired before it was submitted. Nothing was charged. Sign again.";
      if (/exceeds balance|insufficient/i.test(reason)) return "Not enough tUSD8 in your wallet for the deposit.";
      if (/allowance/i.test(reason)) return "The approval is lower than the deposit. Approve again.";
      if (reason) return reason;
    }
    if (/insufficient funds/i.test(error.message)) return "Not enough tQDAY for gas. Get some from the QDay Discord faucet.";
    return error.shortMessage;
  }
  return error.message;
}

/** Wallet errors often hide the real reason in `cause` or `data.cause`. */
function fullMessage(error: unknown, depth = 0): string {
  if (!error || typeof error !== "object" || depth > 5) return "";
  const e = error as { message?: unknown; details?: unknown; cause?: unknown; data?: { cause?: unknown; message?: unknown } };
  return [e.message, e.details, e.data?.message, fullMessage(e.cause, depth + 1), fullMessage(e.data?.cause, depth + 1)]
    .filter((m) => typeof m === "string" && m)
    .join(" | ");
}
