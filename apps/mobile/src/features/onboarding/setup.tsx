import type { AccountSetupStep, AccountSetupWorkspace, User } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useWorkspaceAccess } from "../../navigation/access";
import { useAuth } from "../auth/context";
import { todaySetupAvailable, useTodaySetup } from "../briefing/setup-data";
import { type PendingPermissions, pendingPermissions } from "../permissions/device";
import { bandOrder } from "./band-layout";
import { EmailCodeStep, PhoneStep } from "./confirm-steps";
import { AlertsStep, BriefingStep, PlaceStep } from "./device-steps";
import { askedFrom, firstKept, type Question, questions, resumeAt, savedAfter } from "./flow";
import { canImport, ImportStep } from "./import-step";
import { type AgentHost, AgentStep, ReadyStep, readyLines, WorkspacesStep } from "./last-steps";
import { Scene } from "./scene";
import { type Sources, useSources } from "./sources";

const says: Record<AccountSetupWorkspace, string> = {
  mail: "Who needs a reply",
  calendar: "All of them, as one",
  tasks: "To-dos, habits, goals",
  finances: "Am I okay this week?",
};
const usualMinute = 450;

export type SetupHost = {
  user: User;
  /** The saved step it opens at. */
  startAt: AccountSetupStep;
  /** Questions answered before there was an account, so progress goes on from them. */
  before?: number;
  /** An answer the account should remember. */
  onAnswer: (step: AccountSetupStep, kept: AccountSetupWorkspace[]) => void;
  /** Setup is over. */
  onOpen: () => void;
  openLabel: string;
  /** The person chose their agent. Setup is on its last page by then. */
  onAgent: (host: AgentHost) => void;
  /** Where a connected account can be adjusted, when the way back leads here again. */
  onAdjust?: (() => void) | undefined;
  onWidgets?: (() => void) | undefined;
  /** The way out of a replay. First setup has none: every question can be passed. */
  onClose?: (() => void) | undefined;
};

/** What iOS has not asked yet, looked up once: an answer given here must not remove its page. */
function usePending() {
  const [pending, setPending] = useState<PendingPermissions>({
    notifications: false,
    location: false,
  });
  useEffect(() => {
    let live = true;
    void pendingPermissions()
      .then((found) => live && setPending(found))
      // Without an answer nothing is asked here, and the next launch asks.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return pending;
}

/** Whether nohmi can text this person and doesn't yet, looked up once for the same reason. */
function useCanText(user: User) {
  const { session } = useAuth();
  const connection = useQuery({
    queryKey: ["setup", user.id, "texting"],
    queryFn: () => session.api().getTextingConnection(),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  return connection.data?.providerReady === true && connection.data.state !== "active";
}

/**
 * First-time setup, one question at a time over one scene. An answer never waits for the account to
 * hear it, and everything here can be changed later in Settings.
 */
export function Setup({
  user,
  startAt,
  before = 0,
  onAnswer,
  onOpen,
  openLabel,
  onAgent,
  onAdjust,
  onWidgets,
  onClose,
}: SetupHost) {
  const access = useWorkspaceAccess();
  const [kept, setKept] = useState(() =>
    firstKept(startAt, user.setup.selectedWorkspaces, access.includes),
  );
  const [started] = useState({ verified: user.emailVerified });
  const [at, setAt] = useState<Question>(() =>
    started.verified && startAt === "welcome" ? "phone" : resumeAt(startAt),
  );
  const [host, setHost] = useState<AgentHost>("claude");
  const [chosenMinute, setMinute] = useState<number | null>(null);
  const pending = usePending();
  const phone = useCanText(user);
  const sources: Sources = useSources(user, kept);
  const today = useTodaySetup();
  const briefing = access.full && todaySetupAvailable();
  const minute = chosenMinute ?? today.data?.morningBriefing.minute ?? usualMinute;
  const asked = questions({
    code: !started.verified,
    phone,
    everything: access.full,
    imports: canImport(kept, sources.reminders !== null),
    alerts: pending.notifications,
    place: pending.location && access.full,
    briefing,
  });
  const question = askedFrom(at, asked);
  const index = asked.indexOf(question);
  // A code that has been accepted is not asked for again on the way back.
  const back = asked.slice(0, index).findLast((item) => item !== "code" || !user.emailVerified);
  const onBack = back && (() => setAt(back));
  /** From the question that was answered, so an answer that arrives twice moves on once. */
  const answered = (from: Question) => {
    const saved = savedAfter[from];
    if (saved) onAnswer(saved, kept);
    const next = asked[asked.indexOf(from) + 1] ?? "ready";
    setAt((now) => (askedFrom(now, asked) === from ? next : now));
  };
  const { emailVerified } = user;
  // The email's link answers this from any device.
  useEffect(() => {
    if (!emailVerified) return;
    setAt((now) => (now === "code" ? "phone" : now));
  }, [emailVerified]);

  const page = () => {
    switch (question) {
      case "code":
        return <EmailCodeStep key="code" user={user} onNext={() => answered("code")} />;
      case "phone":
        return <PhoneStep key="phone" onBack={onBack} onNext={() => answered("phone")} />;
      case "workspaces":
        return (
          <WorkspacesStep
            key="workspaces"
            kept={kept}
            onBack={onBack}
            onNext={() => answered("workspaces")}
          />
        );
      case "imports":
        return (
          <ImportStep
            key="imports"
            user={user}
            kept={kept}
            sources={sources}
            onConfirmEmail={() => setAt("code")}
            onAdjust={onAdjust}
            onBack={onBack}
            onNext={() => answered("imports")}
          />
        );
      case "alerts":
        return (
          <AlertsStep
            key="alerts"
            kept={kept}
            onBack={() => onBack?.()}
            onNext={() => answered("alerts")}
          />
        );
      case "place":
        return (
          <PlaceStep
            key="place"
            user={user}
            onBack={() => onBack?.()}
            onNext={() => answered("place")}
          />
        );
      case "briefing":
        return (
          <BriefingStep
            key="briefing"
            user={user}
            minute={minute}
            onMinute={setMinute}
            onBack={onBack}
            onNext={() => answered("briefing")}
          />
        );
      case "agent":
        return (
          <AgentStep
            key="agent"
            host={host}
            onHost={setHost}
            onBack={onBack}
            onSkip={() => answered("agent")}
            onUse={() => {
              answered("agent");
              onAgent(host);
            }}
          />
        );
      case "ready":
        return (
          <ReadyStep
            key="ready"
            user={user}
            briefing={briefing && today.data?.morningBriefing.enabled !== false ? minute : null}
            open={openLabel}
            onOpen={onOpen}
            onWidgets={onWidgets}
          />
        );
    }
  };
  return (
    <Scene
      page={question}
      close={onClose}
      at={before + index + 1}
      total={before + asked.length}
      bands={{
        mode: question === "workspaces" ? "pick" : question === "ready" ? "ready" : "away",
        kept,
        lines: question === "ready" ? readyLines(sources, kept) : says,
        onToggle: (workspace) =>
          setKept((now) => bandOrder.filter((item) => now.includes(item) !== (item === workspace))),
      }}
    >
      {page()}
    </Scene>
  );
}
