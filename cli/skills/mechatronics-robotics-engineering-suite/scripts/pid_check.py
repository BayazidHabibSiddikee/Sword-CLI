#!/usr/bin/env python3
"""Second-order control loop & transient response calculator."""
import argparse, math

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wn", type=float, required=True, help="Natural frequency (rad/s)")
    ap.add_argument("--zeta", type=float, required=True, help="Damping ratio")
    args = ap.parse_args()
    os_pct = math.exp(-math.pi * args.zeta / math.sqrt(max(1e-9, 1 - args.zeta**2))) * 100 if args.zeta < 1 else 0.0
    ts_2pct = 4.0 / (args.zeta * args.wn) if args.zeta > 0 else float("inf")
    print(f"wn={args.wn:.3f} rad/s | zeta={args.zeta:.3f}")
    print(f"  Overshoot : {os_pct:.2f}%")
    print(f"  Settling (2%): {ts_2pct:.3f} s")

if __name__ == "__main__":
    main()
