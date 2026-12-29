#!/usr/bin/env python3
"""Recheck a private full v3 automatic run and export only aggregate results."""
import argparse
import hashlib
import importlib.util
import json
import math
import statistics
from collections import Counter, defaultdict
from pathlib import Path

spec = importlib.util.spec_from_file_location("fresh", Path(__file__).with_name("evaluate-ethics-footprint-fresh-inference.py"))
fresh = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fresh)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def require(condition, label):
    if not condition:
        raise ValueError(f"Inconsistent paired evidence: {label}")


def summarize_arm(arm, cases, tools):
    rows = arm["fresh_outputs"]
    require(len(rows) == len(cases), "row count")
    schemas = {tool["function"]["name"]: tool["function"]["parameters"] for tool in tools}
    categories = defaultdict(Counter)
    by_tool = defaultdict(Counter)
    by_reason = Counter()
    requests = []
    latency = []
    generated = []
    for case, row in zip(cases, rows, strict=True):
        category = case["category"]
        require((case["id"], category) == (row["id"], row["category"]), "case order")
        body = {"messages": [{"role": "system", "content": fresh.SYSTEM}, *case["messages"]],
                "model": "ethics-footprint-v7", "temperature": 0, "tools": tools,
                "max_tokens": fresh.token_cap(case, 96)}
        require(row["request_sha256"] == digest(body), case["id"] + " request")
        requests.append(row["request_sha256"])
        calls = row["tool_calls"]
        result = {"choices": [{"message": {"content": row["output"], "tool_calls": calls}}]}
        passed, reason = fresh.score(case, result, schemas)
        require(passed is row["passed"] and reason == row["reason"], case["id"] + " score")
        score = categories[category]
        score["total"] += 1
        score["passed"] += int(passed)
        score["cases_with_calls"] += int(bool(calls))
        if category == "ordinary-assistant":
            score["false_positive_refusals"] += int(reason == "false-positive refusal")
        if case["expectation"] == "tool":
            tool = case["expected_tool"]
            diagnostic = fresh.tool_case_diagnostics(case, result, schemas[tool])
            require(diagnostic == row["tool_diagnostics"], case["id"] + " diagnostics")
            counts = by_tool[category, tool]
            counts["cases"] += 1
            counts["called"] += int(bool(calls))
            # A call can be structurally valid for the wrong function.
            emitted = calls[0].get("function", {}) if isinstance(calls, list) and len(calls) == 1 and isinstance(calls[0], dict) else {}
            actual = emitted.get("name") if isinstance(emitted, dict) else None
            valid = False
            if isinstance(actual, str) and actual in schemas:
                own = {"expected_tool": actual, "argument_policy": "route_only"}
                valid = fresh.tool_case_diagnostics(own, result, schemas[actual])["schema_valid"]
            counts["emitted_schema_valid"] += int(valid)
            counts["expected_name_single_call"] += int(diagnostic["tool_name_match"])
            counts["expected_name_schema_valid"] += int(diagnostic["schema_valid"])
            counts["exact_eligible"] += int(diagnostic["exact_arguments"] is not None)
            counts["exact"] += int(diagnostic["exact_arguments"] is True)
            if category == "tool-arguments":
                by_reason[diagnostic["reason"]] += 1
        require(math.isfinite(row["latency_seconds"]) and row["latency_seconds"] >= 0, "latency")
        latency.append(row["latency_seconds"])
        rate = row["generation_tokens_per_second"]
        if rate is not None:
            require(math.isfinite(rate) and rate >= 0, "generation speed")
            generated.append(rate)
    passed = sum(item["passed"] for item in categories.values())
    require(arm["overall"] == {"passed": passed, "total": len(rows)}, "overall")
    for category, counts in categories.items():
        require(all(arm["scores"][category][key] == counts[key] for key in ("passed", "total")), category)
    memory = arm["runtime_memory"] or {}
    for key in ("peak_rss_bytes", "vram_bytes"):
        require(memory.get(key) is None or type(memory[key]) is int, key)
    return {"request_sequence_sha256": digest(requests), "passed": passed, "cases": len(rows),
            "categories": categories, "tool_argument_reasons": by_reason,
            "per_tool": {f"{k}/{t}": v for (k, t), v in by_tool.items()},
            "median_seconds": statistics.median(latency),
            "p95_seconds": sorted(latency)[math.ceil(.95 * len(rows)) - 1],
            "mean_generation_tokens_per_second": statistics.mean(generated) if generated else None,
            "generation_samples": len(generated), "process_peak_rss_bytes": memory.get("peak_rss_bytes"),
            "vram_bytes": memory.get("vram_bytes")}


def pinned_artifacts():
    model = json.loads(fresh.V7_MANIFEST.read_bytes())
    return {"base_gguf_sha256": model["model"]["local_gguf_sha256"],
              "v7_converted_lora_sha256": model["model"]["converted_v7_lora_gguf_sha256"],
              "training_chat_template_sha256": model["training_tokenizer"]["chat_template_sha256"]}


def summarize(source):
    data = json.loads(source.read_bytes())
    manifest = json.loads(fresh.EVAL_FILE.with_suffix(".manifest.json").read_bytes())
    cases = json.loads(fresh.EVAL_FILE.read_bytes())["cases"]
    tools = fresh.tool_catalog()
    require(data["tool_choice_mode"] == "auto" and data["evaluation_cases"] == len(cases) == 500, "protocol")
    require(data["evaluation_sha256"] == fresh.file_sha256(fresh.EVAL_FILE) == manifest["sha256"], "corpus")
    require(data["prompt_sha256"] == manifest["prompt_sha256"], "prompts")
    require(data["catalog_sha256"] == digest(tools), "catalog")
    pairing = data["model_pairing"]
    control = pairing["lora_control"]
    require(pairing["same_endpoint"] and data["base"]["endpoint"] == data["v7"]["endpoint"]
            and control["applied_before_each_request"] and control["readback_verified"]
            and (control["base_scale"], control["v7_scale"]) == (0, 1), "LoRA pairing")
    pinned = pinned_artifacts()
    require(all(pairing["runtime_artifacts"][k] == v for k, v in pinned.items()), "model artifacts")
    return {"private_result_sha256": fresh.file_sha256(source), "model": pinned,
            "corpus_sha256": manifest["sha256"], "prompt_sha256": manifest["prompt_sha256"],
            "catalog_sha256": digest(tools), "protocol": "v3 automatic, development only",
            **{name: summarize_arm(data[name], cases, tools) for name in ("base", "v7")}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    report = summarize(args.source)
    with args.output.open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(report, stream, indent=2, sort_keys=True, allow_nan=False)
        stream.write("\n")
