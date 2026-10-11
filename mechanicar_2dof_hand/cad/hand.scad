// MechaniCar 2DOF Hand — Main Assembly (OpenSCAD)
// Renders complete hand in exploded and assembled states

use <params.scad>
use <finger.scad>
use <thumb.scad>
use <palm.scad>

$fn = 60;  // default segments for smooth circles
$fa = 12;  // default angular step for arcs
$fs = 1;   // default step for sharp features

// ===== RENDER SELECTION =====
// To render export, change this flag to false then in Fusion360 use "Generate Mesh"
// Or use `openscad hand.scad -D render_assembly=false -D render_exploded=true`

render_assembly = true;
render_exploded = false;
explode_distance = 5;  // mm

// ===== CAMERA POSITIONING =====
cam_position = [80, -100, 50];
cam_target = [0, 0, 0];
cam_lookat = true;

// ============== MAIN ASSEMBLY ==============
if (render_assembly && !render_exploded) {
    translate([0, 5, 30])
        rotate([-15, 0, 0])
            hand_assembly();
} else if (!render_assembly && render_exploded) {
    hand_exploded();
} else if (render_assembly && render_exploded) {
    hand_exploded();
} else {
    // Combined view with transparent parts
    color("transparent Parts: 1,0,0,0.1")
        separate_assembly();
}

// ============== KINEMATIC DEMO ==============
if (show_kinematic_frames) {
    finger_kinematic_frame();
    thumb_kinematic_frame();
    lines_connect_joints();
}

if (show_limits) {
    finger_limit_arc();
    thumb_limit_arc();
}

// ******************************************************************************
// MODULES
// ******************************************************************************

module hand_assembly() {
    palm();

    translate([palm_length/2 + 5, 0, 0])
        finger(proximal_angle=10, distal_angle=0);

    translate([palm_length/2 + 5, 0, -finger_gap+2])
        finger(proximal_angle=92, distal_angle=65);
}

module finger(
    proximal_angle=0,
    distal_angle=0,
    z_offset=0,
    color_val=[0, 0.4, 0.8, 1]
) {
    fingers = [
        [
            finger_length/2 + 5 + motor_spacing(),
            0,
            z_offset
        ],
        [
            finger_length/2 + 5,
            0,
            -finger_gap + 2 + z_offset
        ]
    ];

    for (i = [0, 1]) {
        translate(fingers[i]) {
            color(color_val)
                finger_link(
                    proximal_angle,
                    distal_angle,
                    i == 0  // is_right
                );
        }
    }
}

module thumb(
    open_angle=0,
    z_offset=0,
    color_val=[0.8, 0.3, 0, 1]
) {
    translate([-thumb_offset - motor_spacing()/2, -thumb_width/2, z_offset]) {
        color(color_val)
            thumb_link(open_angle, z_offset);
    }
}

module palm() {
    translate([0, 0, 0])
        color([0.3, 0.3, 0.3, 1])
            difference() {
                union() {
                    // Palm rectangular base
                    cube([palm_length, palm_width, palm_thickness]);

                    // Servo recess for finger 1
                    translate([finger_length/2 + 5 - palm_length/2, palm_width/2 + 5, 0])
                        difference() {
                            cube([motor_length(), motor_length(), finger_thickness]);
                            cube([motor_length() - 2, motor_length() - 2, finger_thickness + 2]);
                        }

                    // Servo recess for thumb
                    translate([-thumb_offset - motor_spacing()/2 - motor_length(), thumb_width/2 + 5, 0])
                        difference() {
                            cube([motor_length(), motor_length(), finger_thickness]);
                            cube([motor_length() - 2, motor_length() - 2, finger_thickness + 2]);
                        }
                }

                // Mounting holes for finger 1 servo
                translate([finger_length/2 + 5 - palm_length/2 + motor_spacing(),
                           palm_width/2 + 5, -10])
                    repeat_holes(connnect_holes_d, 2);

                // Mounting holes for thumb servo
                translate([-thumb_offset - motor_spacing()/2 - motor_length() + motor_spacing(),
                           palm_width/2 + 5, -10])
                    repeat_holes(connnect_holes_d, 2);

                // Palm mounting holes for hand base
                translate([palm_length/2, palm_width/2 + 5, -10])
                    repeat_holes(connnect_holes_d, 2);
            }
}

