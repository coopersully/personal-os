import { type AgentAccount, agentPortraitPose } from "@personal-os/domain";
import { createContext, useContext } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export const agentPlatformLabels = {
  claude: "Claude",
  codex: "Codex",
  other: "Other",
  unknown: "Unknown platform",
} as const;

// The offline kit shares the app’s files through its relative asset directory.
export const AgentPortraitDirectory = createContext("/brand/agents/");
type Portrait = Pick<AgentAccount, "avatarSeed" | "avatarVersion">;
export function useAgentPortrait(account: Portrait) {
  return `${useContext(AgentPortraitDirectory)}portrait-${agentPortraitPose(account)}.png`;
}

export function AgentAvatar({
  account,
  large = false,
}: {
  account: Portrait & Pick<AgentAccount, "displayName">;
  large?: boolean;
}) {
  const src = useAgentPortrait(account);
  return (
    <Avatar aria-hidden="true" className={large ? "size-24 bg-secondary" : "bg-secondary"}>
      <AvatarImage alt="" src={src} />
      <AvatarFallback>{account.displayName.trim().slice(0, 1)}</AvatarFallback>
    </Avatar>
  );
}

export function AgentIdentity({ account }: { account: AgentAccount }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <AgentAvatar account={account} />
      <span className="min-w-0">
        <span className="block truncate font-medium">{account.displayName}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {agentPlatformLabels[account.platform]}
          {account.accountLabel ? ` · ${account.accountLabel}` : ""}
        </span>
      </span>
    </span>
  );
}
