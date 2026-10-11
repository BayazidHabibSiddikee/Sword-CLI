#!/usr/bin/env python3
"""
Headless FreeCAD Model Generator for a Porter / Hartnell Centrifugal Governor Assembly.
Generates:
1. Spindle shaft
2. Sliding sleeve with collar & link pivots
3. Upper arms and Lower links
4. Flyball masses (spherical inertia weights)
Exports .step, .stl, and .FCStd
"""

import os
import sys

try:
    import FreeCAD as App
    import Part
    import Mesh
except ImportError:
    print("[Error] FreeCAD Python modules not found.")
    sys.exit(1)

OUTPUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cad")
os.makedirs(OUTPUT_DIR, exist_ok=True)

doc = App.newDocument("CentrifugalGovernor")

# Dimensions (mm)
SPINDLE_R = 10.0
SPINDLE_H = 280.0

SLEEVE_OD = 18.0
SLEEVE_ID = 10.2
SLEEVE_H = 45.0
COLLAR_OD = 32.0
COLLAR_H = 10.0

BALL_R = 25.0
ARM_W = 8.0
ARM_THICK = 5.0
ARM_L = 120.0

# 1. Main Spindle Shaft
spindle = Part.makeCylinder(SPINDLE_R, SPINDLE_H, App.Vector(0, 0, 0), App.Vector(0, 0, 1))
spindle_obj = doc.addObject("Part::Feature", "SpindleShaft")
spindle_obj.Shape = spindle

# 2. Sliding Sleeve (located at z = 60mm)
sleeve_outer = Part.makeCylinder(SLEEVE_OD, SLEEVE_H, App.Vector(0, 0, 60), App.Vector(0, 0, 1))
sleeve_inner = Part.makeCylinder(SLEEVE_ID, SLEEVE_H + 2, App.Vector(0, 0, 59), App.Vector(0, 0, 1))
sleeve_body = sleeve_outer.cut(sleeve_inner)

collar = Part.makeCylinder(COLLAR_OD, COLLAR_H, App.Vector(0, 0, 75), App.Vector(0, 0, 1))
collar_inner = Part.makeCylinder(SLEEVE_ID, COLLAR_H + 2, App.Vector(0, 0, 74), App.Vector(0, 0, 1))
collar_ring = collar.cut(collar_inner)
sleeve_total = sleeve_body.fuse(collar_ring)

sleeve_obj = doc.addObject("Part::Feature", "SlidingSleeve")
sleeve_obj.Shape = sleeve_total

# 3. Flyball Masses (Pair opposite at r = 85mm, z = 160mm)
ball1 = Part.makeSphere(BALL_R, App.Vector(85, 0, 160))
ball2 = Part.makeSphere(BALL_R, App.Vector(-85, 0, 160))
balls = ball1.fuse(ball2)

balls_obj = doc.addObject("Part::Feature", "FlyballMasses")
balls_obj.Shape = balls

# 4. Upper Link Arms (Pivot at top z = 240mm to Balls at r = 85mm, z = 160mm)
# Approximated link cylinders for assembly representation
arm1 = Part.makeCylinder(4.0, 105.0, App.Vector(0, 0, 240), App.Vector(85, 0, -80))
arm2 = Part.makeCylinder(4.0, 105.0, App.Vector(0, 0, 240), App.Vector(-85, 0, -80))
# Lower links (from balls to sleeve at z = 95mm)
arm3 = Part.makeCylinder(4.0, 95.0, App.Vector(85, 0, 160), App.Vector(-67, 0, -65))
arm4 = Part.makeCylinder(4.0, 95.0, App.Vector(-85, 0, 160), App.Vector(67, 0, -65))

links = arm1.fuse(arm2).fuse(arm3).fuse(arm4)
links_obj = doc.addObject("Part::Feature", "LinkageMechanism")
links_obj.Shape = links

# Combine into single assembly shape
assembly = spindle.fuse(sleeve_total).fuse(balls).fuse(links)
assembly_obj = doc.addObject("Part::Feature", "GovernorAssembly")
assembly_obj.Shape = assembly

doc.recompute()

# Export STEP, STL, and FCStd
step_path = os.path.join(OUTPUT_DIR, "centrifugal_governor.step")
stl_path = os.path.join(OUTPUT_DIR, "centrifugal_governor.stl")
fcstd_path = os.path.join(OUTPUT_DIR, "centrifugal_governor.FCStd")

Part.export([assembly_obj], step_path)
Mesh.export([assembly_obj], stl_path)
doc.saveAs(fcstd_path)

print(f"[+] Headless FreeCAD Governor Export Complete:")
print(f"    - STEP:  {step_path}")
print(f"    - STL:   {stl_path}")
print(f"    - FCStd: {fcstd_path}")
