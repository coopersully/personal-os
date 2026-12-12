import os
import subprocess
import unittest
from pathlib import Path

from work_map import work_map_error

ROOT = Path(__file__).resolve().parents[2]
HEADER = "## Work map\n"
TASK = "- Task: [Sync](docs/issues/sync.md) — verify retries"
PROJECT = "- Project: nohmi — improve sync\n"
LEGACY = "- Task: [NOH-42](https://linear.app/nohmi/issue/NOH-42/sync) — improve sync"


class WorkMapTest(unittest.TestCase):
    def test_template_requires_filling_and_passes_through_ci(self):
        body = (ROOT / ".github/pull_request_template.md").read_text()
        self.assertIsNotNone(work_map_error(body))
        filled = body.replace("<!-- contribution -->", "verify retries").replace(
            "<!-- outcome -->", "Sync"
        ).replace("<!-- checklist -->", "sync")
        subprocess.run(
            ["bash", str(ROOT / ".codex/scripts/check-pr-body.sh")],
            env={**os.environ, "PR_BODY": filled}, check=True,
        )

    def test_shared_checklist_and_existing_issue_links(self):
        for path in [
            "docs/issues/sync.md",
            "docs/issues/today/01-sync.md#tests",
            "docs/engineering/issues/sync.md",
            "https://github.com/coopersully/personal-os/blob/cooper/sync/docs/issues/sync.md",
        ]:
            row = TASK.replace("docs/issues/sync.md", path)
            self.assertIsNone(work_map_error(HEADER + row))
            self.assertIsNone(work_map_error(HEADER + PROJECT + row + "\n" + LEGACY))
        self.assertIsNone(work_map_error((HEADER + PROJECT + LEGACY).replace("\n", "\r\n")))

    def test_rejects_wrong_or_missing_scope(self):
        for body in [
            None, "", TASK, HEADER, HEADER + PROJECT, HEADER + LEGACY,
            HEADER + PROJECT * 2 + TASK, HEADER + TASK + "\n" + HEADER + TASK,
            HEADER + PROJECT.replace("nohmi", "Other") + TASK,
            HEADER + PROJECT + LEGACY.replace("[NOH-42]", "[NOH-43]"),
            HEADER + TASK + "\n- Task: no link", HEADER + "## Why\n" + TASK,
            HEADER + TASK.replace("Sync", " "), HEADER + TASK.replace("verify retries", "<!-- fill -->"),
        ]:
            with self.subTest(body=body):
                self.assertIsNotNone(work_map_error(body))

    def test_rejects_unrelated_or_unsafe_paths(self):
        for target in [
            "https://github.com/other/personal-os/blob/main/docs/issues/sync.md",
            "https://example.org/docs/issues/sync.md", "docs/issues/../README.md",
            "docs/issues/a%2fb.md", "docs/issues/a.md.exe", "docs/issues/.md",
            "docs/issues/unfilled.md?redirect=elsewhere", "/tmp/sync.md",
            "https://linear.app/other/issue/NOH-42",
        ]:
            with self.subTest(target=target):
                self.assertIsNotNone(work_map_error(HEADER + TASK.replace("docs/issues/sync.md", target)))


if __name__ == "__main__":
    unittest.main()
