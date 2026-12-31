import { ApiClientError } from "@personal-os/api-client";
import type {
  MailThreadSummary,
  ManagedMailCalibrationAnswer,
  ManagedMailInterrupt,
  ManagedMailProfile,
  ManagedMailState,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { type PropsWithChildren, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { EnumChoice } from "../../components/forms/enum-choice";
import {
  Action,
  Field,
  formRow,
  NavigationRow,
  Section,
  SectionItem,
  SectionNote,
  ToggleRow,
} from "../../components/forms/form-rows";
import { GuidedSetupPage } from "../../components/guided-setup-page";
import { Icon } from "../../components/icons";
import { Placeholder } from "../../components/placeholder";
import { Screen } from "../../components/screen";
import { SettingsAccentProvider, useSettingsAccent } from "../../components/settings-accent";
import { SettingDetail } from "../../components/settings-row-content";
import { SetupAvatarMotion } from "../../components/setup-avatar";
import { relativeTime } from "../../components/when";
import { inOwnApp } from "../../navigation/app-words";
import { spacing, useTheme } from "../../theme";
import { useLooks } from "../appearance/data";
import { lookIcon } from "../appearance/record-icon";
import { turnOnPath } from "../settings/turn-on-path";
import {
  confirmMailRead,
  managedMailKey,
  retryMailRead,
  useMail,
  useMailRevalidation,
  useMailThreadRead,
  useMailUpkeep,
} from "./data";
import { MailLearningSections } from "./learning";
import { MailListEditor } from "./list-controls";
import { MailReader } from "./reader";

const mailSettings = inOwnApp("mail", "settings", "Mail settings");

function leaveSetup() {
  if (router.canGoBack()) router.back();
  else router.replace("/mail");
}
function MailSetupPage({
  title,
  step,
  back,
  next,
  label,
  disabled = false,
  children,
}: PropsWithChildren<{
  title: string;
  step: number;
  back?: (() => void) | undefined;
  next: () => void;
  label: string;
  disabled?: boolean;
}>) {
  return (
    <GuidedSetupPage
      title={title}
      step={step}
      back={back ?? leaveSetup}
      secondary={leaveSetup}
      secondaryLabel="Close"
      next={next}
      nextLabel={label}
      disabled={disabled}
      accent="#ffb4cf"
      primaryColor="#a42354"
      hideHeader
    >
      {children}
    </GuidedSetupPage>
  );
}
export function ManagedMailScreen() {
  const { owner } = useMail();
  return <ManagedWorkspace key={owner} />;
}
function ManagedWorkspace() {
  const { owner, api } = useMail();
  const client = useQueryClient();
  useMailRevalidation();
  const params = useLocalSearchParams<{ view?: string; list?: string }>();
  const [settings, setSettings] = useState(params.view === "setup");
  const [selected, setSelected] = useState<string | undefined>(params.list);
  const [thread, setThread] = useState<{ summary: MailThreadSummary; messageId: string } | null>(
    null,
  );
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const lastOpen = useRef(0);
  const readThread = useMailThreadRead();
  const theme = useTheme();
  const looks = useLooks();
  const state = useQuery({
    queryKey: managedMailKey(owner),
    queryFn: () => api.getManagedMailState(),
    enabled: !!owner,
    meta: { scopedReadFeedback: true },
  });
  async function act(operation: () => Promise<unknown>, success: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    const id = actionToast(inOwnApp("mail", "Saving changes…", "Saving Mail changes…")).loading();
    try {
      await operation();
      await client.invalidateQueries({ queryKey: ["mail", owner] });
      await client.invalidateQueries({ queryKey: ["decisions", owner] });
      actionToast(success).success({ id });
    } catch {
      actionToast(
        inOwnApp(
          "mail",
          "Couldn’t confirm the change. Refresh and try again.",
          "Couldn’t confirm the Mail change. Refresh and try again.",
        ),
      ).error({ id });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const list = state.data?.lists.find((l) => l.id === selected && l.enabled);
  const opened = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (opened.current === list?.id) return;
    opened.current = list?.id;
    if (list && !list.read)
      void api
        .markManagedMailListRead(list.id, true, list.updatedAt)
        .then(() => client.invalidateQueries({ queryKey: managedMailKey(owner) }))
        .catch(() => actionToast("Couldn’t mark this list as read.").error());
  }, [api, client, list, owner]);
  const installing = params.view === "automation";
  const [step, setStep] = useState<"connect" | "check" | "interrupt">("connect");
  const [answers, setAnswers] = useState<ManagedMailCalibrationAnswer[]>([]);
  const [interrupt, setInterrupt] = useState<ManagedMailInterrupt>("when_it_cant_wait");
  const hosts = useMailUpkeep(installing && step === "connect");
  const installed = hosts.data?.schedules.some((s) => s.state === "active");
  // The app notices the agent's registration itself; there is nothing to press.
  const announced = useRef(false);
  useEffect(() => {
    if (!installing || !installed || step !== "connect" || announced.current) return;
    announced.current = true;
    actionToast("Agent added").success({ description: "Next, check a few of its calls." });
    setStep("check");
  }, [installed, installing, step]);
  useEffect(() => {
    if (state.data) setInterrupt(state.data.profile.interrupt);
  }, [state.data]);
  function finishSetup() {
    void act(
      async () => {
        await api.updateManagedMailProfile({
          interrupt,
          calibration: answers,
          setupComplete: true,
        });
        router.dismissTo("/mail/overview");
      },
      inOwnApp("mail", "Agent ready", "Mail agent ready"),
    );
  }
  const setup = settings || state.data?.profile.setupComplete === false;
  const Container = installing ? SetupAvatarMotion : Screen;
  return (
    <SettingsAccentProvider workspace="mail">
      <Stack.Screen options={{ title: installing || setup ? "Setup" : list ? "List" : "Lists" }} />
      <Container {...(installing ? {} : { onRefresh: () => confirmMailRead(state.refetch()) })}>
        <View style={{ gap: spacing.sm, ...(installing ? { flex: 1 } : {}) }}>
          {installing && step === "connect" ? (
            <MailSetupPage
              step={0}
              title="Add an agent"
              label={installed ? "Continue" : "Waiting for your agent"}
              disabled={!installed}
              next={() => setStep("check")}
            >
              <Section title="What your agent does">
                {(
                  [
                    ["inbox", "Flags what needs you and files the rest into lists."],
                    ["reply", "Drafts replies you approve before anything is sent."],
                    [
                      "comment",
                      `Answers in ${inOwnApp("mail", "chat", "Mail chat")}. If it's away, it replies at its next check.`,
                    ],
                  ] as const
                ).map(([icon, label]) => (
                  <SectionItem key={icon}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: spacing.md,
                        paddingVertical: spacing.md,
                      }}
                    >
                      <Icon name={icon} size={20} color={theme.secondary} />
                      <Text style={{ flex: 1, color: theme.ink, fontSize: 16, lineHeight: 22 }}>
                        {label}
                      </Text>
                    </View>
                  </SectionItem>
                ))}
              </Section>
              <HostSetup />
            </MailSetupPage>
          ) : installing && !state.data ? (
            <MailSetupPage
              step={step === "check" ? 1 : 2}
              title="Your agent"
              back={() => setStep("connect")}
              label="Try again"
              disabled={state.isFetching}
              next={() => void retryMailRead(() => state.refetch())}
            >
              {state.isFetching ? (
                <Placeholder label={`Loading ${mailSettings}`} />
              ) : (
                <SectionNote>
                  {state.error instanceof ApiClientError &&
                  state.error.status === 404 &&
                  state.error.code === "not_found"
                    ? `${inOwnApp("mail", "Agents", "Mail agents")} aren’t available on this server yet.`
                    : `Your ${mailSettings} couldn’t be loaded.`}
                </SectionNote>
              )}
            </MailSetupPage>
          ) : installing && step === "check" ? (
            <CalibrationStep
              answers={answers}
              setAnswers={setAnswers}
              back={() => setStep("connect")}
              next={() => setStep("interrupt")}
            />
          ) : installing ? (
            <MailSetupPage
              step={2}
              title="Interruptions"
              back={() => setStep("check")}
              label="Finish"
              disabled={busy}
              next={finishSetup}
            >
              <InterruptChoice value={interrupt} onChange={setInterrupt} />
            </MailSetupPage>
          ) : state.isPending ? (
            <Placeholder label={`Loading ${mailSettings}`} />
          ) : !state.data ? (
            <Section title={inOwnApp("mail", "Settings unavailable", "Mail settings unavailable")}>
              <SectionNote>Your settings could not be loaded. You can try again here.</SectionNote>
              <Action
                label={`Retry loading ${mailSettings}`}
                onPress={() => void retryMailRead(() => state.refetch())}
              />
            </Section>
          ) : setup ? (
            <ProfileEditor
              initial={state.data}
              busy={busy}
              forget={(id) =>
                void act(() => api.removeManagedMailPreference(id), "Preference removed")
              }
              save={(profile, ids) =>
                void act(
                  async () => {
                    await api.updateManagedMailProfile({
                      interrupt: profile.interrupt,
                      goal: profile.goal,
                      instructions: profile.instructions,
                      enabledListIds: ids,
                      setupComplete: true,
                    });
                    setSettings(false);
                  },
                  inOwnApp("mail", "Settings saved", "Mail settings saved"),
                )
              }
            />
          ) : list ? (
            <>
              <Action label="All review lists" onPress={() => setSelected(undefined)} />
              <Text
                accessibilityRole="header"
                style={{ color: theme.ink, fontSize: 24, fontWeight: "600" }}
              >
                {list.title}
              </Text>
              <Text style={{ color: theme.secondary }}>{list.description}</Text>
              <Action label="Edit details" onPress={() => setEditing(true)} />
              {editing && (
                <MailListEditor
                  editor={{ mode: "edit", list }}
                  close={() => setEditing(false)}
                  saved={() => setEditing(false)}
                />
              )}
              {list.expiresAt && (
                <Text style={{ color: theme.secondary }}>
                  Expires {new Date(list.expiresAt).toLocaleDateString()}
                </Text>
              )}
              <Action
                label={list.read ? "Mark unread" : "Mark read"}
                disabled={busy}
                onPress={() =>
                  void act(() => api.markManagedMailListRead(list.id, !list.read), "List updated")
                }
              />
              <Text style={{ color: theme.secondary }}>Updated {relativeTime(list.updatedAt)}</Text>
              <Section title="Linked messages">
                {list.messages.length ? (
                  list.messages.map((m) => (
                    <NavigationRow
                      key={m.messageId}
                      icon="mail"
                      label={m.subject || "No subject"}
                      onPress={async () => {
                        const request = ++lastOpen.current;
                        const summary = await readThread(m.threadId);
                        if (summary && request === lastOpen.current)
                          setThread({ summary, messageId: m.messageId });
                      }}
                    />
                  ))
                ) : (
                  <SectionNote>No messages yet.</SectionNote>
                )}
              </Section>
              {list.kind === "custom" && (
                <ToggleRow
                  label="Keep permanently"
                  disabled={busy}
                  value={list.retention === "permanent"}
                  onChange={(keep) =>
                    void act(
                      () =>
                        api.updateManagedMailList(list.id, {
                          retention: keep ? "permanent" : "30_days",
                        }),
                      "Expiration updated",
                    )
                  }
                />
              )}
            </>
          ) : (
            <>
              <Section title="Review lists">
                {state.data.lists
                  .filter((l) => l.enabled)
                  .map((l) => (
                    <NavigationRow
                      key={l.id}
                      label={`${l.title} · ${l.messages.length}${l.read ? "" : " · Unread"}`}
                      icon={lookIcon(looks("mail_list", l.id), l.title, "mail")}
                      onPress={() => {
                        setSelected(l.id);
                      }}
                    />
                  ))}
              </Section>
              {installed && (
                <NavigationRow
                  label="Review decisions"
                  icon="mail"
                  onPress={() => router.dismissTo("/mail/overview")}
                />
              )}
              <NavigationRow
                label={inOwnApp("mail", "Settings", "Mail settings")}
                icon="settings"
                onPress={() => setSettings(true)}
              />
              {state.data.suggestions.map((s) => (
                <Section title="Suggested preference" key={s.id}>
                  <SectionNote>{s.summary}</SectionNote>
                  <Action
                    disabled={busy}
                    label="Use this preference"
                    onPress={() =>
                      void act(() => api.adoptManagedMailSuggestion(s.id), "Preference adopted")
                    }
                  />
                </Section>
              ))}
            </>
          )}
          {thread && (
            <MailReader
              thread={thread.summary}
              sourceMessageId={thread.messageId}
              compose
              close={() => setThread(null)}
            />
          )}
        </View>
      </Container>
    </SettingsAccentProvider>
  );
}
export const interruptOptions = [
  {
    value: "when_it_cant_wait",
    label: "Only when it can't wait",
    detail: "Everything else waits for your daily summary.",
  },
  {
    value: "daily",
    label: "Once a day",
    detail: "One summary a day, unless a deadline is sooner.",
  },
  {
    value: "as_it_happens",
    label: "As it happens",
    detail: "Hear about anything time-sensitive right away.",
  },
] as const satisfies readonly { value: ManagedMailInterrupt; label: string; detail: string }[];

