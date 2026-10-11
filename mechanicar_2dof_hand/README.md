# MechaniCar 2DOF Hand

A compact, 3D-printable 2-degree-of-freedom robotic hand designed for robotics research, education, and hobbyist projects.

## Overview

- **DOF**: 2 (finger flexion/extension + thumb opposition)
- **Actuation**: 2x standard hobby servos (SG90 / MG90S / MG996R compatible)
- **Grip force**: ~3-5N (with MG996R)
- **Weight**: ~85g (printed in PLA, without servos)
- **Print time**: ~4 hours (0.2mm layer, 20% infill)
- **License**: MIT / CC-BY-SA 4.0

## Quick Start

```bash
# 1. Print parts (see manufacturing/)
# 2. Assemble (see assembly/)
# 3. Wire electronics (see electronics/)
# 4. Upload firmware (see firmware/)
```

## Repository Structure

```
mechanicar_2dof_hand/
├── cad/                    # Source CAD files (OpenSCAD + STEP)
├── manufacturing/          # STL files oriented for printing
├── assembly/               # Assembly instructions + BOM
├── electronics/            # Wiring diagrams, PCB design
├── firmware/               # Arduino/ESP32 control code
├── kinematics/             # Forward/inverse kinematics
├── docs/                   # Design rationale, calculations
└── examples/               # Demo applications
```

## Design Specifications

| Parameter | Value |
|-----------|-------|
| Finger stroke | 0-45mm (tip travel) |
| Thumb rotation | 0-90° |
| Max object diameter | 55mm |
| Min object diameter | 8mm |
| Servo voltage | 4.8-6V (5V nominal) |
| Current (stall, 2x MG996R) | ~2.5A peak |
| Control interface | PWM (50Hz) or serial |

## Bill of Materials

| Qty | Part | Spec | Est. Cost |
|-----|------|------|-----------|
| 2 | Servo | MG996R (metal gear) or SG90 | $8-15 |
| 1 | Microcontroller | ESP32 DevKit / Arduino Nano | $5-10 |
| 1 | Voltage regulator | 5V 3A UBEC or buck converter | $3 |
| 1 | Battery | 2S LiPo 300mAh+ or 4x AA | $5-10 |
| 4 | M3×12mm socket head | Stainless steel | $1 |
| 4 | M3×8mm socket head | Stainless steel | $1 |
| 4 | M3 hex nuts | | $0.50 |
| 4 | M2×6mm self-tapping | For servo horns | $0.50 |
| 1 | M3×20mm + nut | Thumb pivot | $0.20 |
| — | Filament | PLA/PETG, ~30g | $1 |

**Total: ~$25-45**

## Kinematics

```
Frame 0: Base (palm)
Frame 1: Finger proximal joint (servo 1)
Frame 2: Finger distal joint (coupled)
Frame 3: Thumb base (servo 2)
Frame 4: Thumb tip
```

### Forward Kinematics
```
Finger tip position:
  x_f = L1·cos(θ1) + L2·cos(θ1 + θ2)
  y_f = L1·sin(θ1) + L2·sin(θ1 + θ2)

Thumb tip position:
  x_t = L3·cos(θ3)
  y_t = L3·sin(θ3)
```

Where θ2 = k·θ1 (coupled joint, k ≈ 0.67)

### Inverse Kinematics
See `kinematics/ik_solver.py` for numerical solver.

## Printing Guidelines

- **Material**: PLA (easy), PETG (stronger), ASA (outdoor)
- **Layer height**: 0.2mm (0.15mm for gear teeth)
- **Infill**: 20% gyroid (functional parts), 10% (covers)
- **Supports**: Only for `thumb_base.stl` and `palm.stl`
- **Orientation**: See `manufacturing/placement_guide.png`

## Control

### PWM (Direct Servo)
```cpp
// Arduino example
#include <Servo.h>
Servo finger, thumb;
finger.attach(9);  // D9
thumb.attach(10);  // D10

void setGrip(float finger_pos, float thumb_pos) {
  finger.write(map(finger_pos, 0, 1, 0, 180));
  thumb.write(map(thumb_pos, 0, 1, 0, 90));
}
```

### Serial Protocol (ESP32 firmware)
```
Command:  G<finger_0-255>,<thumb_0-255>\n
Response: OK\n  or  ERR:<code>\n

Example:  G200,128\n  →  ~78% finger closed, 50% thumb opposed
```

## Applications

- Robot arm end-effector
- Prosthetic research platform
- Educational robotics
- Pick-and-place automation
- Human-robot interaction studies

## Customization

Key parameters in `cad/params.scad`:
```openscad
// Finger geometry
finger_length = 65;      // mm, tip to base
finger_width  = 14;      // mm
linkage_ratio = 0.67;    // distal/proximal coupling

// Thumb geometry
thumb_length = 45;       // mm
thumb_offset = 22;       // mm from palm center

// Servo mounting
servo_type = "MG996R";   // "SG90" | "MG90S" | "MG996R"
```

## FreeCAD Native Workflow & 3D Assets

All 3D CAD assets are natively built with FreeCAD Python (`Part` and `Mesh` modules) and exported into `exports/`:

- **FreeCAD Document**: `exports/mechanicar_2dof_hand.FCStd`
- **STEP Solids**: `exports/palm.step`, `exports/finger_proximal.step`, `exports/finger_distal.step`, `exports/thumb.step`
- **3D Printable STLs**: `exports/palm.stl`, `exports/finger_proximal.stl`, `exports/finger_distal.stl`, `exports/thumb.stl`

### Re-building Models Headlessly:
```bash
freecadcmd -c "exec(open('build_hand.py').read())"
```

### Opening in FreeCAD GUI:
```bash
freecad exports/mechanicar_2dof_hand.FCStd
```

## License

Hardware: CERN-OHL-S-2.0 / CC-BY-SA 4.0
Software: MIT
Documentation: CC-BY-4.0

---

*Designed for the MechaniCar project. Contributions welcome!*