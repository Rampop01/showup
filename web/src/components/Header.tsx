"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount } from "wagmi";
import { useNetwork } from "@/lib/network";
import { TicketMark } from "./Icons";

const links = [
  { href: "/", label: "Events" },
  { href: "/host", label: "Host an event" },
  { href: "/how", label: "How it works" },
];

export function Header() {
  const pathname = usePathname();
  const { isConnected, chainId } = useAccount();
  const { net, select, switchingTo, switchError } = useNetwork();
  const wrongNetwork = isConnected && chainId !== net.chain.id && !switchingTo;
  const isActive = (href: string) => (href === "/" ? pathname === "/" || pathname.startsWith("/e/") : pathname.startsWith(href));

  return (
    <>
      <header className="topbar">
        <div className="shell">
          <Link href="/" className="brand" aria-label="Showup home">
            <span className="brand-mark" aria-hidden="true"><TicketMark /></span>
            <span className="brand-name">showup</span>
          </Link>
          <nav className="nav" aria-label="Main">
            {links.map((l) => (
              <Link key={l.href} href={l.href} aria-current={isActive(l.href) ? "page" : undefined}>
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="topbar-end">
            <ConnectButton chainStatus="none" showBalance={false} accountStatus="avatar" label="Connect" />
          </div>
        </div>
      </header>
      <nav className="bottom-nav" aria-label="Main">
        {links.slice(0, 2).map((l) => (
          <Link key={l.href} href={l.href} aria-current={isActive(l.href) ? "page" : undefined}>
            {l.href === "/host" ? "Host" : l.label}
          </Link>
        ))}
      </nav>
      {switchingTo && (
        <div className="banner" role="status">
          <div className="shell">
            <span>Confirm the switch to <strong>{switchingTo.chain.name}</strong> in your wallet.</span>
          </div>
        </div>
      )}
      {switchError && !switchingTo && (
        <div className="banner" role="alert"><div className="shell"><span>{switchError}</span></div></div>
      )}
      {wrongNetwork && (
        <div className="banner" role="alert">
          <div className="shell">
            <span>Your wallet is on another network. Showup runs on <strong>{net.chain.name}</strong>.</span>
            <button type="button" className="btn small" onClick={() => select(net.key)}>Switch network</button>
          </div>
        </div>
      )}
    </>
  );
}
