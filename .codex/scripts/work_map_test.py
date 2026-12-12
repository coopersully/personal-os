import os
import subprocess
import unittest
from pathlib import Path

from work_map import work_map_error

ROOT = Path(__file__).resolve().parents[2]
HEADER = "## Work map\n"
BLOB = "https://github.com/coopersully/personal-os/blob/"
LINK = BLOB + "main/docs/issues/markdown-work-tracking.md"
TASK = f"- Task: [Sync]({LINK}) — verify retries"
PROJECT = "- Project: nohmi — improve sync\n"
LEGACY = "- Task: [NOH-42](https://linear.app/nohmi/issue/NOH-42/sync) — improve sync"


class WorkMapTest(unittest.TestCase):
    def test_template_requires_filling_and_passes_through_ci(self):
        body = (ROOT / ".github/pull_request_template.md").read_text()
        self.assertIsNotNone(work_map_error(body))
        filled = body.replace("<!-- contribution -->", "verify retries").replace(
            "<!-- outcome -->", "Sync"
        ).replace("<!-- checklist -->", "markdown-work-tracking").replace("<!-- commit -->", "a" * 40)
        subprocess.run(
            ["bash", str(ROOT / ".codex/scripts/check-pr-body.sh")],
            env={**os.environ, "PR_BODY": filled}, check=True,
        )

    def test_shared_checklist_and_existing_issue_links(self):
        for path in [
            LINK,
            BLOB + "main/docs/issues/today/README.md#tests",
            BLOB + "main/docs/engineering/issues/2026-12-09-mail-widgets-siri.md",
            "https://github.com/coopersully/personal-os/blob/cooper/sync/docs/issues/markdown-work-tracking.md",
        ]:
            row = TASK.replace(LINK, path)
            self.assertIsNone(work_map_error(HEADER + row))
            self.assertIsNone(work_map_error(HEADER + PROJECT + row + "\n" + LEGACY))
        self.assertIsNone(work_map_error((HEADER + PROJECT + LEGACY).replace("\n", "\r\n")))

    def test_examples_do_not_supply_or_duplicate_tracking(self):
        real = HEADER + TASK
        for opening, closing in [("```md", "```"), ("  ~~~~", "~~~~~"), ("<!--", "-->")]:
            example = f"{opening}\n{real}\n{closing}\n"
            self.assertIsNotNone(work_map_error(example))
            self.assertIsNone(work_map_error(example + real))
        self.assertIsNotNone(work_map_error(HEADER + "```\n" + TASK + "\n```"))
        self.assertIsNotNone(work_map_error("````\n```\n" + real))
        self.assertIsNotNone(work_map_error(HEADER + "# Other section\n" + TASK))

    def test_rejects_partial_template_fields(self):
        for field in ["improve sync", "Sync", "verify retries"]:
            body = (HEADER + PROJECT + TASK).replace(field, field + " <!-- placeholder -->")
            self.assertIsNotNone(work_map_error(body))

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
            "https://github.com/other/personal-os/blob/main/docs/issues/markdown-work-tracking.md",
            "https://example.org/docs/issues/markdown-work-tracking.md", BLOB + "main/docs/issues/../README.md",
            BLOB + "main/docs/issues/a%2fb.md", BLOB + "main/docs/issues/a.md.exe",
            BLOB + "main/docs/issues/.md", "docs/issues/markdown-work-tracking.md",
            "docs/issues/unfilled.md?redirect=elsewhere", "/tmp/sync.md", "docs/issues/nonexistent-checklist.md",
            "https://linear.app/other/issue/NOH-42",
        ]:
            with self.subTest(target=target):
                self.assertIsNotNone(work_map_error(HEADER + TASK.replace(LINK, target)))


if __name__ == "__main__":
    unittest.main()
