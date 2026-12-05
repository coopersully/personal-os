import { ApiClientError } from "@personal-os/api-client";
import type { MailThreadSummary, ManagedMailProfile, ManagedMailState } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { type PropsWithChildren, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Share, Text, View } from "react-native";
import { toast } from "sonner-native";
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
import { Screen } from "../../components/screen";
import { SettingsAccentProvider, useSettingsAccent } from "../../components/settings-accent";
import { SettingDetail } from "../../components/settings-row-content";
import { SetupAvatarMotion } from "../../components/setup-avatar";
import { spacing, useTheme } from "../../theme";
import {
  confirmMailRead,
  managedMailKey,
  retryMailRead,
  useMail,
  useMailRevalidation,
  useMailThreadRead,
  useMailUpkeep,
} from "./data";
import { MailListEditor } from "./list-controls";
import { MailReader } from "./reader";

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
    const id = toast.loading("Saving Mail changes…");
    try {
      await operation();
      await client.invalidateQueries({ queryKey: ["mail", owner] });
      await client.invalidateQueries({ queryKey: ["decisions", owner] });
      toast.success(success, { id });
    } catch {
      toast.error("Couldn’t confirm the Mail change. Refresh and try again.", { id });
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
        .catch(() => toast.error("Couldn’t mark this list as read."));
  }, [api, client, list, owner]);
  const installing = params.view === "automation";
  const [started, setStarted] = useState(false);
  const [returnToLists, setReturnToLists] = useState(false);
  const hosts = useMailUpkeep(installing && started);
  const installed = hosts.data?.schedules.some((s) => s.state === "active");
  async function checkHost() {
    const id = toast.loading("Checking Mail connection…");
    try {
      const result = await hosts.refetch({ throwOnError: true });
      if (result.data?.schedules.some((s) => s.state === "active"))
        toast.success("Mail upkeep connected", { id });
      else toast.info("Waiting for your Mail host to register", { id });
    } catch {
      toast.error("Couldn’t check the Mail connection.", {
        id,
        action: { label: "Retry", onClick: () => void checkHost() },
      });
    }
  }
  const setup = settings || state.data?.profile.setupComplete === false;
  const Container = installing ? SetupAvatarMotion : Screen;
  return (
    <SettingsAccentProvider workspace="mail">
      <Stack.Screen options={{ title: installing || setup ? "Setup" : list ? "List" : "Lists" }} />
      <Container {...(installing ? {} : { onRefresh: () => confirmMailRead(state.refetch()) })}>
        <View style={{ gap: spacing.sm, ...(installing ? { flex: 1 } : {}) }}>
          {installing && !started ? (
            <MailSetupPage
              step={0}
              title="Inbox upkeep"
              label="Continue"
              next={() => setStarted(true)}
            >
              <Section title="What to expect">
                {(
                  [
                    ["inbox", "Choose what gets flagged and sorted into lists."],
                    ["reply", "Review draft replies before sending."],
                    [
                      "comment",
                      "Chat in Mail. If your agent is away, it replies at the next review.",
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
              <Text style={{ color: theme.secondary, fontSize: 15, lineHeight: 21 }}>
                Connect your existing subscription during setup.
              </Text>
            </MailSetupPage>
          ) : installing && !state.data ? (
            <MailSetupPage
              step={1}
              title="Preferences"
              back={() => setStarted(false)}
              label="Try again"
              disabled={state.isFetching}
              next={() => void retryMailRead(() => state.refetch())}
            >
              {state.isFetching ? (
                <ActivityIndicator accessibilityLabel="Loading Manage Mail" />
              ) : (
                <SectionNote>
                  {state.error instanceof ApiClientError &&
                  state.error.status === 404 &&
                  state.error.code === "not_found"
                    ? "Mail upkeep isn’t available on this server yet."
                    : "Your preferences couldn’t be loaded."}
                </SectionNote>
              )}
            </MailSetupPage>
          ) : state.isPending ? (
            <ActivityIndicator accessibilityLabel="Loading Manage Mail" />
          ) : !state.data ? (
            <Section title="Mail setup unavailable">
              <SectionNote>
                Your preferences could not be loaded. You can try again here.
              </SectionNote>
              <Action
                label="Retry loading Mail preferences"
                onPress={() => void retryMailRead(() => state.refetch())}
              />
            </Section>
          ) : setup ? (
            <ProfileEditor
              installing={installing}
              initialStep={returnToLists ? "lists" : "profile"}
              back={() => {
                setReturnToLists(false);
                setStarted(false);
              }}
              initial={state.data}
              busy={busy}
              forget={(id) =>
                void act(() => api.removeManagedMailPreference(id), "Preference removed")
              }
              save={(profile, ids) =>
                void act(async () => {
                  await api.updateManagedMailProfile({
                    ...profile,
                    enabledListIds: ids,
                    setupComplete: true,
                  });
                  setSettings(false);
                }, "Mail preferences saved")
              }
            />
          ) : installing ? (
            <MailSetupPage
              step={3}
              title="Connect agent"
              back={() => {
                setReturnToLists(true);
                setSettings(true);
              }}
              label={installed ? "Open Mail chat" : "Check connection"}
              next={() => {
                if (installed) {
                  router.replace("/mail/chat");
                  return;
                }
                void checkHost();
              }}
            >
              <HostSetup />
            </MailSetupPage>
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
              <Text style={{ color: theme.secondary }}>
                Updated {new Date(list.updatedAt).toLocaleString()}
              </Text>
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
                      label={l.title + " · " + l.messages.length + (l.read ? "" : " · Unread")}
                      icon="mail"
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
                  onPress={() => router.push("/mail/decisions")}
                />
              )}
              <NavigationRow
                label="Manage Mail settings"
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
const levels = ["quiet", "balanced", "proactive"] as const;
const profiles = [
  { value: "quiet", label: "Quiet", detail: "Flag explicit requests and missed promises." },
  { value: "balanced", label: "Balanced", detail: "Flag likely obligations and stalled replies." },
  {
    value: "proactive",
    label: "Proactive",
    detail: "Flag possible concerns and suggest earlier follow-ups.",
  },
] as const;
const inboxGoals = ["Inbox zero", "Prioritize replies", "Stay on top of follow-ups"];
const choices = {
  flag: ["Explicit requests", "Likely obligations", "Plausible concerns"],
  alerts: ["Immediate deadlines", "Time-sensitive consequences", "Early opportunities"],
  followUp: ["Missed promises", "Stalled conversations", "Before opportunities close"],
} as const;
function ProfileEditor({
  initial,
  initialStep,
  installing,
  back,
  busy,
  save,
  forget,
}: {
  installing: boolean;
  back: () => void;
  forget: (id: string) => void;
  initial: ManagedMailState;
  initialStep: "profile" | "lists";
  busy: boolean;
  save: (profile: ManagedMailProfile, ids: string[]) => void;
}) {
  const [step, setStep] = useState(initialStep);
  const [p, setProfile] = useState(initial.profile);
  const [enabled, setEnabled] = useState(
    initial.lists.filter((l) => l.kind !== "custom" && l.enabled).map((l) => l.id),
  );
  const theme = useTheme();
  const accent = useSettingsAccent();
  const [customGoal, setCustomGoal] = useState(inboxGoals.includes(p.goal) ? "" : p.goal);
  const [writingGoal, setWritingGoal] = useState(!!p.goal && !inboxGoals.includes(p.goal));
  const fields = (
    <>
      {(!installing || step === "profile") && (
        <>
          <Section title="Review profile">
            {profiles.map(({ value, label, detail }) => (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityHint={detail}
                accessibilityState={{ checked: value === p.preset }}
                style={formRow}
                onPress={() =>
                  setProfile({ ...p, preset: value, flag: value, alerts: value, followUp: value })
                }
              >
                <View style={{ flex: 1, gap: spacing.xs }}>
                  <Text style={{ color: theme.ink, fontSize: 17 }}>{label}</Text>
                  <SettingDetail>{detail}</SettingDetail>
                </View>
                {value === p.preset && <Icon name="check" color={accent} size={20} />}
              </Pressable>
            ))}
          </Section>
          <Section title="Review settings">
            {(["flag", "alerts", "followUp"] as const).map((key) => (
              <EnumChoice
                key={key}
                label={
                  {
                    flag: "What gets flagged",
                    alerts: "When to alert me",
                    followUp: "When to follow up",
                  }[key]
                }
                value={p[key]}
                options={levels.map((value, i) => ({ value, label: choices[key][i] as string }))}
                onChange={(value) => {
                  const level = levels.find((l) => l === value);
                  if (level) setProfile({ ...p, [key]: level });
                }}
              />
            ))}
          </Section>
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
              label="What should the agent do?"
              multiline
              value={p.instructions}
              maxLength={8000}
              onChangeText={(instructions) => setProfile({ ...p, instructions })}
            />
          </Section>
        </>
      )}
      {(!installing || step === "lists") && (
        <Section title={installing ? undefined : "Starter lists"}>
          {installing && (
            <SectionNote>
              Choose the lists your agent keeps up to date. You can change these later.
            </SectionNote>
          )}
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
      )}
      {!installing && !!initial.appliedPreferences?.length && (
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
      {!installing && <HostSetup />}
      {!installing && (
        <SectionItem>
          <Action
            disabled={busy}
            label={initial.profile.setupComplete ? "Save preferences" : "Finish setup"}
            onPress={() => save(p, enabled)}
          />
        </SectionItem>
      )}
    </>
  );
  if (!installing) return fields;
  return (
    <MailSetupPage
      step={step === "profile" ? 1 : 2}
      title={step === "profile" ? "Preferences" : "Starter lists"}
      back={step === "lists" ? () => setStep("profile") : back}
      label={step === "profile" ? "Choose lists" : "Connect Mail agent"}
      disabled={busy}
      next={() => (step === "profile" ? setStep("lists") : save(p, enabled))}
    >
      {fields}
    </MailSetupPage>
  );
}

function HostSetup() {
  const { api } = useMail();
  const q = useMailUpkeep(true);
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  return (
    <Section title="Automation">
      {q.data ? (
        <>
          {q.data.schedules.map((s) => (
            <View key={s.id}>
              <SectionNote>
                {s.label} ·{" "}
                {s.lastObservedAt
                  ? "Last check " + new Date(s.lastObservedAt).toLocaleString()
                  : "Awaiting first check"}{" "}
                · {s.state}
              </SectionNote>
              {s.state === "active" && (
                <Action
                  label="Disconnect this host"
                  onPress={() => {
                    const id = toast.loading("Disconnecting Mail host…");
                    void api
                      .cancelManagedMailHost(s.id, s.version)
                      .then(async () => {
                        await q.refetch();
                        toast.success("Mail host disconnected", { id });
                      })
                      .catch(() =>
                        toast.error("Couldn’t disconnect this host. Refresh and try again.", {
                          id,
                        }),
                      );
                  }}
                />
              )}
            </View>
          ))}
          <SectionNote>
            {q.data.schedules.some((s) => s.state === "active")
              ? "Mail upkeep is connected. Your agent will review the inbox on its schedule."
              : "Start a dedicated Mail chat in your subscription host and give it these instructions. Once it registers the schedule, Decisions and Inbox summary appear here."}
          </SectionNote>
          <Action
            label="Share Mail setup instructions"
            onPress={() =>
              void Share.share({ message: q.data.bootstrap }).catch(() =>
                toast.error("Couldn’t share instructions."),
              )
            }
          />
          <Action
            label={expanded ? "Hide instructions" : "View instructions"}
            onPress={() => setExpanded(!expanded)}
          />
          {expanded && (
            <SectionItem>
              <Text
                selectable
                style={{
                  color: theme.ink,
                  fontSize: 15,
                  lineHeight: 22,
                  paddingVertical: spacing.md,
                }}
              >
                {q.data.bootstrap}
              </Text>
            </SectionItem>
          )}
        </>
      ) : q.isPending ? (
        <ActivityIndicator accessibilityLabel="Loading automation setup" />
      ) : (
        <Action
          label="Retry automation setup"
          onPress={() => void retryMailRead(() => q.refetch())}
        />
      )}
    </Section>
  );
}
