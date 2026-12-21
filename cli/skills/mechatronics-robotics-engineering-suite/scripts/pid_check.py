#!/usr/bin/env python3
"""Second-order control loop & transient response calculator."""
import argparse, math

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wn", type=float, required=True, help="Natural frequency (rad/s)")
    ap.add_argument("--zeta", type=float, required=True, help="Damping ratio")
    args = ap.parse_args()
    if not math.isfinite(args.wn) or args.wn <= 0:
        ap.error("--wn must be a positive finite frequency")
    if not math.isfinite(args.zeta) or args.zeta < 0:
        ap.error("--zeta must be a non-negative finite damping ratio")
    os_pct = math.exp(-math.pi * args.zeta / math.sqrt(1 - args.zeta**2)) * 100 if args.zeta < 1 else 0.0
    print(f"wn={args.wn:.3f} rad/s | zeta={args.zeta:.3f}")
    print(f"  Overshoot : {os_pct:.2f}%")
    if 0 < args.zeta < 1:
        print(f"  Settling (2%, approximate): {4.0 / (args.zeta * args.wn):.3f} s")
    elif args.zeta == 0:
        print("  Settling (2%): none for undamped oscillation")
    else:
        print("  Settling (2%): approximation not applicable for zeta >= 1")

if __name__ == "__main__":
    main()
