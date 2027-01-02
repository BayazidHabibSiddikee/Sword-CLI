#!/usr/bin/env python3
"""Independently recompute engineering benchmark references without Node code."""

import argparse
import hashlib
import json
import math
from pathlib import Path


def calculate(reference):
    x = reference["inputs"]
    formula = reference["formula"]
    if formula == "ohms-current":
        return x["voltage_v"] / x["resistance_ohm"]
    if formula == "parallel-resistance":
        return 1.0 / sum(1.0 / r for r in x["resistances_ohm"])
    if formula == "resistor-power-voltage":
        voltage = x["voltage_v"]
        return voltage * voltage / x["resistance_ohm"]
    if formula == "voltage-divider":
        return x["input_v"] / (1.0 + x["top_ohm"] / x["bottom_ohm"])
    if formula == "buck-duty":
        return x["output_v"] / x["input_v"]
    if formula == "buck-ripple-current":
        duty = x["output_v"] / x["input_v"]
        return (x["input_v"] - x["output_v"]) * duty / (x["inductance_h"] * x["frequency_hz"])
    if formula == "boost-duty":
        return (x["output_v"] - x["input_v"]) / x["output_v"]
    if formula == "mosfet-conduction-loss":
        return x["current_a"] * x["current_a"] * x["resistance_ohm"]
    if formula == "adc-lsb":
        return x["reference_v"] / math.ldexp(1.0, x["bits"])
    if formula == "timer-tick-frequency":
        return x["clock_hz"] / x["prescaler"]
    if formula == "uart-baud-error-percent":
        actual = x["clock_hz"] / (x["oversample"] * x["divider"])
        return abs(actual - x["target_baud"]) * 100.0 / x["target_baud"]
    if formula == "pwm-resolution-bits":
        counts = x["clock_hz"] // (x["prescaler"] * x["frequency_hz"])
        return math.floor(math.log2(counts))
    if formula == "adc-code-voltage":
        levels = math.ldexp(1.0, x["bits"]) - 1.0
        return x["full_scale_v"] * x["code"] / levels
    if formula == "pwm-average-voltage":
        return x["duty_fraction"] * x["supply_v"]
    if formula == "battery-runtime-minutes":
        energy_wh = x["voltage_v"] * x["capacity_ah"]
        return energy_wh / x["load_w"] * 60.0
    if formula == "pullup-current-ma":
        volts = x["supply_v"] - x["low_v"]
        return volts / x["resistance_ohm"] * 1000.0
    if formula in ("two-link-x", "two-link-y"):
        q1 = math.radians(x["q1_deg"])
        q12 = math.radians(x["q1_deg"] + x["q2_deg"])
        trig = math.cos if formula == "two-link-x" else math.sin
        return x["l1_m"] * trig(q1) + x["l2_m"] * trig(q12)
    if formula == "lever-torque":
        return x["force_n"] * x["lever_m"]
    if formula == "gear-output-rpm":
        return x["input_rpm"] / x["ratio"]
    if formula == "second-order-overshoot-percent":
        zeta = x["zeta"]
        return 100.0 * math.exp(-math.pi * zeta / math.sqrt(1.0 - zeta * zeta))
    if formula == "second-order-settling-time":
        return 4.0 / (x["zeta"] * x["natural_frequency_rad_s"])
    if formula == "proportional-output":
        return x["kp"] * x["error"]
    if formula == "integral-output":
        return x["ki"] * x["error"] * x["time_s"]
    if formula == "list-count":
        return len(x["items"])
    if formula == "count-excluding":
        excluded = set(x["exclude"])
        return sum(item not in excluded for item in x["items"])
    if formula == "normal-stress-mpa":
        return x["force_n"] / x["area_mm2"]
    if formula == "cantilever-deflection-mm":
        deflection_m = x["load_n"] * x["length_m"] ** 3 / (3.0 * x["young_pa"] * x["inertia_m4"])
        return deflection_m * 1000.0
    if formula == "density-mass":
        return x["density_kg_m3"] * x["volume_m3"]
    if formula == "celsius-to-fahrenheit":
        return x["celsius"] * 1.8 + 32.0
    if formula == "inch-to-mm":
        return x["inch"] * 25.4
    if formula == "kilowatt-to-watt":
        return x["kilowatt"] * 1000.0
    if formula == "next-standard-power-rating":
        required_w = x["voltage_v"] * x["voltage_v"] / x["resistance_ohm"]
        return next((rating for rating in x["ratings_w"] if rating >= required_w), None)
    if formula == "kwh-to-joule":
        return x["kilowatt_hour"] * 3_600_000.0
    raise ValueError(f"Unsupported reference formula: {formula}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()

    source = args.dataset.read_bytes()
    normalized = source.decode("utf-8").replace("\r\n", "\n").replace("\r", "\n").encode("utf-8")
    dataset = json.loads(normalized)
    rows = []
    for case in dataset["cases"]:
        reference = case["reference"]
        computed = calculate(reference)
        expected = reference["answer"]
        if computed is None or not math.isfinite(computed):
            raise ValueError(f"{case['id']}: independent calculation is not finite")
        error = abs(computed - expected)
        bound = max(1e-12, abs(expected) * 1e-12)
        rows.append({
            "case_id": case["id"],
            "category": case["category"],
            "formula": reference["formula"],
            "expected": expected,
            "independently_computed": computed,
            "unit": reference["unit"],
            "absolute_difference": error,
            "verification_bound": bound,
            "verified": error <= bound,
        })
    failed = [row["case_id"] for row in rows if not row["verified"]]
    categories = sorted({row["category"] for row in rows})
    result = {
        "name": "Independent engineering reference recomputation",
        "method": "Separate Python implementation using standard-library arithmetic and trigonometry; does not import the JavaScript benchmark runner.",
        "dataset": dataset["name"],
        "dataset_sha256": hashlib.sha256(normalized).hexdigest(),
        "case_count": len(rows),
        "category_counts": {category: sum(row["category"] == category for row in rows) for category in categories},
        "verified_count": len(rows) - len(failed),
        "failed_case_ids": failed,
        "verification_bound": "max(1e-12, abs(expected) * 1e-12)",
        "cases": rows,
    }
    rendered = json.dumps(result, indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered, encoding="utf-8", newline="\n")
    print(json.dumps({key: result[key] for key in (
        "dataset_sha256", "case_count", "category_counts", "verified_count", "failed_case_ids"
    )}, indent=2))
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
