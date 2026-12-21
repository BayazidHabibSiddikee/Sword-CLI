#!/usr/bin/env python3
"""Buck / Boost DC-DC converter inductor & capacitor sizing calculator."""
import argparse, math

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["buck", "boost"], default="buck")
    ap.add_argument("--vin", type=float, required=True)
    ap.add_argument("--vout", type=float, required=True)
    ap.add_argument("--iout", type=float, required=True, help="Max load current (A)")
    ap.add_argument("--fsw", type=float, default=100e3, help="Switching freq (Hz)")
    args = ap.parse_args()
    if not all(math.isfinite(value) and value > 0 for value in (args.vin, args.vout, args.iout, args.fsw)):
        ap.error("voltages, output current and switching frequency must be positive finite numbers")
    if args.mode == "buck" and args.vout >= args.vin:
        ap.error("buck mode requires vout < vin")
    if args.mode == "boost" and args.vout <= args.vin:
        ap.error("boost mode requires vout > vin")
    d = (args.vout / args.vin) if args.mode == "buck" else (1.0 - args.vin / args.vout)
    avg_inductor_i = args.iout if args.mode == "buck" else args.iout / (1 - d)
    ripple_i = 0.3 * avg_inductor_i
    l_min = ((args.vin - args.vout) * d / (args.fsw * ripple_i)) if args.mode == "buck" else (args.vin * d / (args.fsw * ripple_i))
    print(f"Mode={args.mode.upper()} | Vin={args.vin}V -> Vout={args.vout}V @ {args.iout}A")
    print(f"  Duty Cycle D : {d:.3f} ({d*100:.1f}%)")
    print(f"  Inductor L   : {l_min*1e6:.1f} uH (30% peak-to-peak ripple of average inductor current)")
    print("  Assumptions: ideal converter, continuous conduction, steady state; losses and capacitor sizing excluded.")

if __name__ == "__main__":
    main()
