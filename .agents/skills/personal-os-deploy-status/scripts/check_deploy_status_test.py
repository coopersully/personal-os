import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check_deploy_status import regression_status, verdict

HEALTHY = {"app": {"ok": True}, "api": {"ok": True}, "mcp": {"ok": True}}


class DeployStatusTest(unittest.TestCase):
    def test_regressions_are_distinct_from_deployment(self):
        failed = dict(event="schedule", status="completed", conclusion="failure", headSha="abc", url="run")
        self.assertEqual(regression_status([dict(failed, status="queued"), failed]),
                         {"status": "investigate", "headSha": "abc", "url": "run"})
        self.assertEqual(regression_status([dict(failed, conclusion="success"), failed])["status"], "passed")
        self.assertEqual(regression_status([dict(failed, event="push")])["status"], "unobserved")
        self.assertEqual(regression_status({"collectionError": "offline"})["status"], "unknown")

    def test_live(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        self.assertEqual(verdict("abc", runs, {"deployed": "abc", "phase": "idle"}, HEALTHY), "live")

    def test_live_does_not_require_actions(self):
        for runs in ([], [{"headSha": "abc", "conclusion": "failure"}]):
            self.assertEqual(verdict("abc", runs, {"deployed": "abc"}, HEALTHY), "live")
        self.assertEqual(verdict(None, [], {}, HEALTHY), "unknown")

    def test_not_live(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        self.assertEqual(verdict("abc", runs, {"deployed": "old", "phase": "idle"}, HEALTHY), "not_live")

    def test_unhealthy_overrides_other_evidence(self):
        endpoints = {**HEALTHY, "api": {"ok": False}}
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        self.assertEqual(verdict("abc", runs, {"deployed": "abc"}, endpoints), "unhealthy")

    def test_background_ci_does_not_imply_deployment(self):
        runs = [{"headSha": "abc", "status": "in_progress"}]
        self.assertEqual(verdict("abc", runs, {"deployed": "old"}, HEALTHY), "not_live")

    def test_controller_switch_with_lock_requires_inspection(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        controller = {
            "deployed": "old",
            "candidate": "abc",
            "phase": "switching",
            "locked": True,
        }
        self.assertEqual(verdict("abc", runs, controller, HEALTHY), "controller_locked")

    def test_ci_failed(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "failure"}]
        self.assertEqual(verdict("abc", runs, {"deployed": "old"}, HEALTHY), "not_live")

    def test_controller_blocked(self):
        runs = [{"headSha": "abc", "status": "in_progress", "conclusion": None}]
        controller = {"phase": "blocked", "error": "switch-failed"}
        self.assertEqual(verdict("abc", runs, controller, HEALTHY), "controller_blocked")

    def test_active_controller_lock_outranks_stale_error(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        controller = {
            "deployed": "old",
            "candidate": "abc",
            "phase": "building",
            "error": "awaiting-successful-main-ci",
            "locked": True,
        }
        self.assertEqual(verdict("abc", runs, controller, HEALTHY), "controller_locked")

    def test_orphaned_idle_lock_requires_attended_inspection(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        controller = {"deployed": "old", "phase": "idle", "locked": True}
        self.assertEqual(verdict("abc", runs, controller, HEALTHY), "controller_locked")

    def test_lock_outranks_maintenance(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        controller = {"phase": "idle", "locked": True, "maintenance": True}
        self.assertEqual(verdict("abc", runs, controller, HEALTHY), "controller_locked")

    def test_lock_outranks_blocked_phase(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        controller = {"phase": "blocked", "locked": True, "error": "switch-failed"}
        self.assertEqual(verdict("abc", runs, controller, HEALTHY), "controller_locked")

    def test_active_phase_without_lock_is_blocked(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        controller = {
            "deployed": "old",
            "candidate": "abc",
            "phase": "switching",
            "locked": False,
        }
        self.assertEqual(verdict("abc", runs, controller, HEALTHY), "controller_blocked")

    def test_recoverable_controller_error_is_retrying(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        controller = {"deployed": "old", "phase": "idle", "error": "prepare-failed"}
        self.assertEqual(verdict("abc", runs, controller, HEALTHY), "controller_retrying")

    def test_maintenance(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        self.assertEqual(verdict("abc", runs, {"maintenance": True}, HEALTHY), "maintenance")

    def test_healthy_revision_unknown_off_host(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "success"}]
        self.assertEqual(
            verdict("abc", runs, {"collectionError": "not available"}, HEALTHY),
            "healthy_revision_unknown",
        )

    def test_ci_failure_cannot_establish_revision_off_host(self):
        runs = [{"headSha": "abc", "status": "completed", "conclusion": "failure"}]
        self.assertEqual(
            verdict("abc", runs, {"collectionError": "not available"}, HEALTHY),
            "healthy_revision_unknown",
        )


if __name__ == "__main__":
    unittest.main()
