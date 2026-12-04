import type { MailThreadSummary, ManagedMailProfile, ManagedMailState } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Share, Text, View } from "react-native";
import { toast } from "sonner-native";
import { EnumChoice } from "../../components/forms/enum-choice";
import {
  Action,
  Field,
  NavigationRow,
  Section,
  SectionItem,
  SectionNote,
  ToggleRow,
} from "../../components/forms/form-rows";
import { Screen } from "../../components/screen";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { spacing, useTheme } from "../../theme";
import {
  confirmMailRead,
  managedMailKey,
  retryMailRead,
  useMail,
  useMailRevalidation,
  useMailThreadRead,
} from "./data";
import { MailListEditor } from "./list-controls";
import { MailReader } from "./reader";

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
  const setup = settings || state.data?.profile.setupComplete === false;
  return (
    <SettingsAccentProvider workspace="mail">
      <Stack.Screen options={{ title: installing || setup ? "Setup" : list ? "List" : "Lists" }} />
      <Screen onRefresh={() => confirmMailRead(state.refetch())}>
        <View style={{ gap: spacing.sm }}>
          {state.isPending ? (
            <ActivityIndicator accessibilityLabel="Loading Manage Mail" />
          ) : !state.data ? (
            <Action
              label="Retry loading Manage Mail"
              onPress={() => void retryMailRead(() => state.refetch())}
            />
          ) : setup ? (
            <ProfileEditor
              installing={installing}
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
            <HostSetup />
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
              <NavigationRow
                label="Review decisions"
                icon="mail"
                onPress={() => router.push("/mail/decisions")}
              />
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
      </Screen>
    </SettingsAccentProvider>
  );
}
const levels = ["quiet", "balanced", "proactive"] as const;
const levelOptions = levels.map((value) => ({
  value,
  label: value[0]?.toUpperCase() + value.slice(1),
}));
const choices = {
  flag: ["Explicit requests", "Likely obligations", "Plausible concerns"],
  alerts: ["Immediate deadlines", "Time-sensitive consequences", "Early opportunities"],
  followUp: ["Missed promises", "Stalled conversations", "Before opportunities close"],
} as const;
function ProfileEditor({
  initial,
  installing,
  busy,
  save,
  forget,
}: {
  installing: boolean;
  forget: (id: string) => void;
  initial: ManagedMailState;
  busy: boolean;
  save: (profile: ManagedMailProfile, ids: string[]) => void;
}) {
  const [p, setProfile] = useState(initial.profile);
  const [enabled, setEnabled] = useState(
    initial.lists.filter((l) => l.kind !== "custom" && l.enabled).map((l) => l.id),
  );
  return (
    <>
      <Section title="Manage Mail profile">
        <EnumChoice
          label="Profile"
          value={p.preset}
          options={levelOptions}
          onChange={(value) => {
            const level = levels.find((l) => l === value);
            if (level)
              setProfile({ ...p, preset: level, flag: level, alerts: level, followUp: level });
          }}
        />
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
      <Section title="Inbox goals">
        <Field
          label="Inbox goal"
          value={p.goal}
          maxLength={2000}
          onChangeText={(goal) => setProfile({ ...p, goal })}
        />
        <Field
          label="Standing instructions"
          multiline
          value={p.instructions}
          maxLength={8000}
          onChangeText={(instructions) => setProfile({ ...p, instructions })}
        />
      </Section>
      <Section title="Starter lists">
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
      {!installing && <HostSetup />}
      <SectionItem>
        <Action
          disabled={busy}
          label={
            installing
              ? "Continue to automation"
              : initial.profile.setupComplete
                ? "Save preferences"
                : "Finish setup"
          }
          onPress={() => save(p, enabled)}
        />
      </SectionItem>
    </>
  );
}

function HostSetup() {
  const { api, owner } = useMail();
  const q = useQuery({
    queryKey: ["mail", owner, "managed-hosts"],
    queryFn: () => api.getManagedMailHostSetup(),
    enabled: !!owner,
  });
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
              ? "Use your registered host to run maintenance."
              : "Share these instructions with your agent to schedule inbox reviews. Its updates will appear in your inbox."}
          </SectionNote>
          <Action
            label="Share installation instructions"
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
                style={{ color: theme.ink, fontSize: 15, lineHeight: 22, paddingVertical: spacing.md }}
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