function InterruptChoice({
  value,
  onChange,
}: {
  value: ManagedMailInterrupt;
  onChange: (value: ManagedMailInterrupt) => void;
}) {
  const theme = useTheme();
  const accent = useSettingsAccent();
  return (
    <Section title="How often should I interrupt you?">
      {interruptOptions.map((option) => (
        <Pressable
          key={option.value}
          accessibilityRole="radio"
          accessibilityLabel={option.label}
          accessibilityHint={option.detail}
          accessibilityState={{ checked: option.value === value }}
          style={formRow}
          onPress={() => onChange(option.value)}
        >
          <View style={{ flex: 1, gap: spacing.xs }}>
            <Text style={{ color: theme.ink, fontSize: 17 }}>{option.label}</Text>
            <SettingDetail>{option.detail}</SettingDetail>
          </View>
          {option.value === value && <Icon name="check" color={accent} size={20} />}
        </Pressable>
      ))}
    </Section>
  );
}

/**
 * Setup's middle step: about ten of the person's own recent conversations, each with the flag
 * the plain rules would give it. A yes or no on each tells the agent where its first guess is
 * wrong before it interrupts anyone.
 */
function CalibrationStep({
  answers,
  setAnswers,
  back,
  next,
}: {
  answers: ManagedMailCalibrationAnswer[];
  setAnswers: (answers: ManagedMailCalibrationAnswer[]) => void;
  back: () => void;
  next: () => void;
}) {
  const { owner, api } = useMail();
  const theme = useTheme();
  const candidates = useQuery({
    queryKey: ["mail", owner, "managed-calibration"],
    queryFn: () => api.getManagedMailCalibration(),
    enabled: !!owner,
    staleTime: Number.POSITIVE_INFINITY,
    meta: { scopedReadFeedback: true },
  });
  const cards = candidates.data ?? [];
  const card = cards.find((c) => !answers.some((a) => a.threadId === c.threadId));
  const done = cards.length - (card ? cards.indexOf(card) : cards.length);
  function answer(agreed: boolean) {
    if (!card) return;
    setAnswers([
      ...answers,
      {
        threadId: card.threadId,
        sender: card.sender,
        wouldFlag: card.wouldFlag,
        agreed,
        answeredAt: new Date().toISOString(),
      },
    ]);
  }
  return (
    <MailSetupPage
      step={1}
      title="Check its calls"
      back={answers.length ? () => setAnswers(answers.slice(0, -1)) : back}
      label={card ? "Skip the rest" : "Continue"}
      disabled={candidates.isPending}
      next={next}
    >
      {candidates.isPending ? (
        <Placeholder label="Loading recent mail" />
      ) : candidates.isError ? (
        <Section>
          <SectionNote>Your recent mail couldn’t be loaded. You can skip this step.</SectionNote>
          <Action
            label="Try again"
            onPress={() => void retryMailRead(() => candidates.refetch())}
          />
        </Section>
      ) : !cards.length ? (
        <SectionNote>
          No mail from the last two weeks to check. Your agent learns from what you do instead.
        </SectionNote>
      ) : card ? (
        <Section title={`${cards.length - done + 1} of ${cards.length}`}>
          <SectionItem>
            <View style={{ gap: spacing.xs, paddingVertical: spacing.md }}>
              <Text style={{ color: theme.secondary, fontSize: 15 }} numberOfLines={1}>
                {card.senderName || card.sender}
              </Text>
              <Text style={{ color: theme.ink, fontSize: 17, fontWeight: "600" }} numberOfLines={2}>
                {card.subject || "No subject"}
              </Text>
              <Text style={{ color: theme.secondary, fontSize: 15 }} numberOfLines={3}>
                {card.snippet}
              </Text>
            </View>
          </SectionItem>
          <SectionItem>
            <Text
              accessibilityRole="header"
              style={{ color: theme.ink, fontSize: 17, paddingVertical: spacing.md }}
            >
              {card.wouldFlag
                ? "I would have flagged this. Right?"
                : "I would have let this wait. Right?"}
            </Text>
          </SectionItem>
          <Action label="Yes" onPress={() => answer(true)} />
          <Action label="No" onPress={() => answer(false)} />
        </Section>
      ) : (
        <SectionNote>Thanks. Your agent will start from these answers.</SectionNote>
      )}
    </MailSetupPage>
  );
}

