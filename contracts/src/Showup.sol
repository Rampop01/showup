// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/// @notice EIP-3009 signed transfers. tUSD8 on Aevum implements this.
interface IERC3009 {
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}

/// @title Showup
/// @notice Refundable RSVP deposits for free events.
///
///         1. A host creates an event with a small deposit (say 1 tUSD8).
///         2. Guests RSVP by locking the deposit in this contract.
///         3. At the door, the host's scanner signs a check-in and the guest gets the deposit back at once.
///         4. When the event ends, the deposits of everyone who didn't come are split between
///            everyone who did.
///
///         Nobody holds the money but this contract. The host never receives a deposit, so a host has
///         no reason to want no-shows. If the host cancels, or nobody checks in at all, every guest
///         can take their deposit back.
/// @dev Every action that moves money works without the guest holding gas: RSVP takes an EIP-3009
///      authorization, check-in takes the door key's EIP-712 signature, and claims and refunds can be
///      sent by anyone because the money only ever goes to the guest.
contract Showup is EIP712 {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Going, // deposit locked
        Arrived, // checked in, deposit returned
        Claimed, // arrived and took their share of the no-show pool
        Refunded // took the deposit back after a cancelled or empty event
    }

    struct Event {
        address host;
        address doorKey; // the key the host's scanner signs check-ins with
        uint128 deposit;
        uint64 startsAt;
        uint64 endsAt; // check-in closes, the no-show pool opens
        uint32 capacity;
        uint32 going; // every RSVP ever made (arrived guests included)
        uint32 arrived;
        uint32 claims; // arrived guests who have taken their share
        bool cancelled;
        uint128 paidOut; // no-show pool paid out so far
        string title;
        string venue;
    }

    /// Check-in opens this long before the event starts, so a queue at the door is fine.
    uint64 public constant DOORS_OPEN_EARLY = 1 hours;
    uint256 public constant MAX_TEXT = 120;

    bytes32 public constant CHECKIN_TYPEHASH = keccak256("CheckIn(uint256 eventId,address guest)");

    IERC20 public immutable token;

    Event[] private _events;
    mapping(uint256 eventId => mapping(address guest => Status)) public statusOf;

    event EventCreated(
        uint256 indexed eventId, address indexed host, uint256 deposit, uint64 startsAt, uint64 endsAt
    );
    event Rsvped(uint256 indexed eventId, address indexed guest, uint256 deposit);
    event CheckedIn(uint256 indexed eventId, address indexed guest, uint256 refunded);
    event ShareClaimed(uint256 indexed eventId, address indexed guest, uint256 amount);
    event Refunded(uint256 indexed eventId, address indexed guest, uint256 amount);
    event Cancelled(uint256 indexed eventId);

    error ZeroAddress();
    error BadEvent();
    error NoEvent(uint256 eventId);
    error NotHost();
    error IsCancelled();
    error RsvpClosed();
    error Full();
    error HostCannotRsvp();
    error AlreadyRsvped();
    error NotGoing();
    error DoorsClosed();
    error BadDoorSignature();
    error NotOver();
    error NotArrived();
    error NoRefund();
    error AlreadyOver();

    constructor(IERC20 token_) EIP712("Showup", "1") {
        if (address(token_) == address(0)) revert ZeroAddress();
        token = token_;
    }

    // ---------------------------------------------------------------- host

    function createEvent(
        string calldata title,
        string calldata venue,
        uint64 startsAt,
        uint64 endsAt,
        uint128 deposit,
        uint32 capacity,
        address doorKey
    ) external returns (uint256 eventId) {
        if (
            bytes(title).length == 0 || bytes(title).length > MAX_TEXT || bytes(venue).length > MAX_TEXT
                || startsAt <= block.timestamp || endsAt <= startsAt || deposit == 0 || capacity == 0
        ) revert BadEvent();
        if (doorKey == address(0)) revert ZeroAddress();

        eventId = _events.length;
        Event storage e = _events.push();
        e.host = msg.sender;
        e.doorKey = doorKey;
        e.deposit = deposit;
        e.startsAt = startsAt;
        e.endsAt = endsAt;
        e.capacity = capacity;
        e.title = title;
        e.venue = venue;
        emit EventCreated(eventId, msg.sender, deposit, startsAt, endsAt);
    }

    /// @notice Call the event off. Every guest who hasn't checked in can take their deposit back.
    function cancel(uint256 eventId) external {
        Event storage e = _get(eventId);
        if (msg.sender != e.host) revert NotHost();
        if (e.cancelled) revert IsCancelled();
        if (block.timestamp >= e.endsAt) revert AlreadyOver();
        e.cancelled = true;
        emit Cancelled(eventId);
    }

    // ---------------------------------------------------------------- guests

    /// @notice RSVP with tokens you approved to this contract (you pay gas).
    function rsvp(uint256 eventId) external {
        uint256 deposit = _rsvp(eventId, msg.sender);
        token.safeTransferFrom(msg.sender, address(this), deposit);
    }

    /// @notice RSVP with an EIP-3009 `ReceiveWithAuthorization` signed by `guest` (gasless).
    /// @dev The signed nonce must be `rsvpNonce(eventId, guest)` and the value the event's deposit,
    ///      so a relayer can't reuse the signature for another event or another amount.
    function rsvpWithAuthorization(
        uint256 eventId,
        address guest,
        uint256 validAfter,
        uint256 validBefore,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        uint256 deposit = _rsvp(eventId, guest);
        IERC3009(address(token)).receiveWithAuthorization(
            guest, address(this), deposit, validAfter, validBefore, rsvpNonce(eventId, guest), v, r, s
        );
    }

    /// @notice Check `guest` in. `doorSig` is the event's door key signing `CheckIn(eventId, guest)`.
    ///         The guest's deposit goes straight back to them.
    function checkIn(uint256 eventId, address guest, bytes calldata doorSig) external {
        Event storage e = _get(eventId);
        if (e.cancelled) revert IsCancelled();
        if (block.timestamp + DOORS_OPEN_EARLY < e.startsAt || block.timestamp >= e.endsAt) revert DoorsClosed();
        if (statusOf[eventId][guest] != Status.Going) revert NotGoing();
        if (!SignatureChecker.isValidSignatureNow(e.doorKey, checkInDigest(eventId, guest), doorSig)) {
            revert BadDoorSignature();
        }

        statusOf[eventId][guest] = Status.Arrived;
        e.arrived += 1;
        uint256 deposit = e.deposit;
        emit CheckedIn(eventId, guest, deposit);
        token.safeTransfer(guest, deposit);
    }

    /// @notice After the event, pay `guest` their share of the no-show deposits. Anyone may send
    ///         it; the money only goes to the guest. The last guest to claim also gets the rounding dust.
    function claimShare(uint256 eventId, address guest) external returns (uint256 amount) {
        Event storage e = _get(eventId);
        if (e.cancelled) revert IsCancelled();
        if (block.timestamp < e.endsAt) revert NotOver();
        if (statusOf[eventId][guest] != Status.Arrived) revert NotArrived();

        uint256 pool = _pool(e);
        e.claims += 1;
        amount = e.claims == e.arrived ? pool - e.paidOut : pool / e.arrived;
        e.paidOut += uint128(amount);
        statusOf[eventId][guest] = Status.Claimed;
        emit ShareClaimed(eventId, guest, amount);
        if (amount > 0) token.safeTransfer(guest, amount);
    }

    /// @notice Take the deposit back when the event was cancelled, or ended with nobody checked in.
    ///         Anyone may send it; the money only goes to the guest.
    function refund(uint256 eventId, address guest) external {
        Event storage e = _get(eventId);
        bool emptyEvent = block.timestamp >= e.endsAt && e.arrived == 0;
        if (!e.cancelled && !emptyEvent) revert NoRefund();
        if (statusOf[eventId][guest] != Status.Going) revert NotGoing();

        statusOf[eventId][guest] = Status.Refunded;
        uint256 deposit = e.deposit;
        emit Refunded(eventId, guest, deposit);
        token.safeTransfer(guest, deposit);
    }

    // ---------------------------------------------------------------- views

    function eventCount() external view returns (uint256) {
        return _events.length;
    }

    function getEvent(uint256 eventId) external view returns (Event memory) {
        return _get(eventId);
    }

    /// @notice What each arrived guest gets from the no-show pool if the event ended now.
    function sharePreview(uint256 eventId) external view returns (uint256 pool, uint256 perGuest) {
        Event storage e = _get(eventId);
        if (e.cancelled) return (0, 0);
        pool = _pool(e);
        perGuest = e.arrived == 0 ? 0 : pool / e.arrived;
    }

    /// @notice The EIP-3009 nonce a guest signs to RSVP to `eventId`.
    function rsvpNonce(uint256 eventId, address guest) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), eventId, guest));
    }

    /// @notice The EIP-712 digest the door key signs to check `guest` in.
    function checkInDigest(uint256 eventId, address guest) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(CHECKIN_TYPEHASH, eventId, guest)));
    }

    // ---------------------------------------------------------------- internal

    function _rsvp(uint256 eventId, address guest) private returns (uint256) {
        Event storage e = _get(eventId);
        if (e.cancelled) revert IsCancelled();
        if (block.timestamp >= e.startsAt) revert RsvpClosed();
        if (guest == e.host || guest == e.doorKey) revert HostCannotRsvp();
        if (statusOf[eventId][guest] != Status.None) revert AlreadyRsvped();
        if (e.going >= e.capacity) revert Full();

        statusOf[eventId][guest] = Status.Going;
        e.going += 1;
        emit Rsvped(eventId, guest, e.deposit);
        return e.deposit;
    }

    /// Deposits forfeited by guests who never checked in.
    function _pool(Event storage e) private view returns (uint256) {
        return uint256(e.going - e.arrived) * e.deposit;
    }

    function _get(uint256 eventId) private view returns (Event storage) {
        if (eventId >= _events.length) revert NoEvent(eventId);
        return _events[eventId];
    }
}
