import type {
  MailThreadSummary,
  ManagedMailCandidate,
  ManagedMailDecision,
} from "@personal-os/domain";
import { managedReplyText } from "@personal-os/domain";
import { router } from "expo-router";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, Text, View } from "react-native";
import { toast } from "sonner-native";
import { DecisionGlint } from "../../components/decision-glint";
import { Action, Field } from "../../components/forms/form-rows";
import { SegmentedControl } from "../../components/forms/segmented-control";
import { Icon } from "../../components/icons";
import { RowActions } from "../../components/row-actions";
import { useTheme, workspaceColor } from "../../theme";
import { useMail, useMailThreadRead } from "../mail/data";
import { MailReader } from "../mail/reader";
import { mailChatDraft } from "../manager/conversation-draft";
import type { FinanceDecisionReply } from "./finance-decisions";
import { ReplyFieldPicker } from "./reply-field-picker";

const ownId = "write_my_own";
const ownReply = (): ManagedMailCandidate => ({
  id: ownId,
  label: "Write my own",
  segments: [{ kind: "freeform", value: "", label: "Your reply" }],
});
export type ReplyConfiguration = {
  candidates: ManagedMailCandidate[];
  selected: string;
  editing: boolean;
  dirty: boolean;
  revision: number;
  left: "tomorrow" | "custom" | "resolve" | "dismiss";
  days: string;
};
export function MailReplyCard({
  decision,
  configurations,
  onPending,
  replyRef,
  refresh,
}: {
  decision: ManagedMailDecision;
  configurations: Map<string, ReplyConfiguration>;
  onPending: (pending: boolean) => void;
  replyRef?: Ref<FinanceDecisionReply> | undefined;
  refresh: () => Promise<void>;
}) {
  const { api, timeZone, owner } = useMail();
  const theme = useTheme();
  const saved = configurations.get(decision.threadId);
  const initial = saved?.dirty || saved?.revision === decision.version ? saved : undefined;
  const [candidates, setCandidates] = useState(initial?.candidates ?? decision.candidates);
  const [selected, setSelected] = useState(
    initial?.selected ?? decision.candidates[0]?.id ?? ownId,
  );
  const [editing, setEditing] = useState(initial?.editing ?? false);
  const [dirty, setDirty] = useState(initial?.dirty ?? false);
  const [revision, setRevision] = useState(initial?.revision ?? decision.version);
  const [pending, setPending] = useState(false);
  const [thread, setThread] = useState<MailThreadSummary | null>(null);
  const readThread = useMailThreadRead();
  const busy = useRef(false);
  const [left, setLeft] = useState<ReplyConfiguration["left"]>(initial?.left ?? "tomorrow");
  const [days, setDays] = useState(initial?.days ?? "3");
  const duration = left === "custom" ? Number(days) : 1;
  const leftReady = left !== "custom" || (/^\d+$/.test(days) && duration >= 1 && duration <= 365);
  const leftLabel = {
    tomorrow: "Tomorrow",
    custom: leftReady ? `In ${duration} ${duration === 1 ? "day" : "days"}` : "Snooze",
    resolve: "Handled",
    dismiss: "Dismiss",
  }[left];
  const cardWidth = useRef(360);
  const drag = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    configurations.set(decision.threadId, {
      candidates,
      selected,
      editing,
      dirty,
      revision,
      left,
      days,
    });
  }, [
    configurations,
    decision.threadId,
    candidates,
    selected,
    editing,
    dirty,
    revision,
    left,
    days,
  ]);
  const choices = candidates.some((c) => c.id === ownId) ? candidates : [...candidates, ownReply()];
  const active = choices.find((c) => c.id === selected) ?? choices[0] ?? ownReply();
  const body = managedReplyText(active);
  const complete =
    !!body.trim() && active.segments.every((s) => s.kind === "text" || s.value.trim().length > 0);
  const canSend = complete && decision.recipients.length > 0 && revision === decision.version;
  useEffect(() => {
    if (!dirty && !busy.current) {
      setCandidates(decision.candidates);
      setRevision(decision.version);
    }
  }, [decision, dirty]);
  useImperativeHandle(replyRef, () => ({
    id: `managed-mail:${owner}:${decision.threadId}:${decision.version}`,
    run: async () => "unconfirmed",
  }));
  function change(index: number, value: string, freeform = false) {
    setDirty(true);
    setCandidates(
      choices.map((c) =>
        c.id === active.id
          ? {
              ...c,
              segments: c.segments.map((s, i) =>
                i === index
                  ? { ...s, value, ...(freeform ? { kind: "freeform" as const } : {}) }
                  : s,
              ),
            }
          : c,
      ),
    );
  }
  const mutable = !decision.consequential && decision.urgency !== "urgent";
  async function act(action: "save" | "send" | "snooze" | "dismiss" | "resolve" | "not_this_kind") {
    if (busy.current || (action === "send" && !canSend)) return;
    busy.current = true;
    setPending(true);
    onPending(true);
    const id = toast.loading(action === "send" ? "Sending reply…" : "Saving decision…");
    try {
      let version = revision;
      if (dirty) {
        const saved = await api.updateManagedMailDecision(decision.threadId, {
          action: "edit",
          expectedVersion: version,
          candidates,
        });
        version = saved.version;
        setRevision(version);
        setDirty(false);
      }
      if (action === "send")
        await api.sendManagedMailDecision(decision.threadId, {
          expectedVersion: version,
          candidateId: active.id,
          body,
        });
      else if (action !== "save")
        await api.updateManagedMailDecision(decision.threadId, {
          expectedVersion: version,
          action,
          ...(action === "snooze" && duration !== 1 ? { days: duration } : {}),
        });
      await refresh();
      toast.success(
        {
          save: "Draft saved",
          send: "Reply sent",
          snooze: duration === 1 ? "Hidden until tomorrow" : `Snoozed for ${duration} days`,
          dismiss: "Decision dismissed",
          resolve: "Marked as handled",
          not_this_kind: "Won’t ask about this kind again",
        }[action],
        action === "not_this_kind"
          ? { id, description: "Change this under Mail settings, Learned preferences." }
          : { id },
      );
    } catch (error) {
      toast.error(
        action === "send"
          ? "Delivery is unconfirmed. Check Sent Mail before retrying."
          : action === "not_this_kind" && error instanceof Error && error.message
            ? error.message
            : "Couldn’t save this decision. Check for updated mail.",
        { id },
      );
      await refresh();
    } finally {
      busy.current = false;
      setPending(false);
      onPending(false);
      drag.setValue(0);
    }
  }
  const defer = () => {
    if (leftReady) void act(left === "resolve" || left === "dismiss" ? left : "snooze");
  };
  const restore = () => Animated.spring(drag, { toValue: 0, useNativeDriver: false }).start();
  const choosingReply = useRef(false);
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      !choosingReply.current &&
      !pending &&
      Math.abs(g.dx) > 14 &&
      Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
    onPanResponderMove: (_, g) => drag.setValue(g.dx),
    onPanResponderTerminate: restore,
    onPanResponderRelease: (_, g) => {
      if (
        Math.abs(g.dx) < 88 ||
        Math.abs(g.dy) * 1.4 > Math.abs(g.dx) ||
        (g.dx < 0 ? !leftReady : !canSend)
      )
        return restore();
      Animated.timing(drag, {
        toValue: Math.sign(g.dx) * (cardWidth.current + 24),
        duration: 160,
        useNativeDriver: false,
      }).start();
      if (g.dx < 0) defer();
      else if (canSend) void act("send");
    },
  });
  const accent = workspaceColor(theme, "mail");
  return (
    <Animated.View
      {...pan.panHandlers}
      onLayout={(e) => {
        cardWidth.current = e.nativeEvent.layout.width;
      }}
      style={{
        padding: 18,
        gap: 12,
        borderRadius: 18,
        backgroundColor: theme.surface,
        transform: [
          { translateX: drag },
          {
            rotate: drag.interpolate({
              inputRange: [-180, 0, 180],
              outputRange: ["-5deg", "0deg", "5deg"],
              extrapolate: "clamp",
            }),
          },
        ],
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: theme.ink, fontSize: 24, fontWeight: "700" }}
      >
        {decision.title}
      </Text>
      <Text style={{ color: theme.ink, fontSize: 16, lineHeight: 22 }}>{decision.summary}</Text>
      <Text style={{ color: theme.secondary }}>{decision.evidence}</Text>
      {dirty && revision !== decision.version && (
        <View>
          <Text style={{ color: theme.secondary }}>
            New mail changed this decision. Review the updated conversation before using your edits.
          </Text>
          <Action
            label="Use my reply with updated conversation"
            onPress={() => {
              const previous = { ...active, id: ownId, label: "Write my own" };
              setCandidates([...decision.candidates.filter((c) => c.id !== ownId), previous]);
              setSelected(ownId);
              setRevision(decision.version);
            }}
          />
        </View>
      )}
      {thread && (
        <MailReader
          thread={thread}
          sourceMessageId={decision.sourceMessageId}
          close={() => setThread(null)}
        />
      )}
      <View style={{ borderTopWidth: 1, borderColor: theme.line, paddingTop: 12, gap: 8 }}>
        <View
          onTouchStart={() => {
            choosingReply.current = true;
          }}
          onTouchEnd={() => {
            choosingReply.current = false;
          }}
          onTouchCancel={() => {
            choosingReply.current = false;
          }}
        >
          <SegmentedControl
            label="Reply choices"
            value={active.id}
            options={choices}
            disabled={pending}
            onChange={(id) => {
              setSelected(id);
              setEditing(false);
            }}
          />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ flex: 1, color: theme.secondary, fontSize: 14 }}>
            {decision.recipients.length ? `To ${decision.recipients.join(", ")}` : "No recipient"}
          </Text>
          <RowActions
            label="Reply options"
            placement="header"
            actions={[
              {
                id: "source",
                label: "View conversation",
                icon: "mail",
                onPress: () => void readThread(decision.threadId).then(setThread),
              },
              ...(!replyRef
                ? [
                    {
                      id: "ask",
                      label: "Ask agent",
                      icon: "comment" as const,
                      onPress: () => {
                        mailChatDraft.forOwner(owner).link({
                          key: `mail-decision:${decision.threadId}@${decision.version}`,
                          id: `managed-mail:${owner}:${decision.threadId}:${decision.version}`,
                          label: decision.title,
                        });
                        router.push("/mail/chat");
                      },
                    },
                  ]
                : []),
              {
                id: "edit",
                label: "Edit reply",
                icon: "edit",
                disabled: pending,
                onPress: () => setEditing(true),
              },
              ...(dirty
                ? [
                    {
                      id: "save",
                      label: "Save draft",
                      icon: "check" as const,
                      disabled: pending,
                      onPress: () => void act("save"),
                    },
                  ]
                : []),
            ]}
          />
        </View>
        {!editing && (active.segments.length > 1 || active.segments[0]?.kind === "text") && (
          <Text style={{ color: theme.ink, fontSize: 16, lineHeight: 22 }}>
            {managedReplyText({
              ...active,
              segments: active.segments.map((s) =>
                s.value || s.kind === "text"
                  ? s
                  : { ...s, kind: "text", value: `[${s.label ?? s.kind}]` },
              ),
            })}
          </Text>
        )}
        {active.segments.map((s, i) => {
          const label =
            s.label ||
            (s.kind === "text"
              ? "Reply text"
              : s.kind === "freeform"
                ? "Your reply"
                : s.kind === "date"
                  ? "Date"
                  : "Time");
          // Each field has a fixed position within this version of the candidate.
          const fieldKey = `${active.id}-field-${i}`;
          if (s.kind === "text" && !editing) return null;
          if (s.kind === "date" || s.kind === "time")
            return (
              <View key={fieldKey}>
                <ReplyFieldPicker
                  label={label}
                  mode={s.kind}
                  timeZone={timeZone}
                  value={s.value}
                  onChange={(v) => change(i, v)}
                  disabled={pending}
                />
                <Action
                  label="Write instead"
                  disabled={pending}
                  onPress={() => change(i, "", true)}
                />
              </View>
            );
          return (
            <Field
              compact={false}
              label={label}
              key={fieldKey}
              multiline
              placeholder={active.id === ownId ? "Type your reply…" : undefined}
              editable={!pending}
              style={{ backgroundColor: theme.canvas, borderRadius: 8, padding: 10, minHeight: 60 }}
              value={s.value}
              onChangeText={(v) => change(i, v)}
            />
          );
        })}
      </View>
      {left === "custom" && (
        <Field
          label="Days (1–365)"
          keyboardType="number-pad"
          value={days}
          maxLength={3}
          editable={!pending}
          onChangeText={setDays}
        />
      )}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            backgroundColor: theme.canvas,
            borderRadius: 12,
            alignItems: "center",
          }}
        >
          <Pressable
            accessibilityRole="button"
            disabled={pending || !leftReady}
            onPress={defer}
            style={{ flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: theme.ink, fontWeight: "600" }}>{leftLabel}</Text>
          </Pressable>
          <RowActions
            chevron
            placement="header"
            label="Configure left swipe"
            actions={(
              [
                {
                  id: "tomorrow",
                  label: "Tomorrow",
                  icon: "clock",
                  onPress: () => setLeft("tomorrow"),
                },
                {
                  id: "custom",
                  label: "Choose days…",
                  icon: "clock",
                  onPress: () => setLeft("custom"),
                },
                {
                  id: "resolve",
                  label: "Already handled",
                  icon: "check",
                  onPress: () => setLeft("resolve"),
                },
                {
                  id: "dismiss",
                  label: "Dismiss permanently",
                  icon: "trash",
                  destructive: true,
                  onPress: () => setLeft("dismiss"),
                },
                {
                  // Acts at once: dismisses this card and remembers the kind and sender.
                  id: "not_this_kind",
                  label: "Not this kind",
                  icon: "cancel",
                  destructive: true,
                  onPress: () => void act("not_this_kind"),
                },
              ] as const
            )
              // Important decisions keep asking, so muting their kind is never offered.
              .filter((a) => a.id !== "not_this_kind" || mutable)
              .map((a) => ({ ...a, disabled: pending }))}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          disabled={pending || !canSend}
          onPress={() => void act("send")}
          style={{
            flex: 1,
            minHeight: 46,
            borderRadius: 12,
            backgroundColor: accent,
            opacity: pending || !canSend ? 0.4 : 1,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <Text style={{ color: theme.canvas, fontWeight: "700" }}>Send</Text>
          <Icon name="chevron" size={15} color={theme.canvas} />
        </Pressable>
      </View>
      <DecisionGlint color={accent} radius={18} />
    </Animated.View>
  );
}
