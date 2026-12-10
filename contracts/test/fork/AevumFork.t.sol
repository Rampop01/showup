// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Showup} from "../../src/Showup.sol";
import {Signing} from "../Signing.sol";

interface ITUSD8 is IERC20 {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function authorizationState(address, bytes32) external view returns (bool);
}

/// @notice The whole Showup flow against the REAL tUSD8 on a local fork of Aevum testnet.
///         No funds needed: `deal` writes balances into the fork only.
///         Run with: make test-fork
contract AevumForkTest is Test {
    ITUSD8 constant TUSD8 = ITUSD8(0x456569838f1d43009A91ebA4263147Afd7233483);

    function test_realTusd8_fullEvent() public {
        assertEq(block.chainid, 44005, "run with --fork-url aevum");
        Showup showup = new Showup(TUSD8);
        (address door, uint256 doorKey) = makeAddrAndKey("door");
        (address ada, uint256 adaKey) = makeAddrAndKey("ada");
        address tunde = makeAddr("tunde");
        deal(address(TUSD8), ada, 5e6);
        deal(address(TUSD8), tunde, 5e6);

        uint64 start = uint64(block.timestamp + 30 minutes);
        vm.prank(makeAddr("host"));
        uint256 id = showup.createEvent("Fork meetup", "Yaba", start, start + 2 hours, 1e6, 10, door);

        // Ada RSVPs gasless with a real tUSD8 EIP-3009 authorization.
        _rsvpGasless(showup, id, ada, adaKey);
        assertTrue(TUSD8.authorizationState(ada, showup.rsvpNonce(id, ada)));

        // Tunde RSVPs the standard way, then never shows up.
        vm.startPrank(tunde);
        TUSD8.approve(address(showup), 1e6);
        showup.rsvp(id);
        vm.stopPrank();

        // Ada is scanned at the door.
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(doorKey, showup.checkInDigest(id, ada));
        showup.checkIn(id, ada, abi.encodePacked(r, s, v));
        assertEq(TUSD8.balanceOf(ada), 5e6);

        // After the event, Ada takes Tunde's deposit.
        vm.warp(start + 2 hours);
        showup.claimShare(id, ada);
        assertEq(TUSD8.balanceOf(ada), 6e6);
        assertEq(TUSD8.balanceOf(tunde), 4e6);
        assertEq(TUSD8.balanceOf(address(showup)), 0);
    }

    function _rsvpGasless(Showup showup, uint256 id, address guest, uint256 key) internal {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = Signing.signReceive(
            vm,
            key,
            TUSD8.DOMAIN_SEPARATOR(),
            Signing.Auth(guest, address(showup), 1e6, 0, deadline, showup.rsvpNonce(id, guest))
        );
        vm.prank(makeAddr("relayer"));
        showup.rsvpWithAuthorization(id, guest, 0, deadline, v, r, s);
    }
}