module finger_link(proximal_angle, distal_angle, is_right=true) {
    union() {
        // Distal link on tip side
        distal_link(distal_angle, proximal_angle, is_right);

        // Proximal link
        rotate([0, 0, -proximal_angle])
            proximal_link(proximal_angle, distal_angle, is_right);

        // Joint housing
        joint_housing(proximal_angle, distal_angle, is_right);
    }
}

module proximal_link(proximal_angle, distal_angle, is_right=true) {
    offset_x = is_right
        ? -proximal_length*cos(proximal_angle)
        : proximal_length*cos(proximal_angle);

    translate([offset_x, 0, finger_thickness/2]) {
        difference() {
            // Link cross-section (rounded rectangle)
            union() {
                rounded_rectangle(
                    width=finger_width,
                    height=finger_thickness,
                    corner=3
                );
            }

            // Internal cutout for servo shaft and horn mounting
            hole_d = servo_shaft_diameter();

            // Shaft opening (hollow cylinder)
            cylinder(d=hole_d, h=finger_thickness + 3, $fn=16);

            // Link cutout for control cables
            translate([finger_width/2 - 2, 0, -1])
                cube([2, 3, finger_thickness + 2]);

            // Mounting holes for fuse link
            if (is_right) {
                translate([finger_width/2 - 4, -3, finger_thickness/2])
                    repeat_holes(hole_d, 2);
                translate([finger_width/2 - 4, 3, finger_thickness/2])
                    repeat_holes(hole_d, 2);
            } else {
                translate([finger_width/2 - 4, 3, finger_thickness/2])
                    repeat_holes(hole_d, 2);
                translate([finger_width/2 - 4, -3, finger_thickness/2])
                    repeat_holes(hole_d, 2);
            }
        }
    }
}

module distal_link(proximal_angle, distal_angle, is_right=true) {
    // Base position: distal_length from proximal joint
    // Final position: ~90° from base (lock position)
    // Offset depends on superposition angle (coupling ratio)
    superposition = distal_angle + proximal_angle;

    offset_x = -distal_length*cos(proximal_angle)*cos(superposition);

    translate([offset_x, 0, finger_thickness/2]) {
        difference() {
            union() {
                // Link shape
                rounded_rectangle(
                    width=finger_width,
                    height=finger_thickness,
                    corner=3
                );
            }

            // Shaft opening
            cylinder(d=servo_shaft_diameter(), h=finger_thickness + 3, $fn=16);

            // Mounting holes
            if (is_right) {
                translate([finger_width/2 - 4, -3, finger_thickness/2])
                    repeat_holes(hole_d, 2);
                translate([finger_width/2 - 4, 3, finger_thickness/2])
                    repeat_holes(hole_d, 2);
            } else {
                translate([finger_width/2 - 4, 3, finger_thickness/2])
                    repeat_holes(hole_d, 2);
                translate([finger_width/2 - 4, -3, finger_thickness/2])
                    repeat_holes(hole_d, 2);
            }
        }
    }
}

module thumb_link(open_angle, z_offset=0) {
    translate([0, 0, finger_thickness/2 + z_offset]) {
        difference() {
            union() {
                // Angular curvature following thumb sweep
                translate([thumb_length, 0, 0])
                    rotation_face(
                        angle=-thumb_length*0.05,  // slight curve for ergonomic grasp
                        radius=thumb_width*0.3,
                        rotation_axis=[0, 1, 0],
                        width=thumb_width/2
                    );

                // Base linkage
                rounded_rectangle(
                    width=thumb_width,
                    height=thumb_thickness(),
                    corner=3
                );
            }

            // Shaft opening
            cylinder(d=servo_shaft_diameter(), h=finger_thickness + 3 + z_offset, $fn=16);

            // Outer edge cutout
            translate([thumb_width/2 - 2, -thumb_thickness()/2, -1])
                cube([2, thumb_thickness() + 2, finger_thickness + 2]);

            // Mounting holes
            translate([thumb_width/2 - 4, -thumb_thickness()/2, 0])
                repeat_holes(hole_d, 2);
            translate([thumb_width/2 - 4, thumb_thickness()/2, 0])
                repeat_holes(hole_d, 2);
        }
    }
}

