"""Validate PR tracking syntax offline. Reviewers verify the linked evidence."""

import os
import re
import sys

PROJECT = re.compile(
    r"- Project: (?:nohmi|\[Nohmi\]\(https://linear\.app/nohmi/project/nohmi-33f2fc085b2f\)) — (\S.*)"
)
TASK = re.compile(r"- Task: \[([^\[\]\r\n]+)\]\(([^\s()]+)\) — (\S.*)")
ISSUE = re.compile(r"https://linear\.app/nohmi/issue/(NOH-[1-9][0-9]*)(?:/[\w-]+)?")
# A shared checklist can live on a sibling branch. Branch names can contain slashes.
MARKDOWN = re.compile(
    r"(?:https://github\.com/coopersully/personal-os/blob/(?:[\w.-]+/)+)?"
    r"docs/(?:engineering/)?issues/(?:[\w.-]+/)*[\w-][\w.-]*\.md(?:#[\w-]+)?"
)


def valid_task(label, target):
    issue = ISSUE.fullmatch(target)
    if issue:
        return label == issue[1]
    return (
        bool(label.strip())
        and not label.strip().startswith("<!--")
        and bool(MARKDOWN.fullmatch(target))
        and not {".", ".."}.intersection(target.split("/"))
    )


def work_map_error(body):
    if not isinstance(body, str):
        return "Missing PR description"
    lines = body.splitlines()
    if lines.count("## Work map") != 1:
        return "Include exactly one ## Work map section"

    projects = tasks = 0
    markdown = False
    for line in lines[lines.index("## Work map") + 1:]:
        if line.startswith("## "):
            break
        if line.startswith("- Project:"):
            projects += 1
            project = PROJECT.fullmatch(line)
            if not project or project[1].startswith("<!--"):
                return "Identify the project as nohmi and describe the contribution"
        if line.startswith("- Task:"):
            tasks += 1
            task = TASK.fullmatch(line)
            if not task or not valid_task(task[1], task[2]) or task[3].startswith("<!--"):
                return "Link a repository Markdown task or matching nohmi issue and describe the contribution"
            markdown |= MARKDOWN.fullmatch(task[2]) is not None
    if not tasks:
        return "Include at least one Task row in the Work map"
    if projects > 1 or (not markdown and projects != 1):
        return "Use one nohmi Project row for issue-only Work maps, at most one otherwise"
    return None


if __name__ == "__main__":
    error = work_map_error(os.environ.get("PR_BODY"))
    if error:
        sys.exit(error)
    print("Pull request Work map check passed.")
