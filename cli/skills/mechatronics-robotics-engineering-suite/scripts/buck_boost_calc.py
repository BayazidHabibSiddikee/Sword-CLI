#!/usr/bin/env python3
"""Buck / Boost DC-DC converter inductor & capacitor sizing calculator."""
import argparse

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["buck", "boost"], default="buck")
    ap.add_argument("--vin", type=float, required=True)
    ap.add_argument("--vout", type=float, required=True)
    ap.add_argument("--iout", type=float, required=True, help="Max load current (A)")
    ap.add_argument("--fsw", type=float, default=100e3, help="Switching freq (Hz)")
    args = ap.parse_args()
    d = (args.vout / args.vin) if args.mode == "buck" else (1.0 - args.vin / args.vout)
    ripple_i = 0.3 * args.iout
    l_min = ((args.vin - args.vout) * d / (args.fsw * ripple_i)) if args.mode == "buck" else (args.vin * d / (args.fsw * ripple_i))
    print(f"Mode={args.mode.upper()} | Vin={args.vin}V -> Vout={args.vout}V @ {args.iout}A")
    print(f"  Duty Cycle D : {d:.3f} ({d*100:.1f}%)")
    print(f"  Inductor L   : {l_min*1e6:.1f} uH (for 30% ripple)")

if __name__ == "__main__":
    main()