const inboxGoals = ["Inbox zero", "Prioritize replies", "Stay on top of follow-ups"];
function ProfileEditor({
  initial,
  busy,
  save,
  forget,
}: {
  forget: (id: string) => void;
  initial: ManagedMailState;
  busy: boolean;
  save: (profile: ManagedMailProfile, ids: string[]) => void;
}) {
  const [p, setProfile] = useState(initial.profile);
  const [enabled, setEnabled] = useState(
    initial.lists.filter((l) => l.kind !== "custom" && l.enabled).map((l) => l.id),
  );
  const [customGoal, setCustomGoal] = useState(inboxGoals.includes(p.goal) ? "" : p.goal);
  const [writingGoal, setWritingGoal] = useState(!!p.goal && !inboxGoals.includes(p.goal));
  return (
    <>
      <InterruptChoice
        value={p.interrupt}
        onChange={(interrupt) => setProfile({ ...p, interrupt })}
      />
      <Section title="Instructions">
        <EnumChoice
          label="Inbox goal"
          icon="target"
          value={writingGoal ? "custom" : p.goal}
          options={[
            { value: "", label: "No goal" },
            ...inboxGoals.map((goal) => ({ value: goal, label: goal })),
            { value: "custom", label: "Write my own" },
          ]}
          onChange={(value) => {
            setWritingGoal(value === "custom");
            setProfile({ ...p, goal: value === "custom" ? customGoal : value });
          }}
        />
        {writingGoal && (
          <Field
            label="Custom goal"
            value={p.goal}
            maxLength={2000}
            onChangeText={(goal) => {
              setCustomGoal(goal);
              setProfile({ ...p, goal });
            }}
          />
        )}
        <Field
          label="What should your agent do?"
          compact={false}
          multiline
          value={p.instructions}
          maxLength={8000}
          onChangeText={(instructions) => setProfile({ ...p, instructions })}
        />
      </Section>
      <Section title="Lists">
        {initial.lists
          .filter((l) => l.kind !== "custom")
          .map((l) => (
            <ToggleRow
              key={l.id}
              label={l.title}
              detail={l.description}
              value={enabled.includes(l.id)}
              onChange={(on) =>
                setEnabled((current) =>
                  on ? [...current, l.id] : current.filter((id) => id !== l.id),
                )
              }
            />
          ))}
      </Section>
      {!!initial.appliedPreferences?.length && (
        <Section title="Learned preferences">
          {initial.appliedPreferences.map((preference) => (
            <View key={preference.id}>
              <SectionNote>{preference.summary}</SectionNote>
              <Action
                disabled={busy}
                label="Remove preference"
                onPress={() => forget(preference.id)}
              />
            </View>
          ))}
        </Section>
      )}
      <MailLearningSections />
      <HostSetup />
      <Action
        disabled={busy}
        label={initial.profile.setupComplete ? "Save settings" : "Finish setup"}
        onPress={() => save(p, enabled)}
      />
    </>
  );
}

