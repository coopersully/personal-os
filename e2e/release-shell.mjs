import { inspectStamp } from "../scripts/check-web-release.mjs";

// Plain export:web has no stamp. Only an explicit 404 on a local run can
// fall back to the shell setting used at export time.
export function exportUsesNativeShell(status, body, { ciCandidate, localNative }) {
  if (status === 404 && !ciCandidate) return localNative;
  if (status !== 200) throw new Error(`/release.json returned HTTP ${status}`);
  const stamp = JSON.parse(body);
  const problems = inspectStamp(stamp);
  if (stamp?.target !== "e2e") problems.push("/release.json: expected target e2e");
  if (problems.length) throw new Error(problems.join("\n"));
  return stamp.shell === "expo-native";
}
