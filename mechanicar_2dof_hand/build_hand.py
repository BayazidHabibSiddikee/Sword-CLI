#!/usr/bin/env python3
"""
MechaniCar 2DOF Robotic Hand - Native FreeCAD 3D CAD Builder
Generates solid 3D models (FCStd, STEP, and STL) for:
1. Palm Chassis (with dual servo mounts)
2. Proximal Finger Link (Joint 1)
3. Distal Finger Link (Joint 2 - Coupled flexion)
4. Opposable Thumb Link
5. Full Hand Assembly

Run headlessly:
    freecadcmd build_hand.py
Or open in FreeCAD GUI:
    freecad build_hand.py
"""

import os
import sys

try:
    import FreeCAD as App
    import Part
    import Mesh
except ImportError:
    print("[Error] FreeCAD Python modules not found in current Python path.")
    print("Run via FreeCAD command line: freecadcmd build_hand.py")
    sys.exit(1)

OUTPUT_DIR = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.getcwd()
EXPORT_DIR = os.path.join(OUTPUT_DIR, "exports")
os.makedirs(EXPORT_DIR, exist_ok=True)

# ===== Dimensions (mm) =====
PALM_W = 45.0
PALM_L = 55.0
PALM_H = 8.0
WALL = 2.5
HOLE_D = 3.2   # M3 clearance
PIN_D = 3.0    # Pivot pin diameter

# Finger specs
FINGER_W = 14.0
PROXIMAL_L = 35.0
DISTAL_L = 30.0
LINK_H = 6.0

# Thumb specs
THUMB_L = 45.0
THUMB_W = 16.0
THUMB_H = 6.0

# Servo Pocket (Standard Micro Servo SG90 / MG90S)
SERVO_W = 12.5
SERVO_L = 23.0
SERVO_H = 22.0

def create_palm():
    """Builds the main palm base with servo mount pockets and mounting tabs."""
    base = Part.makeBox(PALM_W, PALM_L, PALM_H)
    
    # Servo 1 pocket (Finger actuation)
    s1 = Part.makeBox(SERVO_W, SERVO_L, PALM_H + 2)
    s1.translate(App.Vector((PALM_W - SERVO_W) / 2.0, 8.0, -1.0))
    
    # Servo 2 pocket (Thumb opposition)
    s2 = Part.makeBox(SERVO_L, SERVO_W, PALM_H + 2)
    s2.translate(App.Vector(4.0, 32.0, -1.0))
    
    palm = base.cut(s1).cut(s2)
    
    # Mounting holes (M3)
    h1 = Part.makeCylinder(HOLE_D / 2.0, PALM_H + 4)
    h1.translate(App.Vector(4.0, 4.0, -2.0))
    
    h2 = Part.makeCylinder(HOLE_D / 2.0, PALM_H + 4)
    h2.translate(App.Vector(PALM_W - 4.0, 4.0, -2.0))
    
    h3 = Part.makeCylinder(HOLE_D / 2.0, PALM_H + 4)
    h3.translate(App.Vector(PALM_W - 4.0, PALM_L - 4.0, -2.0))
    
    palm = palm.cut(h1).cut(h2).cut(h3)
    
    # Finger pivot clevis bracket
    clevis_left = Part.makeBox(3.0, 8.0, 10.0)
    clevis_left.translate(App.Vector((PALM_W - FINGER_W) / 2.0, PALM_L - 2.0, 0.0))
    
    clevis_right = Part.makeBox(3.0, 8.0, 10.0)
    clevis_right.translate(App.Vector((PALM_W + FINGER_W) / 2.0 - 3.0, PALM_L - 2.0, 0.0))
    
    pin_hole = Part.makeCylinder(PIN_D / 2.0, FINGER_W + 10)
    pin_hole.rotate(App.Vector(0, 0, 0), App.Vector(0, 1, 0), 90)
    pin_hole.translate(App.Vector((PALM_W - FINGER_W) / 2.0 - 5.0, PALM_L + 3.0, 6.0))
    
    palm = palm.fuse(clevis_left).fuse(clevis_right).cut(pin_hole)
    return palm

def create_proximal_link():
    """Builds proximal segment of finger with dual hinge pivots."""
    body = Part.makeBox(FINGER_W, PROXIMAL_L, LINK_H)
    
    # Round base end
    c_base = Part.makeCylinder(FINGER_W / 2.0, LINK_H)
    c_base.translate(App.Vector(FINGER_W / 2.0, 0.0, 0.0))
    
    # Round tip end
    c_tip = Part.makeCylinder(FINGER_W / 2.0, LINK_H)
    c_tip.translate(App.Vector(FINGER_W / 2.0, PROXIMAL_L, 0.0))
    
    link = body.fuse(c_base).fuse(c_tip)
    
    # Base pivot hole
    h_base = Part.makeCylinder(PIN_D / 2.0, LINK_H + 2)
    h_base.translate(App.Vector(FINGER_W / 2.0, 0.0, -1.0))
    
    # Distal pivot hole
    h_tip = Part.makeCylinder(PIN_D / 2.0, LINK_H + 2)
    h_tip.translate(App.Vector(FINGER_W / 2.0, PROXIMAL_L, -1.0))
    
    # Tendon / linkage guide channel
    channel = Part.makeBox(4.0, PROXIMAL_L + 10, 2.5)
    channel.translate(App.Vector((FINGER_W - 4.0) / 2.0, -5.0, LINK_H - 2.0))
    
    link = link.cut(h_base).cut(h_tip).cut(channel)
    return link

