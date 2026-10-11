// MechaniCar DOF Hand — Palm Module (OpenSCAD)

use <params.scad>

module palm() {
    // Main palm platform
    translate([0, 0, -finger_thickness/2]) {
        cube([palm_length, palm_width, finger_thickness], center=false);
    }
    // Servo mounting cutout (for finger servo)
    translate([palm_length/2 - servo_length, 0, 0])
        cube([servo_length, servo_width, finger_thickness + 2]);
    // Thumb servo mounting cutout
    translate([-thumb_offset - servo_length, -thumb_width/2 - 5, 0])
        cube([servo_length, servo_width, finger_thickness + 2]);
    // Mounting holes
    translate([palm_length/2, 0, -10])
        cylinder(d=3, h=20, center=true);
    translate([-palm_length/2, 0, -10])
        cylinder(d=3, h=20, center=true);
    translate([0, palm_width/2, -10])
        cylinder(d=3, h=20, center=true);
    translate([0, -palm_width/2, -10])
        cylinder(d=3, h=20, center=true);
}

// Helper: Servo dimensions (approximate for MG90S)
function servo_length() = 23;  // mm
function servo_width() = 12;   // mm

// End of palm.scad