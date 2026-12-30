---
name: engineering-electrical-systems
description: Analyze circuits, power electronics, electrical constraints, and supplied KiCad projects with explicit assumptions, units, tolerances, and evidence.
---

# Electrical Systems and Power Engineering

Use this skill for circuit calculations, component selection checks, power-electronics reasoning, cable or supply constraints, and review of user-supplied KiCad projects.

## Workflow

1. Identify the circuit or system, topology, operating mode, source limits, load, component values, tolerances, and environmental constraints. Ask for missing values when they affect the result.
2. State the model before calculating. Distinguish DC, RMS, peak, transient, and average quantities. Do not treat an ideal model as a measured result.
3. Show the equation, substituted values, unit conversions, result, and a dimensional check. For a basic resistive path, useful checks include `V = I R`, `P = V I`, and `P = V²/R`; use the topology and device model that actually apply.
4. Check worst-case input, load, tolerance, thermal, and component-rating limits. State margins and assumptions instead of silently rounding to a convenient part.
5. For power converters, identify switching frequency, duty-cycle assumptions, topology, ripple target, losses, and relevant datasheet limits. Use a datasheet or supplied measurements for device-specific claims.
6. For KiCad review, cite the supplied project file and the visible schematic, footprint, or rule evidence. Do not claim ERC/DRC, fabrication, or simulation passed unless that tool actually ran and its result is available.

## Output

Give the result with units, a short calculation trail, limiting assumptions, and the next measurement or source needed to confirm uncertain inputs. Flag hazardous voltage or stored-energy concerns at a high level. Do not provide live-work instructions or claim a physical system is safe from a paper calculation alone.
