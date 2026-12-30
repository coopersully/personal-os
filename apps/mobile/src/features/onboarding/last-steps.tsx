import { type AccountSetupWorkspace, formatMorningMinute, type User } from "@personal-os/domain";
import { useEffect } from "react";
import { tick } from "../../components/haptics";
import type { ConnectKind } from "../settings/connected-apps";
import { Joined } from "./art";
import { firstName } from "./flow";
import { ChoiceRow, Hint, Page, Rows, SceneButton } from "./parts";
import { Foot } from "./scene";
import { arrivals, type Sources } from "./sources";

export function WorkspacesStep({
  kept,
  onBack,
  onNext,
}: {
  kept: readonly AccountSetupWorkspace[];
  onBack: (() => void) | undefined;
  onNext: () => void;
}) {
  return (
    <>
      <Page
        title="What should nohmi look after?"
        detail={
          kept.length
            ? "Everything starts on. Tap one to put it away."
            : "Keep at least one to go on."
        }
      />
      <Foot onBack={onBack}>
        <SceneButton label="Continue" disabled={!kept.length} onPress={onNext} />
      </Foot>
    </>
  );
}

const hosts = [
  { id: "claude", name: "Claude", detail: "The Claude app you already use", use: "Use Claude" },
  { id: "codex", name: "Codex", detail: "Your ChatGPT account", use: "Use Codex" },
  {
    id: "other",
    name: "Something else",
    detail: "Any app that works with MCP",
    use: "Use another",
  },
] as const;
export type AgentHost = Extract<ConnectKind, (typeof hosts)[number]["id"]>;

export function AgentStep({
  host,
  onHost,
  onBack,
  onSkip,
  onUse,
}: {
  host: AgentHost;
  onHost: (host: AgentHost) => void;
  onBack: (() => void) | undefined;
  onSkip: () => void;
  onUse: () => void;
}) {
  return (
    <>
      <Page
        title="Have your own Claude or Codex?"
        detail="It can sort, file and draft for you in nohmi. You answer yes or no."
        art={<Joined host={host} />}
        sheetAt={390}
      >
        <Rows>
          {hosts.map(({ id, name, detail }) => (
            <ChoiceRow
              key={id}
              title={name}
              detail={detail}
              chosen={id === host}
              onPress={() => onHost(id)}
            />
          ))}
        </Rows>
        <Hint>You choose what it may see and change when it connects.</Hint>
      </Page>
      <Foot onBack={onBack}>
        <SceneButton label="Not now" quiet onPress={onSkip} />
        <SceneButton
          label={hosts.find(({ id }) => id === host)?.use ?? "Connect"}
          onPress={onUse}
        />
      </Foot>
    </>
  );
}

const waiting: Record<AccountSetupWorkspace, string> = {
  mail: "Connect any time",
  calendar: "Connect any time",
  tasks: "Ready for your first",
  finances: "Connect any time",
};
/** What each header says at the end: what is in it by now, or that it is waiting. */
export const readyLines = (sources: Sources, kept: readonly AccountSetupWorkspace[]) =>
  Object.fromEntries(
    arrivals(sources, kept).map(({ workspace, note }) => [workspace, note ?? waiting[workspace]]),
  ) as Partial<Record<AccountSetupWorkspace, string>>;

export function ReadyStep({
  user,
  briefing,
  open,
  onOpen,
  onWidgets,
}: {
  user: User;
  /** When the first briefing comes, where there is one. */
  briefing: number | null;
  /** Where the last button goes, such as "Open Today". */
  open: string;
  onOpen: () => void;
  onWidgets: (() => void) | undefined;
}) {
  useEffect(() => tick(), []);
  const name = firstName(user.displayName);
  return (
    <>
      <Page
        title={name ? `You’re set up, ${name}` : "You’re set up"}
        detail={
          briefing === null
            ? "You can change all of this in Settings."
            : `Your first briefing comes tomorrow at ${formatMorningMinute(briefing)}.`
        }
      />
      <Foot>
        {onWidgets && <SceneButton label="Add widgets" quiet onPress={onWidgets} />}
        <SceneButton label={open} onPress={onOpen} />
      </Foot>
    </>
  );
}
