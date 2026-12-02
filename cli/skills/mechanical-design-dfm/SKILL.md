---
name: mechanical-design-dfm
description: Design manufacturable mechanical parts and assemblies with proper DFMA, GD&T, 3D-printing/CNC tolerances, fastener clearances, and CAD verification workflows.
---

# Mechanical Design & DFM

Produce mechanical designs that assemble cleanly on the first prototype and transition smoothly to manufacturing.

## Core Checks
1. **Fits & Clearances:**
   - **FDM 3D Printing:** `0.2–0.3 mm` radial clearance for sliding fits, `0.15 mm` for press fits, `>= 1.2 mm` wall thickness, avoid unsupported overhangs `> 45 deg`.
   - **CNC Machining:** Add internal corner radii (`>= tool radius`), avoid deep narrow pockets (`depth <= 4x diameter`), minimize setups.
2. **Fasteners & Hardware:** Use standard metric/imperial hardware (e.g., M3/M4/M5 socket head cap screws), include proper clearance holes (`M3 -> 3.4 mm`), counterbores, and heat-set insert bosses.
3. **GD&T & Datum Strategy:** Define primary, secondary, and tertiary datums from functional mating surfaces—never dimension from arbitrary edges.
4. **Material & Load Path:** Match material to environment (PLA/PETG/ASA/Nylon/6061-T6/304SS), fillet stress concentrations, and verify safety factors under peak load.
5. **Export & Verification:** Export watertight `STEP` (for CAD/CAM) and `STL/3MF` (for slicing), and inspect cross-sections for interference before release.
