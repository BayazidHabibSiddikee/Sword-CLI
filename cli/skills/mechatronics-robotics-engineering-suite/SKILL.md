---
name: mechatronics-robotics-engineering-suite
description: Complete Mechatronics, Electrical, Control Systems, Embedded Firmware, and Robotics Engineering suite. Includes runnable Python calculators for PID/second-order step response, Buck/Boost power converters, and Denavit-Hartenberg (DH) forward kinematics, plus KiCad/FreeCAD/ROS2 verification checklists.
---

# Mechatronics & Robotics Engineering Suite

End-to-end engineering toolkit covering **Control Systems, Power Electronics, Embedded Firmware (STM32/ESP32), Robotics Kinematics, Analog/Digital Circuits, and Engineering Math**.

## Included Calculators (`scripts/`)
1. **Control Systems (`scripts/pid_check.py`)**: Given natural frequency and damping ratio, estimates unit-step overshoot and the approximate 2% settling time for an underdamped canonical second-order system without zeros. It does not derive PID gains or model arbitrary closed-loop systems. The settling formula is a rule of thumb, not a guaranteed bound.
2. **Power Electronics (`scripts/buck_boost_calc.py`)**: Estimates ideal duty cycle and inductance for buck or boost converters at 30% peak-to-peak inductor-current ripple under continuous conduction. It does not size capacitors or model converter losses.
3. **Robotics Kinematics (`scripts/dh_fk.py`)**: Computes 4×4 homogeneous transformation matrices and end-effector $(x, y, z)$ pose from standard Denavit-Hartenberg (DH) parameters.

Run the calculators with Python 3 from the skill directory returned by the loader:

```sh
python3 "$SKILL_DIR/scripts/pid_check.py" --wn 10 --zeta 0.5
python3 "$SKILL_DIR/scripts/buck_boost_calc.py" --mode boost --vin 5 --vout 10 --iout 1 --fsw 100000
python3 "$SKILL_DIR/scripts/dh_fk.py" --joints '[[90,0,1,0],[0,0,1,0]]'
```

The DH calculator uses degrees for angles and keeps distance units consistent
with the input. Set `SKILL_DIR` to the directory returned by the skill loader.

## Engineering Workflows
- **Electrical & PCB**: Verify rail voltages (24V/12V/5V/3.3V), MOSFET $R_{DS(on)}$ thermal dissipation, flyback diodes on inductive loads, and KiCad ERC/DRC before fab.
- **Embedded (STM32/ESP32)**: Configure hardware timers for PWM, interrupt-safe ring buffers for UART/encoders, and watchdog timers for safety-critical loops.
- **Mechanical & Robotics**: Validate DH link frames, URDF joint limits, and 3D-printing clearances (0.2–0.4 mm) before manufacturing.
