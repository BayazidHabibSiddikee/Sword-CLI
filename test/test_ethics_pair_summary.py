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
