#!/usr/bin/env python3
"""
Dynamic Simulation of Centrifugal Governor Systems (Watt, Porter, and Hartnell).
Simulates steady-state characteristics, sleeve displacement vs speed,
and transient step response with fluid damping.
"""

import os
import numpy as np
import matplotlib.pyplot as plt
from scipy.integrate import odeint

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "figures")
os.makedirs(OUT_DIR, exist_ok=True)

# 1. Steady-state Equilibrium Analysis (Watt vs Porter vs Hartnell)
# Parameters:
m = 2.5       # Mass of each ball (kg)
M = 15.0      # Central sleeve load (kg)
g = 9.81      # Gravity (m/s^2)
L = 0.25      # Arm length (m)

# Speed range in RPM
N_rpm = np.linspace(120, 320, 200)
omega = N_rpm * (2 * np.pi / 60.0)

# (a) Watt Governor: h = g / omega^2
h_watt = g / (omega**2)
h_watt = np.clip(h_watt, 0.02, L)
r_watt = np.sqrt(np.maximum(0, L**2 - h_watt**2))

# (b) Porter Governor: h = ((m + M) * g) / (m * omega^2)
h_porter = ((m + M) * g) / (m * (omega**2))
h_porter = np.clip(h_porter, 0.02, L)
r_porter = np.sqrt(np.maximum(0, L**2 - h_porter**2))

# (c) Hartnell Governor (Spring loaded)
# r1 = 0.08m, r2 = 0.14m, a = 0.12m, b = 0.10m, spring stiffness s = 2500 N/m
r0 = 0.08
s_spring = 3200.0
a_arm = 0.12
b_arm = 0.10
# Centrifugal force Fc = m * omega^2 * r
# Equilibrium: 2 * (b/a) * Fc = F_spring + M*g = F_s0 + s*x + M*g
# Sleeve displacement x = (r - r0) * (b/a)
# r(omega) = (2 * (b/a) * m * omega^2 * r0 - (F_s0 + M*g)) ...
# Let's compute sleeve lift x vs RPM
r_hartnell = []
lift_hartnell = []
F_s0 = 400.0  # Initial spring force (N)

for w in omega:
    # Fc = m * w^2 * r
    # 2 * (b_arm/a_arm) * m * w^2 * r = F_s0 + s_spring * (r - r0)*(b_arm/a_arm) + M*g
    num = F_s0 + M*g - s_spring * r0 * (b_arm / a_arm)
    den = 2 * (b_arm / a_arm) * m * (w**2) - s_spring * (b_arm / a_arm)
    if den > 50:
        r_val = np.clip(num / den, 0.07, 0.18)
    else:
        r_val = 0.07
    x_lift = (r_val - r0) * (b_arm / a_arm) * 1000.0 # mm
    r_hartnell.append(r_val)
    lift_hartnell.append(np.clip(x_lift, 0, 45.0))

# --- Plot 1: Governor Height vs Speed ---
plt.figure(figsize=(8, 5), dpi=300)
plt.plot(N_rpm, h_watt * 1000, 'b-', label='Watt Governor (Gravity only)', lw=2)
plt.plot(N_rpm, h_porter * 1000, 'r--', label='Porter Governor (Loaded Sleeve M=15kg)', lw=2)
plt.axvline(x=200, color='gray', linestyle=':', label='Nominal Operating Speed (200 RPM)')
plt.title('Governor Height $h$ vs. Rotational Speed $N$', fontsize=12, fontweight='bold')
plt.xlabel('Engine Speed $N$ (RPM)', fontsize=11)
plt.ylabel('Equilibrium Height $h$ (mm)', fontsize=11)
plt.grid(True, alpha=0.3)
plt.legend(frameon=True, facecolor='white', framealpha=0.9)
plt.tight_layout()
plt.savefig(os.path.join(OUT_DIR, "height_vs_rpm.png"))
plt.close()

