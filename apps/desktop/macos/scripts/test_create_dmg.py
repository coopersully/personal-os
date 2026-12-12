import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("create-dmg.sh")


class CreateDmgTest(unittest.TestCase):
    def run_with(self, failures: list[str]):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            calls = root / "calls"
            plan = root / "plan"
            plan.write_text("\n".join(failures) + "\n")
            stub = root / "hdiutil"
            stub.write_text(
                "#!/bin/bash\n"
                f'echo "$*" >> "{calls}"\n'
                f'line="$(sed -n "$(wc -l < "{calls}")p" "{plan}")"\n'
                'if [[ -n "$line" ]]; then echo "hdiutil: create failed - $line" >&2; exit 1; fi\n'
                'echo "created: $8"\n'
            )
            stub.chmod(0o755)
            env = {
                **os.environ,
                "PERSONAL_OS_HDIUTIL": str(stub),
                "PERSONAL_OS_DMG_RETRY_DELAY": "0",
                "PERSONAL_OS_DMG_ATTEMPTS": "3",
            }
            result = subprocess.run(
                ["bash", str(SCRIPT), str(root / "image"), str(root / "nohmi.dmg")],
                env=env,
                capture_output=True,
                text=True,
            )
            return result, calls.read_text().splitlines()

    def test_retries_resource_busy_until_success(self):
        result, calls = self.run_with(["Resource busy", "Resource busy", ""])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(calls), 3)
        self.assertIn("-volname nohmi -srcfolder", calls[0])
        self.assertIn("-ov -format UDZO", calls[0])
        self.assertIn("created:", result.stdout)

    def test_gives_up_after_the_attempt_limit(self):
        result, calls = self.run_with(["Resource busy"] * 4)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(len(calls), 3)

    def test_does_not_retry_other_failures(self):
        result, calls = self.run_with(["No space left on device", ""])
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(len(calls), 1)


if __name__ == "__main__":
    unittest.main()
