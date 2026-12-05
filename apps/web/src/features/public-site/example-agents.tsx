import { agentPortraitPose } from "@personal-os/domain";

// Public examples use the same identities and assignment rule as the brand kit.
export const exampleAgents = {
  tasks: { name: "Alder", avatarSeed: "00000000-0000-4000-8000-000000000004" },
  mail: { name: "Rowan", avatarSeed: "00000000-0000-4000-8000-000000000007" },
  calendar: { name: "Olive", avatarSeed: "00000000-0000-4000-8000-000000000009" },
  finances: { name: "Ash", avatarSeed: "00000000-0000-4000-8000-000000000006" },
} as const;

export function ExamplePortrait({
  workspace,
  size = 40,
}: {
  workspace: keyof typeof exampleAgents;
  size?: number;
}) {
  const pose = agentPortraitPose({
    avatarSeed: exampleAgents[workspace].avatarSeed,
    avatarVersion: 1,
  });
  return (
    <img
      className="shrink-0 rounded-full bg-secondary"
      src={`/brand/agents/portrait-${pose}.png`}
      width={size}
      height={size}
      alt=""
      loading="lazy"
    />
  );
}