# --- Plot 2: Sensitivity Comparison (Controlling Force vs Radius) ---
# Controlling Force F_c = m * omega^2 * r
r_sweep = np.linspace(0.08, 0.20, 100)
w_nominal = 200 * (2 * np.pi / 60.0)

# Porter controlling force: F_c = (m + M) * g * (r / h) = (m + M) * g * (r / sqrt(L^2 - r^2))
h_geom = np.sqrt(L**2 - r_sweep**2)
F_porter = (m + M) * g * (r_sweep / h_geom)
F_watt = m * g * (r_sweep / h_geom)
F_hartnell = (F_s0 + s_spring * (r_sweep - r0) * (b_arm / a_arm) + M*g) * (a_arm / (2 * b_arm))

plt.figure(figsize=(8, 5), dpi=300)
plt.plot(r_sweep * 100, F_watt, 'g-.', label='Watt Governor', lw=2)
plt.plot(r_sweep * 100, F_porter, 'r--', label='Porter Governor (Enhanced Stability)', lw=2)
plt.plot(r_sweep * 100, F_hartnell, 'b-', label='Hartnell Governor (Spring Controlled)', lw=2)
plt.title('Controlling Force $F$ vs. Ball Radius $r$', fontsize=12, fontweight='bold')
plt.xlabel('Radius of Rotation $r$ (cm)', fontsize=11)
plt.ylabel('Controlling Force $F$ (N)', fontsize=11)
plt.grid(True, alpha=0.3)
plt.legend(frameon=True, facecolor='white', framealpha=0.9)
plt.tight_layout()
plt.savefig(os.path.join(OUT_DIR, "controlling_force.png"))
plt.close()

# --- Plot 3: Transient Response (Speed Disturbance Step Response) ---
# Second-order Governor Dynamics with Hydraulic/Fluid Dashpot Damping:
# J * d2(theta)/dt2 + C * d(theta)/dt + K * theta = Delta_Torque
def governor_step_response(y, t, zeta, omega_n):
    theta, dtheta_dt = y
    d2theta_dt2 = -2 * zeta * omega_n * dtheta_dt - (omega_n**2) * theta + (omega_n**2) * 1.0
    return [dtheta_dt, d2theta_dt2]

t_sim = np.linspace(0, 3.0, 500)
omega_n = 12.0 # Natural frequency rad/s

# Compare 3 damping ratios (Underdamped, Critically damped with dashpot, Overdamped)
sol_under = odeint(governor_step_response, [0, 0], t_sim, args=(0.25, omega_n))
sol_crit = odeint(governor_step_response, [0, 0], t_sim, args=(0.707, omega_n))
sol_over = odeint(governor_step_response, [0, 0], t_sim, args=(1.5, omega_n))

plt.figure(figsize=(8, 5), dpi=300)
plt.plot(t_sim, sol_under[:, 0], 'r--', label='Light Damping ($\zeta = 0.25$ - Hunting Oscillation)', lw=2)
plt.plot(t_sim, sol_crit[:, 0], 'b-', label='Hydraulic Dashpot ($\zeta = 0.707$ - Optimal Damped)', lw=2.5)
plt.plot(t_sim, sol_over[:, 0], 'g-.', label='High Viscosity ($\zeta = 1.50$ - Sluggish Response)', lw=2)
plt.axhline(y=1.0, color='black', linestyle=':', label='Steady State Target')
plt.title('Transient Sleeve Displacement Following 15% Load Step', fontsize=12, fontweight='bold')
plt.xlabel('Time (s)', fontsize=11)
plt.ylabel('Normalized Sleeve Displacement $x(t) / x_{ss}$', fontsize=11)
plt.grid(True, alpha=0.3)
plt.legend(loc='lower right', frameon=True, facecolor='white', framealpha=0.9)
plt.tight_layout()
plt.savefig(os.path.join(OUT_DIR, "step_response.png"))
plt.close()

print("[+] All governor simulation plots successfully generated in:", OUT_DIR)
