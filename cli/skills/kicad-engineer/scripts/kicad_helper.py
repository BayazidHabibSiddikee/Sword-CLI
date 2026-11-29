#!/usr/bin/env python3
"""
KiCad Automated Tool Helper for AI Engineering Agents
Performs:
1. Headless DRC (Design Rule Check) and returns parsed JSON errors.
2. Headless ERC (Electrical Rule Check) on schematics.
3. Automated Gerber + Drill export for PCB fabrication (JLCPCB / PCBWay ready).
4. Automated Bill of Materials (BOM) export as CSV.
5. STEP 3D CAD export.
"""

import sys
import os
import subprocess
import json
import argparse
from pathlib import Path

def run_cmd(cmd):
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    return res.returncode, res.stdout, res.stderr

def run_drc(pcb_path, output_json=None):
    pcb_path = Path(pcb_path).resolve()
    if not pcb_path.exists():
        print(f"Error: {pcb_path} not found", file=sys.stderr)
        return 1
    
    if output_json is None:
        output_json = pcb_path.with_suffix(".drc.json")
    else:
        output_json = Path(output_json).resolve()

    cmd = [
        "kicad-cli", "pcb", "drc",
        "--format", "json",
        "--severity-all",
        "--refill-zones",
        "-o", str(output_json),
        str(pcb_path)
    ]
    code, out, err = run_cmd(cmd)
    
    if output_json.exists():
        try:
            with open(output_json, "r") as f:
                data = json.load(f)
            violations = data.get("violations", [])
            unconnected = data.get("unconnected_items", [])
            print(f"DRC Summary for {pcb_path.name}:")
            print(f"  Total Violations: {len(violations)}")
            print(f"  Unconnected Items: {len(unconnected)}")
            for v in violations[:10]:
                print(f"  - [{v.get('severity', 'ERR')}] {v.get('type')}: {v.get('description')}")
            if len(violations) > 10:
                print(f"  ... and {len(violations)-10} more. Full report saved to {output_json}")
            return 0 if len(violations) == 0 and len(unconnected) == 0 else 2
        except Exception as e:
            print(f"Parsed report with issues: {e}")
    else:
        print(f"DRC failed to generate report:\n{err or out}")
        return 1

def run_erc(sch_path, output_json=None):
    sch_path = Path(sch_path).resolve()
    if not sch_path.exists():
        print(f"Error: {sch_path} not found", file=sys.stderr)
        return 1

    if output_json is None:
        output_json = sch_path.with_suffix(".erc.json")
    else:
        output_json = Path(output_json).resolve()

    cmd = [
        "kicad-cli", "sch", "erc",
        "--format", "json",
        "--severity-all",
        "-o", str(output_json),
        str(sch_path)
    ]
    code, out, err = run_cmd(cmd)
    if output_json.exists():
        try:
            with open(output_json, "r") as f:
                data = json.load(f)
            violations = data.get("violations", [])
            print(f"ERC Summary for {sch_path.name}:")
            print(f"  Total Violations: {len(violations)}")
            for v in violations[:10]:
                print(f"  - [{v.get('severity', 'ERR')}] {v.get('type')}: {v.get('description')}")
            return 0 if len(violations) == 0 else 2
        except Exception as e:
            print(f"Parsed report: {e}")
    else:
        print(f"ERC failed: {err or out}")
        return 1

def export_fab(pcb_path, output_dir=None):
    pcb_path = Path(pcb_path).resolve()
    if not pcb_path.exists():
        print(f"Error: {pcb_path} not found", file=sys.stderr)
        return 1

    if output_dir is None:
        output_dir = pcb_path.parent / "fabrication"
    else:
        output_dir = Path(output_dir).resolve()

    output_dir.mkdir(parents=True, exist_ok=True)
    gerber_dir = output_dir / "gerbers"
    gerber_dir.mkdir(exist_ok=True)

    print(f"1. Exporting Gerbers to {gerber_dir}...")
    run_cmd(["kicad-cli", "pcb", "export", "gerbers", "-o", str(gerber_dir) + "/", str(pcb_path)])

    print(f"2. Exporting Drill files to {gerber_dir}...")
    run_cmd(["kicad-cli", "pcb", "export", "drill", "-o", str(gerber_dir) + "/", str(pcb_path)])

    print(f"3. Exporting Component Placement (Pick & Place)...")
    run_cmd(["kicad-cli", "pcb", "export", "pos", "--format", "csv", "-o", str(output_dir / "positions.csv"), str(pcb_path)])

    print(f"4. Exporting 3D STEP Model...")
    run_cmd(["kicad-cli", "pcb", "export", "step", "-o", str(output_dir / (pcb_path.stem + ".step")), str(pcb_path)])

    print(f"Fabrication outputs ready in: {output_dir}")
    return 0

def export_bom(sch_path, output_csv=None):
    sch_path = Path(sch_path).resolve()
    if not sch_path.exists():
        print(f"Error: {sch_path} not found", file=sys.stderr)
        return 1

    if output_csv is None:
        output_csv = sch_path.with_suffix(".bom.csv")

    cmd = ["kicad-cli", "sch", "export", "bom", "-o", str(output_csv), str(sch_path)]
    code, out, err = run_cmd(cmd)
    if code == 0:
        print(f"BOM exported successfully: {output_csv}")
    else:
        print(f"Failed to export BOM: {err or out}")
    return code

def main():
    parser = argparse.ArgumentParser(description="KiCad AI Automation Helper")
    subparsers = parser.add_subparsers(dest="action", required=True)

    drc_p = subparsers.add_parser("drc", help="Run DRC check on PCB")
    drc_p.add_argument("pcb", help="Path to .kicad_pcb file")
    drc_p.add_argument("-o", "--output", help="Optional JSON output file")

    erc_p = subparsers.add_parser("erc", help="Run ERC check on Schematic")
    erc_p.add_argument("sch", help="Path to .kicad_sch file")
    erc_p.add_argument("-o", "--output", help="Optional JSON output file")

    fab_p = subparsers.add_parser("fab", help="Generate full fabrication package (Gerbers, Drill, POS, STEP)")
    fab_p.add_argument("pcb", help="Path to .kicad_pcb file")
    fab_p.add_argument("-o", "--output", help="Output directory")

    bom_p = subparsers.add_parser("bom", help="Export BOM from schematic")
    bom_p.add_argument("sch", help="Path to .kicad_sch file")
    bom_p.add_argument("-o", "--output", help="Output CSV file")

    args = parser.parse_args()
    if args.action == "drc":
        sys.exit(run_drc(args.pcb, args.output))
    elif args.action == "erc":
        sys.exit(run_erc(args.sch, args.output))
    elif args.action == "fab":
        sys.exit(export_fab(args.pcb, args.output))
    elif args.action == "bom":
        sys.exit(export_bom(args.sch, args.output))

if __name__ == "__main__":
    main()