module joint_housing(proximal_angle=0, distal_angle=0, is_right=true) {
    rotate([0, 0, -proximal_angle])
        translate([finger_length/2 - finger_width/2 + 1, 0, finger_thickness])
        difference() {
            cylinder(d=finger_width+2, h=5);
            cylinder(d=joint_housing_id(), h=5.5);
        }
}

module hand_exploded() {
    palm();
    translate([palm_length/2 + 5, 0, explode_distance+10])
        rotate([-15, 0, 0])
            rotate([0, 0, 10])
                finger();
    translate([palm_length/2 + 5, 0, (-finger_gap+2)+explode_distance+10])
        rotate([-15, 0, 0])
            rotate([0, 0, -30])
                finger();
    translate([-thumb_offset - motor_spacing()/2 - motor_length(),
               -thumb_width/2 - explode_distance, 10])
        rotate([0, 0, -thumb_width])
            thumb();
}

// ******************************************************************************
// UTILITY MODULES
// ******************************************************************************

module motor_spacing() {
    return proximal_length + distal_length + 20;
}

module motor_length() {
    return servo_length() + 5;
}

module servo_shaft_diameter() {
    return 4;
}

module joint_housing_id() {
    return finger_width - joint_clearance*2;
}

module hole_d() {
    return connnect_holes_d;
}

module rounded_rectangle(width, height, corner) {
    offset_r = corner/2;
    offset_x = width/2 - corner;
    offset_y = height/2 - corner;
    translate([offset_x - corner, offset_y - corner])
        chamfered_box(width - corner*2, height - corner*2, corner);
}

module repeat_holes(d, count, spacing=4) {
    for (i = [1 : count]) {
        translate([0, -spacing*(count-1)/2 + (i-1)*spacing, 0])
            cylinder(d=d, h=connector_hole_depth(), $fn=10);
    }
}

module connector_hole_depth() {
    return 20;
}

module rotation_face(angle, radius, rotation_axis, width) {
    module face() {
        cube([width, radius, width/2], center=true);
        rotate([0, 0, angle])
            rotate([0, rotation_axis, 0])
                cylinder(d=radius*1.8, h=width, $fn=30);
    }
    face();
}

// ******************************************************************************
// RENDERING HELPERS (For documentation)
// ******************************************************************************

// Short-circuit assemblies for simpler mesh generation
module separate_assembly() {
    palm();
    union() {
        translate([palm_length/2 + 5, 0, 0])
            rotate([-15, 0, 0])
                rotate([0, 0, 10])
                    finger();
        translate([palm_length/2 + 5, 0, -finger_gap+2])
            rotate([-15, 0, 0])
                rotate([0, 0, -30])
                    finger();
    }
    translate([-thumb_offset - motor_length(), -thumb_width/2, 10])
        rotate([0, 0, -thumb_width])
            thumb();
}

// Color-coded representation of kinematic frames
module finger_kinematic_frame() {
    proximal_frame_pos = [finger_length/2, 0, finger_thickness];
    distal_frame_pos = distal_link_pos(finger_length/2, -finger_width/2, 0, [0,0,1]);
    shaft_frame_pos = [finger_length/2 + 20, 0, finger_thickness];

    color([1, 0, 0, 0.3]) {
        translate(proximal_frame_pos)
            cube([pen_size, pen_size, pen_size]);
        translate(distal_frame_pos)
            cube([pen_size, pen_size, pen_size]);
        translate(shaft_frame_pos)
            cylinder(d=pen_size*2, h=pen_size, $fn=16);
    }