function HostSetup() {
  const { api } = useMail();
  const q = useMailUpkeep(true);
  return (
    <Section title="Your agent">
      {q.data ? (
        <>
          {q.data.schedules.map((s) => (
            <View key={s.id}>
              <SectionNote>
                {s.label} ·{" "}
                {s.lastObservedAt
                  ? `Last check ${relativeTime(s.lastObservedAt)}`
                  : "Awaiting first check"}{" "}
                · {s.state}
              </SectionNote>
              {s.state === "active" && (
                <Action
                  label="Disconnect this agent"
                  onPress={() => {
                    const id = actionToast(
                      inOwnApp("mail", "Disconnecting agent…", "Disconnecting Mail agent…"),
                    ).loading();
                    void api
                      .cancelManagedMailHost(s.id, s.version)
                      .then(async () => {
                        await q.refetch();
                        actionToast(
                          inOwnApp("mail", "Agent disconnected", "Mail agent disconnected"),
                        ).success({ id });
                      })
                      .catch(() =>
                        actionToast("Couldn’t disconnect this agent. Refresh and try again.").error(
                          {
                            id,
                          },
                        ),
                      );
                  }}
                />
              )}
            </View>
          ))}
          <SectionNote>
            {q.data.schedules.some((s) => s.state === "active")
              ? `Your ${inOwnApp("mail", "agent", "Mail agent")} is connected. It reviews the inbox on its schedule.`
              : "Turn it on and it works in your own Claude or Codex. After its first run, Decisions and Inbox summary appear here."}
          </SectionNote>
          <Action
            label={
              q.data.schedules.some((s) => s.state === "active")
                ? "Change how often it runs"
                : inOwnApp("mail", "Turn on the agent", "Turn on the Mail agent")
            }
            onPress={() => router.push(turnOnPath(["mail"]))}
          />
        </>
      ) : q.isPending ? (
        <Placeholder label="Loading agent setup" />
      ) : (
        <Action label="Retry agent setup" onPress={() => void retryMailRead(() => q.refetch())} />
      )}
    </Section>
  );
}
