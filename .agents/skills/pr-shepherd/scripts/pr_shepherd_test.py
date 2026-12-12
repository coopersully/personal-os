import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_maintenance_plan import plan
from collect_pr_state import collect, protected_path


def state(**overrides):
    value = {
        "state": "OPEN",
        "number": 1,
        "body": (
            "## Overview\n## Work map\n"
            "- Project: [Nohmi](https://linear.app/nohmi/project/nohmi-33f2fc085b2f) — work\n"
            "- Task: [NOH-40](https://linear.app/nohmi/issue/NOH-40/example) — work\n"
            "## Why this change\n## What changed\n## Documentation\n## Verification"
        ),
        "worktree": {"dirty": False},
        "statusCheckRollup": [],
        "changedPaths": ["apps/api/src/app.ts"],
        "missingBodySections": [],
        "mergeable": "MERGEABLE",
        "mergeStateStatus": "CLEAN",
    }
    value.update(overrides)
    return value


class ShepherdTest(unittest.TestCase):
    def test_routes_feedback_before_ci(self):
        feedback = {"items": [{"kind": "review_thread", "isResolved": False}]}
        result = plan(state(statusCheckRollup=[{"conclusion": "FAILURE"}]), feedback)
        self.assertEqual(result["nextAction"]["kind"], "ADDRESS_FEEDBACK")

    def test_routes_failed_ci(self):
        result = plan(state(statusCheckRollup=[{"conclusion": "FAILURE"}]), {"items": []})
        self.assertEqual(result["nextAction"]["kind"], "FIX_CI")

    def test_waits_for_pending_checks(self):
        result = plan(state(statusCheckRollup=[{"status": "IN_PROGRESS"}]), {"items": []})
        self.assertEqual(result["nextAction"]["kind"], "WAIT")

    def test_audits_nontrivial_pr_without_work_map(self):
        result = plan(
            state(
                body="## Overview\n## Why this change\n## What changed\n## Documentation\n## Verification\nCloses #1",
                changedPaths=["a", "b", "c", "d"],
            ),
            {"items": []},
        )
        self.assertEqual(result["nextAction"]["kind"], "UPDATE_METADATA")

    def test_github_issue_reference_does_not_satisfy_work_map(self):
        result = plan(state(body="Closes #1", changedPaths=["a", "b", "c", "d"]), {"items": []})
        self.assertEqual(result["nextAction"]["kind"], "UPDATE_METADATA")

    def test_complete_linear_work_map_routes_to_review(self):
        result = plan(state(), {"items": []})
        self.assertEqual(result["nextAction"]["kind"], "LOCAL_REVIEW")

    def test_markdown_checklist_needs_no_linear_state(self):
        body = "## Work map\n- Project: nohmi — test\n- Task: [Test](https://github.com/coopersully/personal-os/blob/main/docs/issues/markdown-work-tracking.md) — verify"
        self.assertEqual(plan(state(body=body), {"items": []})["nextAction"]["kind"], "LOCAL_REVIEW")

    def test_mismatched_issue_key_needs_metadata_repair(self):
        body = state()["body"].replace("[NOH-40]", "[NOH-41]")
        self.assertEqual(plan(state(body=body), {"items": []})["nextAction"]["kind"], "UPDATE_METADATA")

    def test_linear_rows_outside_work_map_do_not_count(self):
        result = plan(
            state(
                body=(
                    "## Overview\n## Work map\nNo mapped work\n## Why this change\n"
                    "- Project: [Nohmi](https://linear.app/nohmi/project/nohmi-33f2fc085b2f) — work\n"
                    "- Task: [NOH-40](https://linear.app/nohmi/issue/NOH-40/example) — work\n"
                    "## What changed\n## Documentation\n## Verification"
                )
            ),
            {"items": []},
        )
        self.assertEqual(result["nextAction"]["kind"], "UPDATE_METADATA")

    def test_protected_paths(self):
        self.assertTrue(protected_path(".github/workflows/ci.yml"))
        self.assertTrue(protected_path("infra/compute.tf"))
        self.assertFalse(protected_path("apps/web/src/app.tsx"))

    @patch("collect_pr_state.run", return_value="")
    @patch("collect_pr_state.run_json")
    def test_collector_requires_work_map_section(self, run_json, _run):
        run_json.return_value = {
            "body": "## Overview\n## Why this change\n## What changed\n## Documentation\n## Verification",
            "files": [],
        }
        result = collect()
        self.assertIn("## Work map", result["missingBodySections"])
        self.assertNotIn("linearCoverage", result)


if __name__ == "__main__":
    unittest.main()