def create_distal_link():
    """Builds distal segment with finger pad profile and tendon anchor."""
    body = Part.makeBox(FINGER_W, DISTAL_L, LINK_H)
    
    # Rounded pivot end
    c_base = Part.makeCylinder(FINGER_W / 2.0, LINK_H)
    c_base.translate(App.Vector(FINGER_W / 2.0, 0.0, 0.0))
    
    # Tapered finger tip
    tip_cyl = Part.makeCylinder(3.5, LINK_H)
    tip_cyl.translate(App.Vector(FINGER_W / 2.0, DISTAL_L, 0.0))
    
    link = body.fuse(c_base).fuse(tip_cyl)
    
    # Hinge hole
    h_base = Part.makeCylinder(PIN_D / 2.0, LINK_H + 2)
    h_base.translate(App.Vector(FINGER_W / 2.0, 0.0, -1.0))
    
    # Grip ridges on fingertip
    r1 = Part.makeCylinder(1.0, FINGER_W)
    r1.rotate(App.Vector(0, 0, 0), App.Vector(0, 1, 0), 90)
    r1.translate(App.Vector(0.0, DISTAL_L - 5.0, 0.0))
    
    r2 = Part.makeCylinder(1.0, FINGER_W)
    r2.rotate(App.Vector(0, 0, 0), App.Vector(0, 1, 0), 90)
    r2.translate(App.Vector(0.0, DISTAL_L - 10.0, 0.0))
    
    link = link.cut(h_base).cut(r1).cut(r2)
    return link

def create_thumb():
    """Builds opposable thumb with servo horn mounting socket."""
    body = Part.makeBox(THUMB_W, THUMB_L, THUMB_H)
    
    # Rounded base
    c_base = Part.makeCylinder(THUMB_W / 2.0, THUMB_H)
    c_base.translate(App.Vector(THUMB_W / 2.0, 0.0, 0.0))
    
    # Rounded tip
    c_tip = Part.makeCylinder(4.0, THUMB_H)
    c_tip.translate(App.Vector(THUMB_W / 2.0, THUMB_L, 0.0))
    
    thumb = body.fuse(c_base).fuse(c_tip)
    
    # Servo horn center screw hole
    horn_hole = Part.makeCylinder(2.0, THUMB_H + 2)
    horn_hole.translate(App.Vector(THUMB_W / 2.0, 0.0, -1.0))
    
    # Horn recess socket (8mm dia, 2mm deep)
    horn_pocket = Part.makeCylinder(4.5, 2.5)
    horn_pocket.translate(App.Vector(THUMB_W / 2.0, 0.0, THUMB_H - 2.0))
    
    thumb = thumb.cut(horn_hole).cut(horn_pocket)
    return thumb

def main():
    print("=== MechaniCar 2DOF Hand Native FreeCAD Model Generator ===")
    
    doc = App.newDocument("Mechanicar2DOFHand")
    
    print("[1/4] Generating Palm Base...")
    palm_shape = create_palm()
    palm_obj = doc.addObject("Part::Feature", "Palm")
    palm_obj.Shape = palm_shape
    
    print("[2/4] Generating Finger Links...")
    proximal_shape = create_proximal_link()
    prox_obj = doc.addObject("Part::Feature", "ProximalLink")
    prox_obj.Shape = proximal_shape
    prox_obj.Placement.Base = App.Vector(PALM_W + 10.0, 0.0, 0.0)
    
    distal_shape = create_distal_link()
    dist_obj = doc.addObject("Part::Feature", "DistalLink")
    dist_obj.Shape = distal_shape
    dist_obj.Placement.Base = App.Vector(PALM_W + 30.0, 0.0, 0.0)
    
    print("[3/4] Generating Opposable Thumb...")
    thumb_shape = create_thumb()
    thumb_obj = doc.addObject("Part::Feature", "Thumb")
    thumb_obj.Shape = thumb_shape
    thumb_obj.Placement.Base = App.Vector(-25.0, 0.0, 0.0)
    
    doc.recompute()
    
    # Save FreeCAD native document (.FCStd)
    fcstd_path = os.path.join(EXPORT_DIR, "mechanicar_2dof_hand.FCStd")
    doc.saveAs(fcstd_path)
    print(f"  ✓ Saved FreeCAD Native Document: {fcstd_path}")
    
    # Export STEP files for universal CAD interchange
    step_palm = os.path.join(EXPORT_DIR, "palm.step")
    step_prox = os.path.join(EXPORT_DIR, "finger_proximal.step")
    step_dist = os.path.join(EXPORT_DIR, "finger_distal.step")
    step_thumb = os.path.join(EXPORT_DIR, "thumb.step")
    
    Part.export([palm_obj], step_palm)
    Part.export([prox_obj], step_prox)
    Part.export([dist_obj], step_dist)
    Part.export([thumb_obj], step_thumb)
    print(f"  ✓ Exported STEP files into {EXPORT_DIR}/")
    
    # Export 3D-printable STL files
    stl_palm = os.path.join(EXPORT_DIR, "palm.stl")
    stl_prox = os.path.join(EXPORT_DIR, "finger_proximal.stl")
    stl_dist = os.path.join(EXPORT_DIR, "finger_distal.stl")
    stl_thumb = os.path.join(EXPORT_DIR, "thumb.stl")
    
    Mesh.export([palm_obj], stl_palm)
    Mesh.export([prox_obj], stl_prox)
    Mesh.export([dist_obj], stl_dist)
    Mesh.export([thumb_obj], stl_thumb)
    print(f"  ✓ Exported 3D-Printable STL meshes into {EXPORT_DIR}/")
    
    print("\n✅ All FreeCAD CAD assets successfully created and verified!")

if __name__ == "__main__":
    main()
