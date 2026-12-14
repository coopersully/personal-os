import { ApiClientError } from "@personal-os/api-client";
import { type User, verificationResendCooldownSeconds } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, AppState } from "react-native";
import { actionToast } from "../../components/action-toast";
import { SectionNote } from "../../components/forms/section-content";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { WorkspaceMark } from "../../components/workspace-mark";
import { useBankLink } from "../finances/bank-link";
import { useFinanceRead } from "../finances/data";
import { trackingStopped } from "../finances/mutations";
import { canLinkBank } from "../finances/plaid-link";
import { useSettingsAction, useSettingsResource } from "../settings/data";
import { ProviderMark } from "../settings/provider-mark";
import { SettingsActionRow, SettingsRow } from "../settings/settings-row";
import { Action, Section, State, ToggleRow } from "../tasks/ui";
import { useAuth } from "./context";
import { SetupAgent } from "./setup-agent";
import { type Region, SetupFrame, SetupMap } from "./setup-map";
import {
  bankStatus,
  emailLocked,
  type MobileSetupStep,
  mailCalendarReady,
  nextRequiredStep,
  providerServices,
  setupPath,
} from "./setup-progress";

import { useSetupPoll } from "./use-setup-poll";

import { tourTitles, WorkspaceTour } from "./workspace-tour";

export function GuidedSetup() {
  const { state, session } = useAuth();
  const { agent } = useLocalSearchParams<{ agent?: string }>();
  return state.user ? (
    <Flow key={`${state.user.id}:${session.epoch()}`} user={state.user} agentOnly={agent === "1"} />
  ) : null;
}

