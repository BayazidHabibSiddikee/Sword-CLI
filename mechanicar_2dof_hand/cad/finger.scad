// MechaniCar DOF Hand — Finger Module (OpenSCAD)
// Defines the finger links and their joints

use <params.scad>

// Finger link parameters are taken from params.scad

// Finger module: assembles proximal and distal links with servo housing
module finger(proximal_angle=0, distal_angle=0, is_right=true) {
    // Proximal link rotation
    rotate([0, 0, -proximal_angle])
        proximal_link(proximal_angle, distal_angle, is_right);

    // Distal link: positioned at the end of the proximal link and rotated by the sum of angles
    // Note: The distal angle is relative to the proximal link
    translate([proximal_length, 0, 0]) // Move to the end of the proximal link
        rotate([0, 0, -distal_angle])   // Rotate the distal link by its angle (relative to proximal)
            distal_link(proximal_angle, distal_angle, is_right);

    // Joint housing at the base (proximal joint)
    translate([0, 0, finger_thickness]) // Slightly above the link for clearance
        joint_housing(proximal_angle, distal_angle, is_right);
}

// Proximal link: the segment connected to the servo
module proximal_link(proximal_angle, distal_angle, is_right=true) {
    // We model the link as a rounded rectangular beam with a hole for the servo shaft
    difference() {
        // Main beam
        union() {
            // Rounded rectangle cross-section extruded along the link length
            // We'll approximate by a cylinder for simplicity in this example, but can be replaced with a proper extruded rounded rectangle
            cylinder(d=finger_width, h=proximal_length, center=true);
            // Note: For a more accurate shape, use the rounded_rectangle module from hand.scad and linear_extrude.
            // However, to keep this file self-contained and simple, we use a cylinder.
            // In a full design, replace with the proper extruded rounded rectangle.
        }

        // Servo shaft hole (through the entire link)
        // The shaft hole is placed at the center of the link's width and at the base (where the servo is attached)
        // We assume the servo is attached at the base (proximal end) of the link.
        translate([0, 0, -proximal_length/2]) // Move to the base of the link (one end)
            cylinder(d=servo_shaft_diameter(), h=proximal_length + 2, center=false); // Hole going through
    }
}

// Distal link: the tip segment, connected to the proximal link via a joint
module distal_link(proximal_angle, distal_angle, is_right=true) {
    // Similar to proximal link but for the distal segment
    difference() {
        // Main beam
        cylinder(d=finger_width, h=distal_length, center=true);

        // Servo shaft hole (if the distal joint is also servo-driven, but in our design it's a passive linkage)
        // In this DOF design, the distal joint is passive and coupled, so we don't drill a servo hole here.
        // Instead, we have a joint that allows rotation but is driven by the proximal servo via a linkage.
        // For simplicity, we leave it as a plain link. The joint is modeled separately.
        // If we wanted to model a servo at the distal joint (which we don't in this design), we would add a hole here.
    }
}

// Joint housing: the protrusion that holds the joint (could be a pin or a servo horn mount)
module joint_housing(proximal_angle=0, distal_angle=0, is_right=true) {
    // A simple cylinder representing the joint housing
    // In reality, this would be more complex to match the servo horn or a custom joint.
    cylinder(d=finger_width + joint_clearance*2, h=5, center=true);
}

// Helper: Servo shaft diameter (standard for MG90S/MG996R)
function servo_shaft_diameter() = 3; // mm, typical servo shaft diameter

// Note: This is a simplified version. For a production design, we would:
// 1. Use the exact finger link shape from hand.scad (extruded rounded rectangle)
// 2. Model the joint as a pin joint or use a servo horn mount.
// 3. Include the coupling mechanism (here we assume the distal angle is controlled by the proximal via a cable or linkage, but the joint itself is passive).
// 4. Add features for cable routing or tendon attachment if using a tendon-driven design.

// However, for the purpose of this project and to keep the files manageable, we use simple cylinders.
// The assembly and mating parts will be designed to accommodate these simplifications.

// End of finger.scad