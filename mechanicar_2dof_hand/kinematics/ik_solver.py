# IK Solver for MechaniCar DOF Hand
# Numerical inverse kinematics for 2DOF hand (finger + thumb)

import numpy as np

# Finger parameters (mm)
FINGER_PROXIMAL_LENGTH = 35
FINGER_DISTAL_LENGTH = 30
FINGER_WIDTH = 14

# Thumb parameters (mm)
THUMB_LENGTH = 45
THUMB_WIDTH = 12

def forward_kinematics(finger_angle_deg, thumb_angle_deg):
    """Calculate tip positions for given joint angles."""
    # Finger: Two-link chain
    angle_f = np.radians(finger_angle_deg)
    finger_tip_x = FINGER_PROXIMAL_LENGTH * np.cos(angle_f) + \
                   FINGER_DISTAL_LENGTH * np.cos(2 * angle_f)
    finger_tip_y = FINGER_PROXIMAL_LENGTH * np.sin(angle_f) + \
                   FINGER_DISTAL_LENGTH * np.sin(2 * angle_f)

    # Thumb: Single link rotation
    angle_t = np.radians(thumb_angle_deg)
    thumb_tip_x = THUMB_LENGTH * np.cos(angle_t)
    thumb_tip_y = THUMB_LENGTH * np.sin(angle_t)

    return (finger_tip_x, finger_tip_y), (thumb_tip_x, thumb_tip_y)

def inverse_kinematics(target_x, target_y):
    """Simple two-link IK for the finger (ignores thumb)."""
    # Calculate angle to target
    distance_to_target = np.sqrt(target_x**2 + target_y**2)
    max_reach = FINGER_PROXIMAL_LENGTH + FINGER_DISTAL_LENGTH

    if distance_to_target > max_reach:
        # Target is out of reach, move to max extension
        target_x = target_x * (max_reach / distance_to_target)
        target_y = target_y * (max_reach / distance_to_target)

    # Law of cosines for two-link planar arm
    cos_angle2 = (target_x**2 + target_y**2 - \
                  FINGER_PROXIMAL_LENGTH**2 - FINGER_DISTAL_LENGTH**2) / \
                 (2 * FINGER_PROXIMAL_LENGTH * FINGER_DISTAL_LENGTH)
    angle2 = np.arccos(np.clip(cos_angle2, -1, 1))  # Distal angle

    k = (FINGER_DISTAL_LENGTH * np.sin(angle2)) / \
        (FINGER_PROXIMAL_LENGTH + FINGER_DISTAL_LENGTH * np.cos(angle2))
    angle1 = np.arctan2(target_y, target_x) - np.arctan2(k, 1 - k)

    # Convert to degrees and map to servo range (0-180 for finger)
    finger_angle = np.degrees(angle1)
    # Distal is coupled (roughly 2x proximal in this simple model)
    distal_angle = np.degrees(angle2)

    return finger_angle, distal_angle

def test_ik():
    """Test the IK solver with some example targets."""
    test_positions = [(50, 0), (0, 20), (25, 25)]
    for x, y in test_positions:
        angle1, angle2 = inverse_kinematics(x, y)
        fx, fy = forward_kinematics(angle1, angle2)[0]
        print(f"Target: ({x}, {y}), "
              f"Angles: ({angle1:.2f}°, {angle2:.2f}°), "
              f"Result: ({fx:.2f}, {fy:.2f})")

if __name__ == "__main__":
    test_ik()