    // Axis arrows
    color([0, 0, 1, 0.6]) {
        arrow_line(proximal_frame_pos, [proximal_frame_pos.x + 10, 0, 0]);
        arrow_line(distal_frame_pos, [distal_frame_pos.x + 10, 0, 0]);
    }
}

module thumb_kinematic_frame() {
    base_pos = [-thumb_offset, -thumb_width/2, finger_thickness];
    tip_pos = [tip_pos_for_thumb(-thumb_width), -thumb_width/2, finger_thickness];

    color([1, 0, 0, 0.3]) {
        translate(base_pos)
            cube([pen_size, pen_size, pen_size]);
        translate(tip_pos)
            cube([pen_size, pen_size, pen_size]);
    }

    color([0, 0, 1, 0.6]) {
        arrow_line(base_pos, [base_pos.x + 10, base_pos.y, base_pos.z]);
        arrow_line(tip_pos, [tip_pos.x + 10, tip_pos.y, tip_pos.z]);
    }
}

module lines_connect_joints() {
    finger_joints = [finger_length/2, finger_length/2 + distal_link_pos_x];
    thumb_base = [-thumb_offset, thumb_width/2];

    color([1, 1, 0, 0.5]) {
        for (i = [0:9]) {
            // Finger joints
            let (angle = i*10)
            translate([finger_joints[i], 0, finger_thickness])
                cylinder(d=2, h=finger_thickness, $fn=8);
        }

        // Thumb joints
        translate([thumb_base.x, thumb_base.y, finger_thickness])
            cylinder(d=2, h=finger_thickness, $fn=8);
    }
}

module arrow_line(start, end, length=8) {
    translate(start)
        cube([length, 2, 2]);
    translate([length, 2, 1])
        rotate([-45, 0, 0])
            cube([length/4, 4, 4]);
}

module pen_size() {
    return 5;
}

module distal_link_pos(proximal_offset, offset_x, offset_y, rotation=[0, 1, 0]) {
    return [
        offset_x + proximal_length*cos(theta_proximal())*cos(theta_sum()),
        offset_y + proximal_length*sin(theta_proximal())*sin(theta_sum()),
        finger_thickness
    ];
}

function tip_pos_for_thumb(angle_offset) = [
    -thumb_offset + thumb_length*cos(angle_offset),
    thumb_width/2 + thumb_length*sin(angle_offset),
    finger_thickness
];

function theta_proximal() = 15;
function theta_sum() = theta_proximal() + 0.67 * 75;

module dash_line(p1, p2) {
    step = 5;
    for (i = [0:step:(step < distance(p1, p2) ? step : 0)]) {
        let (t = i / distance(p1, p2))
        translate([
            p1.x * (1 - t) + p2.x * t,
            p1.y * (1 - t) + p2.y * t,
            p1.z * (1 - t) + p2.z * t
        ])
            cube([1, 1, 1]);
    }
}

module chamfered_box(w, h, r) {
    difference() {
        union() {
            translate([r, r])
                cylinder(d = w - 2*r, h = h);
            cylinder(d = h - 2*r, h = w);
        }

        translate([r, r])
            cylinder(d = min(w, h) - 2*r - 0.1, h = h + 0.1);

        translate([-r, -r])
            cube([w*2, h*2, h + 0.1]);
    }
}

module finger_limit_arc() {
    r = finger_length - 5;
    translate([0, 0, finger_thickness + 3])
        rotate([90, 0, 0])
            color([1, 0, 0, 0.3])
                cylinder(d=r*2, h=r*2, $fn=64);
}

module thumb_limit_arc() {
    r = thumb_length - 8;
    rotate([90, 0, 0])
        color([1, 0, 0, 0.3])
            cylinder(d=r*2, h=r*2, $fn=64);
}

// ******************************************************************************
// PARALLEL EXECUTION HELPERS (Fusion360 mesh generator, OpenSCAD 2022+)
// ******************************************************************************

module mesh_a_part(part_function, offset = [0, 0, 0]) {
    translate(offset)
        part_function();
}

module mesh_a_parts(parts) {
    for (i = [0:1:count(parts)-1]) {
        let ((part, off = parts[i]))
        mesh_a_part(part, off);
    }
}