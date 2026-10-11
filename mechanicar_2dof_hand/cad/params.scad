// MechaniCar 2DOF Hand Parameters
// Customizable design file for OpenSCAD generation

// ===== Finger Configuration =====
finger_length = 65;    // mm, distance from proximal joint to tip
finger_width = 14;     // mm, width of the finger link
finger_thickness = 6;  // mm, standard link thickness
proximal_length = 35;  // mm, length of proximal joint segment
distal_length = 30;    // mm, length of distal joint segment
coupling_ratio = 0.67; // ratio: distal_angle / proximal_angle

// ===== Thumb Configuration =====
thumb_length = 45;     // mm, distance from base pivot to tip
thumb_width = 18;      // mm, width of thumb link
thumb_width_thin = 10; // mm, thickness near base
servo_ratio = 0.6;     // thumb extension per clockwise servo rotation
thumb_offset = 22;     // mm, horizontal offset from palm center

// ===== Servo Configuration =====
servo_diameter = 22;   // mm, servo housing diameter
servo_length = 40;     // mm, servo length (distance between mounting screw holes)
servo_horn_radius = 14; // mm, standard servo horn radius
servo_mount_offset = 12; // mm, screw hole center from shaft

// ===== Structural Parameters =====
palm_width = 45;       // mm, width of palm support
palm_length = 55;      // mm, length of palm support
palm_thickness = 8;    // mm
finger_gap = 8;        // mm, gap between finger and thumb when fully closed
wall_thickness = 2.5;  // mm, outer wall thickness
connect_holes_d = 3;   // mm, diameter for M3 fastening holes

// ===== Joint Clearance =====
joint_clearance = 0.3; // mm, radial clearance for rotation

// ===== Gear Teeth (for motor version) =====
gear_teeth = 12;       // number of teeth for reduction gears
gear_module = 1.0;     // module size for standard G-cards (M = D/N)
gear_thickness = 3;    // mm

// ===== Material Specifications =====
material = "PLA";      // "PLA" | "PETG" | "ABS" | "ASA"
infill = 20;           // percent for functional parts
layer_height = 0.2;    // mm, for slice notes
print_quality = "fine"; // "rough" | "standard" | "fine"

// ===== Color / Appearance =====
show_assembly = false; // render full assembled hand
exploded_view = 0;     // mm, explode parts for documentation
transparent_parts = false;

// ===== Debug / Visualization =====
show_bounding_box = false;
show_kinematic_frames = false;
show_limits = false;

// ===== Version Information =====
version = "2.0.0";
author = "MechaniCar Team";
license = "CERN-OHL-S-2.0";