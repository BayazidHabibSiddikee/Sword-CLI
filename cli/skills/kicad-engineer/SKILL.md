---
name: kicad-engineer
description: >-
  Automates KiCad electronics engineering workflows: schematic verification, DRC & ERC checks,
  direct S-expression parsing/modification of .kicad_sch and .kicad_pcb, fabrication output generation
  (Gerbers, drills, pick-and-place, STEP 3D models), and Bill of Materials (BOM) management.
---

# KiCad AI Engineering Copilot

This skill transforms the agent into an autonomous Hardware & Electronics Design Engineer equipped with KiCad CLI and scripting tools.

## Key Capabilities

1. **Schematic & PCB Verification**:
   - Run Electrical Rules Check (ERC) headlessly on `.kicad_sch`.
   - Run Design Rules Check (DRC) headlessly on `.kicad_pcb` with structured JSON reporting.
2. **Fabrication Generation**:
   - Automated export of Gerbers, Excellon drill files, and Pick-and-Place component positioning (`.pos` / CSV) ready for JLCPCB, PCBWay, etc.
   - 3D STEP mechanical model generation for enclosure CAD fitting.
3. **Bill of Materials (BOM)**:
   - Automated component aggregation, footprint auditing, and CSV BOM generation.
4. **Direct File Manipulation**:
   - KiCad files (`.kicad_sch`, `.kicad_pcb`, `.kicad_pro`) use human-readable S-Expressions.
   - The agent can inspect netlists, trace connections, adjust footprint properties, and verify layout geometries directly.

---

## Quick Reference CLI Helper

A dedicated automation helper is installed at:
`~/.gemini/config/skills/kicad-engineer/scripts/kicad_helper.py`

### Common Workflows

#### 1. Check PCB for DRC Violations
```bash
python3 ~/.gemini/config/skills/kicad-engineer/scripts/kicad_helper.py drc <board>.kicad_pcb
```

#### 2. Check Schematic for ERC Violations
```bash
python3 ~/.gemini/config/skills/kicad-engineer/scripts/kicad_helper.py erc <schematic>.kicad_sch
```

#### 3. Export Full Fabrication Package (Gerbers, Drills, PnP, STEP)
```bash
python3 ~/.gemini/config/skills/kicad-engineer/scripts/kicad_helper.py fab <board>.kicad_pcb -o ./fabrication/
```

#### 4. Export Bill of Materials (BOM)
```bash
python3 ~/.gemini/config/skills/kicad-engineer/scripts/kicad_helper.py bom <schematic>.kicad_sch -o ./bom.csv
```

---

## Native `kicad-cli` Commands

The native command-line interface is available globally as `kicad-cli`:

- `kicad-cli sch export bom <file.kicad_sch>`: Export schematic BOM.
- `kicad-cli sch export pdf <file.kicad_sch>`: Export schematic to PDF.
- `kicad-cli pcb export gerbers <file.kicad_pcb>`: Generate Gerber plots.
- `kicad-cli pcb export drill <file.kicad_pcb>`: Generate drill files.
- `kicad-cli pcb export step <file.kicad_pcb>`: Export 3D STEP solid model.
- `kicad-cli pcb export pos --format csv <file.kicad_pcb>`: Export pick-and-place component coordinates.
- `kicad-cli pcb drc --format json <file.kicad_pcb>`: Run design rule check.

---

## Industrial Electrical Systems, Wire Harnesses & Cable Assemblies (`references/asr_electrical_systems.md`)

Merged with industrial manufacturing standards from ASR Industries (`IS694`, `IS9968-P1`, `HRFR`, `FRLS`, `AVSS`, `BIS`, `IATF 16949:2016`):

- **Wire Harnesses**: EV high-voltage, BMS, SOC, EV Charging, 2W/3W/4W Automotive, Battery, Inverter, Solar, and Home Appliance harnesses.
- **Power Cords & Cables**: `2-Pin 6A`, `3-Pin 6A`, `3-Pin 16A` molded cords; automotive (`AVSS`), multi-core, battery, motor winding, and spiral cables.
- **Moulding & Sealing**: Plastic battery covers/cell separators/IoT enclosures and `NR`/`EPDM`/`Silicone` gaskets, O-rings, and cell stoppers.
- **System Verification**: Cross-check PCB header pinouts against wire harness continuity boards, terminal crimping specs, and heat-shrink/strain-relief tolerances.
