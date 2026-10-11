// MechaniCar DOF Hand — Thumb Module (OpenSCAD)
// Defines the thumb link and its joint

use <params.scad>

module thumb(open_angle=0) {
    // The thumb is a single link attached to the palm via a rotation joint.
    // It rotates around its base to oppose the finger.
    rotate([0, 0, -open_angle]) {
        // Thumb link
        translate([thumb_length/2, 0, 0]) {
            // Simple rectangle cross-section (could be extruded rounded rectangle)
            cylinder(d=thumb_width, h=thumb_length, center=true);
        }
    }
    // Joint housing at the base (simple cylinder)
    translate([0, 0, finger_thickness/2])
        cylinder(d=thumb_width + joint_clearance*2, h=5, center=true);
}

// End of thumb.scad