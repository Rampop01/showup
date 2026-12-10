"""Writes packages/aevum/src/showup.ts from the compiled contract. Run after `forge build`."""
import json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
abi = json.loads((root / "contracts/out/Showup.sol/Showup.json").read_text())["abi"]
(root / "packages/aevum/src/showup.ts").write_text(
    "/** ABI of contracts/src/Showup.sol. Generated from contracts/out by `pnpm abi`; do not edit by hand. */\n"
    "export const showupAbi = " + json.dumps(abi, indent=2) + " as const;\n"
)
