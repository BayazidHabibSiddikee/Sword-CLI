---
name: mechatronics-robotics-engineering-suite
description: Complete Mechatronics, Electrical, Control Systems, Embedded Firmware, and Robotics Engineering suite. Includes runnable Python calculators for PID/second-order step response, Buck/Boost power converters, and Denavit-Hartenberg (DH) forward kinematics, plus KiCad/FreeCAD/ROS2 verification checklists.
---

# Mechatronics & Robotics Engineering Suite

End-to-end engineering toolkit covering **Control Systems, Power Electronics, Embedded Firmware (STM32/ESP32), Robotics Kinematics, Analog/Digital Circuits, and Engineering Math**.

## Included Calculators (`scripts/`)
1. **Control Systems (`scripts/pid_check.py`)**: Computes closed-loop damping ratio ($\zeta$), natural frequency ($\omega_n$), overshoot %, and settling time for 2nd-order + PID systems.
2. **Power Electronics (`scripts/buck_boost_calc.py`)**: Sizes duty cycle ($D$), minimum inductance ($L_{min}$), and output capacitance ($C_{out}$) for Buck, Boost, and Buck-Boost DC-DC converters.
3. **Robotics Kinematics (`scripts/dh_fk.py`)**: Computes 4×4 homogeneous transformation matrices and end-effector $(x, y, z)$ pose from standard Denavit-Hartenberg (DH) parameters.

## Engineering Workflows
- **Electrical & PCB**: Verify rail voltages (24V/12V/5V/3.3V), MOSFET $R_{DS(on)}$ thermal dissipation, flyback diodes on inductive loads, and KiCad ERC/DRC before fab.
- **Embedded (STM32/ESP32)**: Configure hardware timers for PWM, interrupt-safe ring buffers for UART/encoders, and watchdog timers for safety-critical loops.
- **Mechanical & Robotics**: Validate DH link frames, URDF joint limits, and 3D-printing clearances (0.2–0.4 mm) before manufacturing.
