#!/usr/bin/env python3
"""Standard Denavit-Hartenberg (DH) Forward Kinematics calculator."""
import argparse, json, math

def dh_mat(theta_deg, d, a, alpha_deg):
    th, al = math.radians(theta_deg), math.radians(alpha_deg)
    ct, st, ca, sa = math.cos(th), math.sin(th), math.cos(al), math.sin(al)
    return [
        [ct, -st*ca,  st*sa, a*ct],
        [st,  ct*ca, -ct*sa, a*st],
        [0.0, sa,     ca,    d],
        [0.0, 0.0,    0.0,   1.0],
    ]

def matmul(A, B):
    return [[sum(A[i][k]*B[k][j] for k in range(4)) for j in range(4)] for i in range(4)]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--joints", required=True, help='JSON list of [theta_deg, d, a, alpha_deg]')
    args = ap.parse_args()
    T = [[1 if i==j else 0 for j in range(4)] for i in range(4)]
    try:
        joints = json.loads(args.joints)
        if not isinstance(joints, list) or any(
            not isinstance(j, list) or len(j) != 4 or any(
                isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x) for x in j
            ) for j in joints
        ):
            raise ValueError("expected a list of finite [theta_deg, d, a, alpha_deg] rows")
    except (ValueError, TypeError) as exc:
        ap.error(f"invalid --joints: {exc}")
    for j in joints:
        T = matmul(T, dh_mat(*j))
    print("Standard DH homogeneous transform:")
    for row in T:
        print("  " + " ".join(f"{value:.6f}" for value in row))
    print(f"End-effector (x, y, z) = ({T[0][3]:.4f}, {T[1][3]:.4f}, {T[2][3]:.4f})")

if __name__ == "__main__":
    main()
