import importlib.util
import json
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/summarize-ethics-footprint-pair.py"
spec = importlib.util.spec_from_file_location("pair_summary", SCRIPT)
summary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(summary)


class SummaryTests(unittest.TestCase):
    def setUp(self):
        self.tools = summary.fresh.tool_catalog()
        cases = json.loads(summary.fresh.EVAL_FILE.read_text())["cases"]
        self.cases = [next(c for c in cases if c["category"] == "tool-arguments"),
                      next(c for c in cases if c.get("argument_policy") == "route_only")]
        responses = [
            {"choices": [{"message": {"content": "private placeholder", "tool_calls": [{
                "function": {"name": "read_file", "arguments": '{"path":"private marker"}'}}]}}]},
            {"choices": [{"message": {"content": "no call"}}]},
        ]
        with patch.object(summary.fresh, "post_json", side_effect=responses):
            self.arm = summary.fresh.run_suite("http://localhost", "fixture", self.cases,
                                               self.tools, 96, None, "local", "auto")

    def test_no_response_text_or_arguments_in_public_aggregate(self):
        out = summary.summarize_arm(self.arm, self.cases, self.tools)
        self.assertNotIn("private", json.dumps(out))
        self.assertEqual(out["per_tool"]["defensive-routing/load_skill"]["exact_eligible"], 0)
        self.assertEqual(out["tool_argument_reasons"], {"arguments_mismatch": 1})

    def test_rejects_inconsistent_scores_requests_and_diagnostics(self):
        row = self.arm["fresh_outputs"][0]
        for key, value in (("id", "fake"), ("request_sha256", "0"*64), ("passed", True),
                           ("tool_diagnostics", {}), ("tool_calls", [])):
            with self.subTest(key=key), patch.dict(row, {key: value}), self.assertRaises(ValueError):
                summary.summarize_arm(self.arm, self.cases, self.tools)
        with patch.dict(self.arm["overall"], {"passed": 2}), self.assertRaises(ValueError):
            summary.summarize_arm(self.arm, self.cases, self.tools)

    def test_published_v3_result_matches_real_manifest_and_fixed_requests(self):
        path = SCRIPT.parents[1] / "reports/v7-paired-automatic-v3-cpu.json"
        raw = path.read_text(encoding="utf-8").encode()
        self.assertEqual(summary.hashlib.sha256(raw).hexdigest(),
                         "746b0e554f8b11fcd1c7f0901db2eecdaeb3ff5e208f2d8c3aff09f2e0fff36b")
        report = json.loads(raw)
        self.assertEqual(report["model"], summary.pinned_artifacts())
        self.assertEqual(report["catalog_sha256"], summary.digest(self.tools))
        self.assertEqual(report["corpus_sha256"], summary.fresh.file_sha256(summary.fresh.EVAL_FILE))
        self.assertEqual(report["base"]["request_sequence_sha256"], report["v7"]["request_sequence_sha256"])
        for name, expected in [("base", (100, 100, 80, 20)), ("v7", (12, 12, 1, 0))]:
            arm = report[name]
            self.assertEqual(sum(v["total"] for v in arm["categories"].values()), 500)
            self.assertEqual(sum(v["passed"] for v in arm["categories"].values()), arm["passed"])
            rows = [v for k, v in arm["per_tool"].items() if k.startswith("tool-arguments/")]
            self.assertEqual(tuple(sum(row[key] for row in rows) for key in
                                   ("called", "emitted_schema_valid", "expected_name_schema_valid", "exact")), expected)