function Flow({ user, agentOnly }: { user: User; agentOnly: boolean }) {
  const { session } = useAuth();
  const action = useSettingsAction();
  const [step, setStep] = useState<MobileSetupStep>(agentOnly ? "ready" : "welcome");

  const [tourPage, setTourPage] = useState<number | null>(
    !agentOnly && !user.setup.startedAt && user.setup.status !== "complete" ? 0 : null,
  );
  function turnPage(target: number | null, direction = 1) {
    setAuraTurns((turns) => turns + direction);
    setTourPage(target);
  }
  const [auraTurns, setAuraTurns] = useState(0);
  function navigate(target: MobileSetupStep, direction: 1 | -1 = 1) {
    if (target === step) return;
    setAuraTurns((turns) => turns + direction);
    setStep(target);
  }

  const [draft, setDraft] = useState(user.setup.selectedWorkspaces);
  const cache = useQueryClient();
  const guideKey = ["onboarding", user.id, "claude-registration-step"];
  const registrationKey = [...guideKey, "registered-id"];
  const [registeredId, setRegisteredId] = useState(() =>
    cache.getQueryData<string>(registrationKey),
  );
  const resendKey = ["onboarding", user.id, user.email, "resend-after"];
  const [guideStep, setGuideStep] = useState(() =>
    Math.min(cache.getQueryData<number>(guideKey) ?? 0, 5),
  );
  function moveGuide(value: number) {
    setAuraTurns((turns) => turns + Math.sign(value - guideStep));
    cache.setQueryData(guideKey, value);
    setGuideStep(value);
  }
  const [resendAfter, setResendAfter] = useState(
    () =>
      cache.getQueryData<number>(resendKey) ??
      Date.parse(user.createdAt) + verificationResendCooldownSeconds * 1000,
  );
  const [now, setNow] = useState(Date.now);
  const serverCooldown = useSettingsResource(
    "email-verification-cooldown",
    async (api) => {
      const { retryAfterSeconds } = await api.getEmailVerificationCooldown();
      return retryAfterSeconds ? Date.now() + retryAfterSeconds * 1000 : 0;
    },
    step === "verify_email" && !user.emailVerified,
  );
  const remaining = Math.max(
    0,
    Math.ceil((Math.max(resendAfter, serverCooldown.data ?? 0) - now) / 1000),
  );
  const counting = step === "verify_email" && remaining > 0;
  useEffect(() => {
    setNow(Date.now());
    if (!counting) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [counting]);
  function cooldown(seconds: number) {
    const time = Date.now();
    const until = time + seconds * 1000;
    cache.setQueryData(resendKey, until);
    setNow(time);
    setResendAfter(until);
  }
  const resend = () =>
    void action.run(
      async (api) => {
        try {
          await api.resendEmailVerification();
          cooldown(verificationResendCooldownSeconds);
          void serverCooldown.refetch();
        } catch (error) {
          if (error instanceof ApiClientError && error.status === 429) {
            const details = error.details;
            cooldown(
              details &&
                typeof details === "object" &&
                "retryAfterSeconds" in details &&
                typeof details.retryAfterSeconds === "number"
                ? details.retryAfterSeconds
                : verificationResendCooldownSeconds,
            );
          }
          throw error;
        }
      },
      "Confirmation email requested.",
      { title: "Send email" },
    );
  const selected = user.setup.selectedWorkspaces;
  const order = setupPath(selected, false).filter((s): s is Region => s !== "welcome");
  const providers = order.includes("accounts") && user.emailVerified,
    finance = order.includes("finances") && user.emailVerified;
  const connectors = useSettingsResource("connectors", (api) => api.listConnectors(), providers);
  const banks = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts(), finance);
  const chat = useSettingsResource("setup-chat", (api) => api.getTextingAgentStatus());
  const phone = useSettingsResource("texting", (api) => api.getTextingConnection());
  const reloadPhone = phone.refetch;
  const reloadProviders = connectors.refetch,
    reloadBanks = banks.refetch,
    reloadChat = chat.refetch;
  useFocusEffect(
    useCallback(() => {
      const refresh = () => {
        if (providers) void reloadProviders();
        if (finance) void reloadBanks();
        void reloadChat();
        void reloadPhone();
      };
      refresh();
      const sub = AppState.addEventListener("change", (s) => {
        if (s === "active") refresh();
      });
      return () => sub.remove();
    }, [providers, finance, reloadProviders, reloadBanks, reloadChat, reloadPhone]),
  );
  const accounts =
    connectors.data?.filter((a) => a.provider === "google" || a.provider === "icloud") ?? [];
  const accountsReady = !connectors.isError && mailCalendarReady(accounts, selected);
  const financial =
    banks.data?.accounts.filter((a) => a.provider === "plaid" && !trackingStopped(a)) ?? [];
  const done: Record<Region, boolean> = {
    workspaces: !!selected.length && (!!user.setup.startedAt || user.setup.status === "complete"),
    verify_email: user.emailVerified,
    verify_phone: !phone.isError && !!phone.data?.verifiedAt && phone.data.state === "active",
    accounts: accountsReady,
    finances:
      !banks.isError && financial.length > 0 && financial.every((a) => bankStatus(a).verified),
    ready: !chat.isError && !!chat.data?.chatReady,
  };
  const next = nextRequiredStep(order, done);
  const epoch = session.epoch();
  const visit = (id: MobileSetupStep) => {
    if (id === "workspaces") setDraft(selected);
    if (emailLocked(id, user.emailVerified)) {
      navigate("verify_email");
    } else navigate(id);
  };
  const nextAfter = (current: Region) =>
    nextRequiredStep(order.slice(order.indexOf(current) + 1), done) ?? "welcome";
  const saveSpaces = () =>
    void action.run(
      async (api) => {
        const saved = await api.updateAccountSetup(
          user.setup.status === "complete"
            ? { action: "preferences", selectedWorkspaces: draft }
            : { action: "progress", currentStep: "workspaces", selectedWorkspaces: draft },
        );
        if (session.acceptUserUpdate(saved, epoch)) navigate("welcome");
      },
      "Workspace choices saved.",
      { title: "Save workspaces" },
    );
  const leave = () => {
    if (!done.workspaces) return;
    const finish = () =>
      void action.run(
        async (api) => {
          const saved = await api.updateAccountSetup({ action: next ? "dismiss" : "complete" });
          if (session.acceptUserUpdate(saved, epoch)) router.replace("/");
        },
        next ? "Resume from Setup in your account menu." : "Setup complete.",
        { title: "Save setup" },
      );
    if (!done.ready)
      Alert.alert(
        "Leave agent setup for later?",
        "Agent chat will be unavailable until you connect a reply routine. You can resume from Setup in your account menu.",
        [
          { text: "Continue setup", style: "cancel", onPress: () => visit("ready") },
          { text: "Finish later", onPress: finish },
        ],
      );
    else finish();
  };
  const waitingEmail = step === "verify_email" && !user.emailVerified;
  const emailStatus = useSettingsResource(
    "setup-email:" + user.email,
    (api) => api.getMe(),
    waitingEmail,
  );
  useSetupPoll(waitingEmail, emailStatus.refetch);
  useEffect(() => {
    const updated = emailStatus.data;
    if (waitingEmail && updated?.emailVerified && updated.email === user.email)
      session.acceptUserUpdate(updated, epoch);
  }, [waitingEmail, emailStatus.data, user.email, session, epoch]);
  function visitVerified() {
    navigate(nextAfter("verify_email"));
  }
  const link = useBankLink();
  const onMap = step === "welcome";
  const showProviders = step === "accounts";
  const showBanks = step === "finances";
  const addProvider = (provider: "google" | "icloud") =>
    router.push({ pathname: "/settings/connections", params: { provider } });
  function primaryCommand() {
    if (step === "welcome")
      return next
        ? { label: "Continue", run: () => visit(next) }
        : { label: "Go to Today", run: leave };
    if (step === "workspaces")
      return { label: "Save choices", run: saveSpaces, disabled: !draft.length };
    if (step === "verify_email")
      return user.emailVerified
        ? { label: "Continue", run: visitVerified }
        : {
            waiting: true,
            label: emailStatus.isError ? "Retrying verification" : "Awaiting verification",
          };
    if (step === "verify_phone" && !done.verify_phone)
      return { label: "Verify phone", run: () => router.push("/settings/texting") };
    if (step === "ready") {
      if (done.ready && agentOnly)
        return { label: "Open Agent Chat", run: () => router.replace("/agent-chat") };
      if (done.ready) return { label: "Open Agent Chat", run: () => router.push("/agent-chat") };
      const verifiedRoutine =
        !chat.isError &&
        chat.data?.routines.some((r) => r.id === (registeredId ?? chat.data?.scheduleId));
      if (guideStep < 5)
        return {
          leading:
            guideStep === 0 ? (
              <ProviderMark brand="claude" decorative monochromeTone="dark" />
            ) : undefined,
          label:
            ["Set up Claude", "I’ve pasted it", "I’ve enabled it", "Task created", "Continue"][
              guideStep
            ] ?? "Check readiness",
          disabled: guideStep === 4 && !verifiedRoutine,
          run: () => moveGuide(guideStep + 1),
        };
      return { label: "Open Agent Chat", disabled: true };
    }
    if (showBanks && !financial.length && canLinkBank())
      return { label: "Connect bank", run: () => void link.start(), disabled: banks.isPending };
    return { label: "Continue", run: () => visit(nextAfter(step)) };
  }
  function secondaryCommand() {
    if (onMap && next && done.workspaces) return { label: "Finish later", run: leave };
    if (step === "verify_email" && !user.emailVerified)
      return {
        label: remaining ? `Resend in ${remaining}s` : "Send another email",
        run: resend,
        disabled: remaining > 0 || serverCooldown.isPending,
      };
    if (step === "ready" && !done.ready)
      return guideStep > 0
        ? { label: "Back", run: () => moveGuide(guideStep - 1) }
        : {
            label: "Set up Codex",
            hint: "Coming soon",
            leading: <ProviderMark brand="chatgpt" decorative size={36} />,
            run: () =>
              actionToast("Coming soon").info("Codex setup will be available in a future release."),
          };
  }
  return (
    <SettingsAccentProvider>
      <SetupFrame
        step={step}
        auraTurns={auraTurns}
        title={tourPage === null ? undefined : tourTitles[tourPage]}
        backLabel={tourPage !== null && tourPage > 0 ? "Previous preview" : undefined}
        contents={() =>
          tourPage === null ? navigate("welcome", -1) : turnPage(Math.max(0, tourPage - 1), -1)
        }
        pageKey={tourPage === null ? guideStep : -tourPage - 1}
        busy={action.pending || link.pending}
        primary={
          tourPage === null
            ? primaryCommand()
            : {
                label: tourPage === tourTitles.length - 1 ? "Continue to setup" : "Next",
                run: () => turnPage(tourPage === tourTitles.length - 1 ? null : tourPage + 1),
              }
        }
        secondary={
          tourPage === null ? secondaryCommand() : { label: "Skip tour", run: () => turnPage(null) }
        }
      >
        <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
        {tourPage !== null && <WorkspaceTour page={tourPage} />}
        {onMap && tourPage === null && (
          <>
            <SetupMap order={order} done={done} onSelect={visit} />
            <Action label="Tour the workspaces" onPress={() => turnPage(0)} />
          </>
        )}
        {step === "workspaces" && (
          <Section title="choose your workspaces">
            {(["tasks", "calendar", "mail", "finances"] as const).map((w) => (
              <SettingsAccentProvider key={w} workspace={w}>
                <ToggleRow
                  leading={<WorkspaceMark workspace={w} />}
                  detail={
                    {
                      tasks: "plan projects and track deadlines.",
                      calendar: "see your schedule and block time for tasks.",
                      mail: "read and reply across your inboxes.",
                      finances: "track balances, spending, and budgets.",
                    }[w]
                  }
                  label={w[0].toUpperCase() + w.slice(1)}
                  value={draft.includes(w)}
                  disabled={action.pending}
                  onChange={(on) =>
                    setDraft((values) => (on ? [...values, w] : values.filter((x) => x !== w)))
                  }
                />
              </SettingsAccentProvider>
            ))}
          </Section>
        )}
        {step === "verify_email" && (
          <Section title={user.emailVerified ? "Email verified" : "Check your inbox"}>
            <SectionNote>
              {user.emailVerified
                ? user.email
                : `Open the confirmation link sent to ${user.email} to unlock mail, calendar, and financial accounts.`}
            </SectionNote>
          </Section>
        )}
        {step === "verify_phone" && (
          <Section title={done.verify_phone ? "Verified number" : "Verify your number"}>
            {phone.isError ? (
              <State retry={() => void reloadPhone()} />
            ) : (
              <SectionNote>
                {done.verify_phone
                  ? phone.data?.maskedPhoneNumber
                  : "to chat by SMS too, verify the number you’ll text from. you can use Agent Chat without a phone number."}
              </SectionNote>
            )}
          </Section>
        )}
        {step === "ready" && (
          <SetupAgent
            registeredId={registeredId ?? chat.data?.scheduleId ?? undefined}
            onRegistered={(id) => {
              cache.setQueryData(registrationKey, id);
              setRegisteredId(id);
            }}
            step={guideStep}
          />
        )}
        {showProviders && (
          <Section title="Link an account">
            <SectionNote>choose Google or Apple, then turn on mail, calendar, or both.</SectionNote>
            <SettingsActionRow
              label="Add Google account"
              leading={<ProviderMark brand="google" decorative />}
              onPress={() => addProvider("google")}
            />
            <SettingsActionRow
              label="Add Apple account"
              leading={<ProviderMark brand="apple" decorative />}
              onPress={() => addProvider("icloud")}
            />
            {connectors.isError || !connectors.data ? (
              <State loading={connectors.isPending} retry={() => void reloadProviders()} />
            ) : accounts.length ? (
              accounts.map((a) => (
                <SettingsRow
                  key={a.id}
                  label={a.email ?? a.label}
                  value={[
                    a.health.state.replaceAll("_", " "),
                    ...providerServices(a).map((service) => service.label),
                  ].join(" · ")}
                  onPress={() =>
                    router.push({ pathname: "/settings/connections/account", params: { id: a.id } })
                  }
                />
              ))
            ) : (
              <SectionNote>No accounts connected.</SectionNote>
            )}
          </Section>
        )}
        {showBanks && (
          <Section title="connect your bank">
            <SectionNote>
              choose which accounts to share through Plaid. nohmi gets read-only access to balances
              and transactions.
            </SectionNote>
            {banks.isError || !banks.data ? (
              <State loading={banks.isPending} retry={() => void reloadBanks()} />
            ) : financial.length ? (
              financial.map((a) => (
                <SettingsRow
                  key={a.id}
                  label={a.name}
                  value={`${a.institution} · ${bankStatus(a).label}`}
                  onPress={() =>
                    router.push({ pathname: "/finance-account", params: { id: a.id } })
                  }
                />
              ))
            ) : (
              <SectionNote>No bank accounts linked.</SectionNote>
            )}
            {financial.length > 0 && canLinkBank() && (
              <Action
                label="Add another bank"
                disabled={link.pending}
                onPress={() => void link.start()}
              />
            )}
            {!canLinkBank() && (
              <SectionNote>Link your bank on iPhone or in the web app.</SectionNote>
            )}
          </Section>
        )}
      </SetupFrame>
    </SettingsAccentProvider>
  );
}
