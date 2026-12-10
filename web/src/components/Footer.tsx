import { addressUrl } from "@aevum-kit/aevum";
import { networks, repoUrl } from "@/lib/env";

export function Footer() {
  const showup = networks[0].showup;
  return (
    <footer className="footer">
      <div className="shell">
        <span>Showup · refundable RSVPs in tUSD8 on QDay Aevum testnet. Test money only.</span>
        <span style={{ display: "flex", gap: 16 }}>
          {showup && networks[0].hasExplorer && <a href={addressUrl(showup)} target="_blank" rel="noreferrer">Contract</a>}
          <a href={repoUrl} target="_blank" rel="noreferrer">Source</a>
        </span>
      </div>
    </footer>
  );
}
