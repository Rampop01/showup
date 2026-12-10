// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Showup} from "../src/Showup.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";
import {Signing} from "./Signing.sol";

contract ShowupTest is Test {
    MockUSD8 token;
    Showup showup;

    address host = makeAddr("host");
    address door;
    uint256 doorKey;
    address relayer = makeAddr("relayer");

    address[] guests;
    uint256[] guestKeys;

    uint128 constant DEPOSIT = 1e6; // 1 tUSD8
    uint64 start;
    uint64 end_;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new MockUSD8();
        showup = new Showup(IERC20(address(token)));
        (door, doorKey) = makeAddrAndKey("door");
        for (uint256 i; i < 5; i++) {
            (address g, uint256 k) = makeAddrAndKey(string.concat("guest", vm.toString(i)));
            guests.push(g);
            guestKeys.push(k);
            token.mint(g, 10e6);
        }
        start = uint64(block.timestamp + 2 hours);
        end_ = start + 3 hours;
    }

    // ---------- helpers ----------

    function _create(uint32 capacity) internal returns (uint256 id) {
        vm.prank(host);
        id = showup.createEvent("Lagos Builders Meetup", "Yaba, Lagos", start, end_, DEPOSIT, capacity, door);
    }

    function _rsvp(uint256 id, uint256 i) internal {
        vm.startPrank(guests[i]);
        token.approve(address(showup), DEPOSIT);
        showup.rsvp(id);
        vm.stopPrank();
    }

    function _doorSig(uint256 id, address guest) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(doorKey, showup.checkInDigest(id, guest));
        return abi.encodePacked(r, s, v);
    }

    function _checkIn(uint256 id, uint256 i) internal {
        vm.prank(relayer);
        showup.checkIn(id, guests[i], _doorSig(id, guests[i]));
    }

    // ---------- create ----------

    function test_create_storesEvent() public {
        uint256 id = _create(50);
        Showup.Event memory e = showup.getEvent(id);
        assertEq(e.host, host);
        assertEq(e.doorKey, door);
        assertEq(e.deposit, DEPOSIT);
        assertEq(e.capacity, 50);
        assertEq(e.title, "Lagos Builders Meetup");
        assertEq(showup.eventCount(), 1);
    }

    function test_create_rejectsBadInput() public {
        vm.startPrank(host);
        vm.expectRevert(Showup.BadEvent.selector);
        showup.createEvent("", "x", start, end_, DEPOSIT, 10, door);
        vm.expectRevert(Showup.BadEvent.selector);
        showup.createEvent("t", "x", uint64(block.timestamp), end_, DEPOSIT, 10, door);
        vm.expectRevert(Showup.BadEvent.selector);
        showup.createEvent("t", "x", start, start, DEPOSIT, 10, door);
        vm.expectRevert(Showup.BadEvent.selector);
        showup.createEvent("t", "x", start, end_, 0, 10, door);
        vm.expectRevert(Showup.BadEvent.selector);
        showup.createEvent("t", "x", start, end_, DEPOSIT, 0, door);
        vm.expectRevert(Showup.ZeroAddress.selector);
        showup.createEvent("t", "x", start, end_, DEPOSIT, 10, address(0));
        vm.stopPrank();
    }

    // ---------- rsvp ----------

    function test_rsvp_locksDeposit() public {
        uint256 id = _create(50);
        _rsvp(id, 0);
        assertEq(token.balanceOf(address(showup)), DEPOSIT);
        assertEq(uint8(showup.statusOf(id, guests[0])), uint8(Showup.Status.Going));
        assertEq(showup.getEvent(id).going, 1);
    }

    function test_rsvp_gasless() public {
        uint256 id = _create(50);
        (uint8 v, bytes32 r, bytes32 s) = Signing.signReceive(
            vm,
            guestKeys[0],
            token.DOMAIN_SEPARATOR(),
            Signing.Auth(guests[0], address(showup), DEPOSIT, 0, block.timestamp + 600, showup.rsvpNonce(id, guests[0]))
        );
        vm.prank(relayer);
        showup.rsvpWithAuthorization(id, guests[0], 0, block.timestamp + 600, v, r, s);
        assertEq(token.balanceOf(address(showup)), DEPOSIT);
        assertEq(token.balanceOf(guests[0]), 10e6 - DEPOSIT);
    }

    function test_rsvp_gaslessSignatureCannotBeReusedForAnotherEvent() public {
        uint256 a = _create(50);
        uint256 b = _create(50);
        (uint8 v, bytes32 r, bytes32 s) = Signing.signReceive(
            vm,
            guestKeys[0],
            token.DOMAIN_SEPARATOR(),
            Signing.Auth(guests[0], address(showup), DEPOSIT, 0, block.timestamp + 600, showup.rsvpNonce(a, guests[0]))
        );
        vm.expectRevert();
        showup.rsvpWithAuthorization(b, guests[0], 0, block.timestamp + 600, v, r, s);
    }

    function test_rsvp_rules() public {
        uint256 id = _create(1);
        _rsvp(id, 0);

        vm.startPrank(guests[0]);
        token.approve(address(showup), DEPOSIT);
        vm.expectRevert(Showup.AlreadyRsvped.selector);
        showup.rsvp(id);
        vm.stopPrank();

        vm.startPrank(guests[1]);
        token.approve(address(showup), DEPOSIT);
        vm.expectRevert(Showup.Full.selector);
        showup.rsvp(id);
        vm.stopPrank();

        token.mint(host, DEPOSIT);
        vm.startPrank(host);
        token.approve(address(showup), DEPOSIT);
        vm.expectRevert(Showup.HostCannotRsvp.selector);
        showup.rsvp(id);
        vm.stopPrank();
    }

    function test_rsvp_closesAtStart() public {
        uint256 id = _create(50);
        vm.warp(start);
        vm.startPrank(guests[0]);
        token.approve(address(showup), DEPOSIT);
        vm.expectRevert(Showup.RsvpClosed.selector);
        showup.rsvp(id);
        vm.stopPrank();
    }

    // ---------- check-in ----------

    function test_checkIn_returnsDepositAtOnce() public {
        uint256 id = _create(50);
        _rsvp(id, 0);
        vm.warp(start);
        _checkIn(id, 0);
        assertEq(token.balanceOf(guests[0]), 10e6);
        assertEq(uint8(showup.statusOf(id, guests[0])), uint8(Showup.Status.Arrived));
        assertEq(showup.getEvent(id).arrived, 1);
    }

    function test_checkIn_doorsOpenAnHourEarly() public {
        uint256 id = _create(50);
        _rsvp(id, 0);
        _rsvp(id, 1);
        vm.warp(start - 1 hours - 1);
        bytes memory sig = _doorSig(id, guests[0]);
        vm.expectRevert(Showup.DoorsClosed.selector);
        showup.checkIn(id, guests[0], sig);

        vm.warp(start - 1 hours);
        _checkIn(id, 0);

        vm.warp(end_);
        sig = _doorSig(id, guests[1]);
        vm.expectRevert(Showup.DoorsClosed.selector);
        showup.checkIn(id, guests[1], sig);
    }

    function test_checkIn_needsTheDoorKey() public {
        uint256 id = _create(50);
        _rsvp(id, 0);
        vm.warp(start);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(guestKeys[0], showup.checkInDigest(id, guests[0]));
        vm.expectRevert(Showup.BadDoorSignature.selector);
        showup.checkIn(id, guests[0], abi.encodePacked(r, s, v));
    }

    function test_checkIn_signatureIsBoundToGuest() public {
        uint256 id = _create(50);
        _rsvp(id, 0);
        _rsvp(id, 1);
        vm.warp(start);
        bytes memory sigFor0 = _doorSig(id, guests[0]);
        vm.expectRevert(Showup.BadDoorSignature.selector);
        showup.checkIn(id, guests[1], sigFor0);
    }

    function test_checkIn_onlyOnce() public {
        uint256 id = _create(50);
        _rsvp(id, 0);
        vm.warp(start);
        _checkIn(id, 0);
        bytes memory sig = _doorSig(id, guests[0]);
        vm.expectRevert(Showup.NotGoing.selector);
        showup.checkIn(id, guests[0], sig);
    }

    function test_checkIn_mustHaveRsvped() public {
        uint256 id = _create(50);
        vm.warp(start);
        bytes memory sig = _doorSig(id, guests[0]);
        vm.expectRevert(Showup.NotGoing.selector);
        showup.checkIn(id, guests[0], sig);
    }

    // ---------- no-show pool ----------

    function test_noShowPool_splitsBetweenArrivals() public {
        uint256 id = _create(50);
        for (uint256 i; i < 5; i++) _rsvp(id, i);
        vm.warp(start);
        _checkIn(id, 0);
        _checkIn(id, 1);
        // guests 2, 3, 4 never come: 3 tUSD8 pool, 1.5 each

        vm.expectRevert(Showup.NotOver.selector);
        showup.claimShare(id, guests[0]);

        vm.warp(end_);
        (uint256 pool, uint256 per) = showup.sharePreview(id);
        assertEq(pool, 3e6);
        assertEq(per, 1.5e6);

        vm.prank(relayer);
        showup.claimShare(id, guests[0]);
        showup.claimShare(id, guests[1]);
        assertEq(token.balanceOf(guests[0]), 11.5e6);
        assertEq(token.balanceOf(guests[1]), 11.5e6);
        assertEq(token.balanceOf(guests[2]), 9e6);
        assertEq(token.balanceOf(address(showup)), 0);

        vm.expectRevert(Showup.NotArrived.selector);
        showup.claimShare(id, guests[0]);
        vm.expectRevert(Showup.NotArrived.selector);
        showup.claimShare(id, guests[2]);
    }

    function test_noShowPool_lastClaimTakesTheDust() public {
        uint256 id = _create(50);
        for (uint256 i; i < 4; i++) _rsvp(id, i);
        vm.warp(start);
        _checkIn(id, 0);
        _checkIn(id, 1);
        _checkIn(id, 2);
        vm.warp(end_); // pool 1e6 over 3 guests
        uint256 a = showup.claimShare(id, guests[0]);
        uint256 b = showup.claimShare(id, guests[1]);
        uint256 c = showup.claimShare(id, guests[2]);
        assertEq(a, 333_333);
        assertEq(b, 333_333);
        assertEq(c, 333_334);
        assertEq(token.balanceOf(address(showup)), 0);
    }

    function test_noShows_cannotRefund() public {
        uint256 id = _create(50);
        _rsvp(id, 0);
        _rsvp(id, 1);
        vm.warp(start);
        _checkIn(id, 0);
        vm.warp(end_);
        vm.expectRevert(Showup.NoRefund.selector);
        showup.refund(id, guests[1]);
    }

    // ---------- refunds ----------

    function test_cancel_refundsEveryoneNotCheckedIn() public {
        uint256 id = _create(50);
        _rsvp(id, 0);
        _rsvp(id, 1);
        vm.warp(start);
        _checkIn(id, 0);

        vm.expectRevert(Showup.NotHost.selector);
        showup.cancel(id);
        vm.prank(host);
        showup.cancel(id);

        showup.refund(id, guests[1]);
        assertEq(token.balanceOf(guests[0]), 10e6);
        assertEq(token.balanceOf(guests[1]), 10e6);
        assertEq(token.balanceOf(address(showup)), 0);

        vm.expectRevert(Showup.NotGoing.selector);
        showup.refund(id, guests[1]);
        vm.warp(end_);
        vm.expectRevert(Showup.IsCancelled.selector);
        showup.claimShare(id, guests[0]);
    }

    function test_emptyEvent_refundsEveryone() public {
        uint256 id = _create(50);
        _rsvp(id, 0);
        _rsvp(id, 1);
        vm.warp(end_ - 1);
        vm.expectRevert(Showup.NoRefund.selector);
        showup.refund(id, guests[0]);
        vm.warp(end_);
        showup.refund(id, guests[0]);
        showup.refund(id, guests[1]);
        assertEq(token.balanceOf(address(showup)), 0);
    }

    function test_cancel_notAfterEnd() public {
        uint256 id = _create(50);
        vm.warp(end_);
        vm.prank(host);
        vm.expectRevert(Showup.AlreadyOver.selector);
        showup.cancel(id);
    }

    // ---------- invariant-ish: contract always holds exactly what it owes ----------

    function testFuzz_balanceMatchesObligations(uint8 rsvps, uint8 arrivals) public {
        rsvps = uint8(bound(rsvps, 1, 5));
        arrivals = uint8(bound(arrivals, 0, rsvps));
        uint256 id = _create(50);
        for (uint256 i; i < rsvps; i++) _rsvp(id, i);
        vm.warp(start);
        for (uint256 i; i < arrivals; i++) _checkIn(id, i);
        assertEq(token.balanceOf(address(showup)), uint256(rsvps - arrivals) * DEPOSIT);
        vm.warp(end_);
        if (arrivals == 0) {
            for (uint256 i; i < rsvps; i++) showup.refund(id, guests[i]);
        } else {
            for (uint256 i; i < arrivals; i++) showup.claimShare(id, guests[i]);
        }
        assertEq(token.balanceOf(address(showup)), 0);
        uint256 total;
        for (uint256 i; i < 5; i++) total += token.balanceOf(guests[i]);
        assertEq(total, 50e6);
    }
}
