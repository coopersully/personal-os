import { ApiClientError } from "@personal-os/api-client";
import type {
  MailThreadSummary,
  ManagedMailCandidate,
  ManagedMailDecision,
  ManagedMailState,
} from "@personal-os/domain";
import { isPreparedManagedReply, managedReplyText } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, Text, View } from "react-native";
import { actionToast, confirmWithUndo, dismissToast } from "../../components/action-toast";
import { Action, Field } from "../../components/forms/form-rows";
import { SegmentedControl } from "../../components/forms/segmented-control";
import { Icon } from "../../components/icons";
import { RowActions } from "../../components/row-actions";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { managedMailKey, useMail, useMailThreadRead } from "../mail/data";
import { sendNotAccepted } from "../mail/draft-logic";
import { MailReader } from "../mail/reader";
import { mailChatDraft } from "../manager/conversation-draft";
import type { FinanceDecisionReply } from "./finance-decisions";
import { matchesManagedReply, replyDelivery } from "./managed-reply-delivery";
import { ReplyFieldPicker } from "./reply-field-picker";

function sendFailure(error: unknown) {
  // A conflict can also happen while settling an already delivered reply.
  const checkSent = "Check Sent Mail before retrying.";
  if (error instanceof ApiClientError) {
    if (error.code === "conflict") return { title: "Mail changed", description: checkSent };
    if (sendNotAccepted(error)) {
      return {
        rejected: true,
        title: "Reply not sent",
        description: "Your mail provider declined the reply.",
      };
    }
    if (error.details === undefined) {
      if (error.code === "invalid_request" && error.status === 400) {
        return {
          rejected: true,
          title: "Reply not sent",
          description: "Check the recipients and reply fields.",
        };
      }
      if (error.code === "unauthorized" || error.code === "forbidden") {
        return { rejected: true, title: "Reply not sent", description: "Check your Mail access." };
      }
    }
  }
  return { title: "Delivery is unconfirmed", description: checkSent };
}

const ownId = "write_my_own";
const ownReply = (value = ""): ManagedMailCandidate => ({
  id: ownId,
  label: "Write my own",
  segments: [{ kind: "freeform", value, label: "Your reply" }],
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
  onEdited,
  onPending,
  replyRef,
  refresh,
}: {
  decision: ManagedMailDecision;
  configurations: Map<string, ReplyConfiguration>;
  onEdited: (updated: ManagedMailDecision) => void;
  onPending: (pending: boolean) => void;
  replyRef?: Ref<FinanceDecisionReply> | undefined;
  refresh: () => Promise<void>;
}) {
  const { api, timeZone, owner } = useMail();
  const { session } = useAuth();
  const epoch = session.epoch();
  const current = () => !!owner && session.epoch() === epoch;
  const client = useQueryClient();
  // The edit response is authoritative even if the queue refresh stalls. Only
  // advance a still-visible open decision in the same signed-in Mail queue.
  function publishEdit(next: ManagedMailDecision) {
    if (!current() || next.threadId !== decision.threadId || next.state !== "open") return;
    const updated = client.setQueryData<ManagedMailState>(managedMailKey(owner), (state) => {
      if (!state) return;
      const previous = state.decisions.find((row) => row.threadId === next.threadId);
      if (previous?.state !== "open" || previous.version >= next.version) return;
      return { ...state, decisions: state.decisions.map((row) => (row === previous ? next : row)) };
    });
    if (updated) onEdited(next);
  }
  const theme = useTheme();
  const direct = isPreparedManagedReply(decision);
  const deadline = decision.deadlineAt ? (
    <Text style={{ color: theme.secondary }}>
      Reply by{" "}
      {new Intl.DateTimeFormat("en-US", {
        timeZone,
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(decision.deadlineAt))}
    </Text>
  ) : null;
  const saved = configurations.get(decision.threadId);
  const initial = saved?.dirty || saved?.revision === decision.version ? saved : undefined;
  const [candidates, setCandidates] = useState(initial?.candidates ?? decision.candidates);
  const [selected, setSelected] = useState(
    initial?.selected ?? (direct ? ownId : (decision.candidates[0]?.id ?? ownId)),
  );
  const [editing, setEditing] = useState(initial?.editing ?? false);
  const [dirty, setDirty] = useState(initial?.dirty ?? false);
  const [revision, setRevision] = useState(initial?.revision ?? decision.version);
  const [pending, setPending] = useState(false);
  const [reviewVersion, setReviewVersion] = useState<number | null>(null);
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
  const body = managedReplyText(active).trim();
  const complete =
    !!body && active.segments.every((s) => s.kind === "text" || s.value.trim().length > 0);
  const [recovery, setRecovery] = useState<{ revision: number; unclaimed: boolean } | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  const delivery = replyDelivery(owner ?? "", decision.threadId, revision);
  // Refresh is a follow-up read. Its failure never changes a confirmed write.
  function sync() {
    if (!current()) return;
    void refresh().catch(() => undefined);
    void client.invalidateQueries({ queryKey: ["today", owner, "glance"] }).catch(() => undefined);
  }
  async function checkDelivery() {
    try {
      const state = await delivery.check(await api.listMailDrafts(), body, decision.recipients);
      if (!current()) return false;
      if (state === "sent") setSent(revision);
      setRecovery(state === "ready" ? null : { revision, unclaimed: state === "unclaimed" });
      return state === "ready";
    } catch {
      if (current()) setRecovery({ revision, unclaimed: false });
      return false;
    }
  }
  async function checkAgain() {
    if (!current() || busy.current) return;
    busy.current = true;
    setPending(true);
    onPending(true);
    const id = actionToast("Checking delivery…").loading();
    try {
      const ready = await checkDelivery();
      sync();
      if (!current()) return void dismissToast(id);
      if (ready) actionToast("Ready for review").success({ id });
      else
        actionToast("Check Mail").info({
          id,
          description: "Check Sent Mail and open Drafts to review delivery.",
        });
    } finally {
      busy.current = false;
      setPending(false);
      onPending(false);
    }
  }
  const ready =
    complete &&
    decision.recipients.length > 0 &&
    revision === decision.version &&
    decision.state === "open";
  const savedDraft = decision.candidates.find((c) => c.id === ownId);
  const prepared = ready && savedDraft && managedReplyText(savedDraft).trim() === body;
  const reviewing = prepared && reviewVersion === revision;
  const canCancel =
    prepared && recovery?.revision === revision && recovery.unclaimed && sent !== revision;
  async function cancelSend() {
    if (!current() || busy.current || !canCancel) return;
    busy.current = true;
    setPending(true);
    onPending(true);
    const id = actionToast("Cancelling send…").loading();
    try {
      // A send may have acquired the claim since the last read. Mail's versioned
      // edit serializes with that claim and refuses a sending, uncertain or sent draft.
      const state = await delivery.check(await api.listMailDrafts(), body, decision.recipients);
      if (!current()) return void dismissToast(id);
      if (state !== "unclaimed") throw new Error("Mail changed");
      const next = await api.updateManagedMailDecision(decision.threadId, {
        action: "edit",
        expectedVersion: revision,
        candidates: decision.candidates,
      });
      if (!matchesManagedReply(decision, next, body, revision + 1, "open"))
        throw new Error("Revision not confirmed");
      await delivery.clear().catch(() => undefined);
      if (!current()) return void dismissToast(id);
      publishEdit(next);
      setRecovery(null);
      setRevision(next.version);
      // Never replace unsaved local fields with the server copy.
      if (!dirty) {
        setCandidates(next.candidates);
        setReviewVersion(next.version);
      }
      actionToast("Send cancelled").success({
        id,
        description: "Review your reply before sending.",
      });
    } catch {
      if (!current()) return void dismissToast(id);
      setRecovery({ revision, unclaimed: false });
      actionToast("Couldn’t confirm cancellation").error({
        id,
        description: "Check Sent Mail and Drafts before trying again.",
      });
    } finally {
      sync();
      busy.current = false;
      setPending(false);
      onPending(false);
    }
  }
  useEffect(() => {
    if (!dirty && !pending && decision.version >= revision) {
      setCandidates(decision.candidates);
      setRevision(decision.version);
      if (decision.version !== revision && direct) setSelected(ownId);
      else if (decision.version !== revision && !savedDraft && selected === ownId) {
        setSelected(decision.candidates[0]?.id ?? ownId);
      }
    }
  }, [decision, direct, dirty, pending, revision, savedDraft, selected]);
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
  // Mail retains the person's own reply across agent revisions. A swipe prepares that
  // private reply only. Sending is a separate action on the exact saved revision.
  async function prepare() {
    if (!current() || busy.current || !ready) return;
    if (prepared) {
      busy.current = true;
      setPending(true);
      onPending(true);
      try {
        if (await checkDelivery()) setReviewVersion(revision);
      } finally {
        busy.current = false;
        setPending(false);
        onPending(false);
      }
      return;
    }
    const own = candidates.find((c) => c.id === ownId);
    if (
      active.id !== ownId &&
      own &&
      managedReplyText(own).trim() &&
      managedReplyText(own) !== body
    ) {
      actionToast("Another draft is open").error("Review your own reply before replacing it.");
      return;
    }
    const previous = decision.candidates;
    const draft = ownReply(body);
    busy.current = true;
    setPending(true);
    onPending(true);
    const id = actionToast("Saving draft…").loading();
    try {
      const result = await api.updateManagedMailDecision(decision.threadId, {
        action: "edit",
        expectedVersion: revision,
        candidates: [draft, ...candidates.filter((c) => c.id !== ownId)],
      });
      if (!current()) return void dismissToast(id);
      if (!matchesManagedReply(decision, result, body, revision + 1, "open"))
        throw new Error("Draft not confirmed");
      publishEdit(result);
      setCandidates(result.candidates);
      setRevision(result.version);
      setSelected(ownId);
      setDirty(false);
      setReviewVersion(result.version);
      sync();
      confirmWithUndo(
        "Draft saved",
        { id },
        {
          current,
          revert: async () => {
            if (busy.current) return "refused";
            try {
              const restored = await api.updateManagedMailDecision(decision.threadId, {
                action: "edit",
                expectedVersion: result.version,
                candidates: previous,
              });
              if (current()) {
                publishEdit(restored);
                setReviewVersion(null);
                // The normal clean-editor sync adopts the restored options. Keep
                // any edits made while the Undo toast was visible for review.
                if (!configurations.get(decision.threadId)?.dirty) setSelected(active.id);
              }
              return "undone";
            } catch (error) {
              if (error instanceof ApiClientError && error.status === 409) return "changed";
              if (error instanceof ApiClientError && error.status === 404) return "refused";
              return "failed";
            } finally {
              sync();
            }
          },
        },
      );
    } catch {
      if (!current()) return void dismissToast(id);
      actionToast("Couldn’t confirm draft").error({
        id,
        description: "Check your reply before trying again.",
      });
      sync();
    } finally {
      busy.current = false;
      setPending(false);
      onPending(false);
    }
  }
  async function act(action: "save" | "send" | "snooze" | "dismiss" | "resolve" | "not_this_kind") {
    if (!current() || busy.current || (action === "send" && !reviewing)) return;
    busy.current = true;
    setPending(true);
    onPending(true);
    const id = actionToast(action === "send" ? "Sending reply…" : "Saving decision…").loading();
    try {
      let version = revision;
      if (dirty && action !== "send") {
        const saved = await api.updateManagedMailDecision(decision.threadId, {
          action: "edit",
          expectedVersion: version,
          candidates,
        });
        if (!current()) return void dismissToast(id);
        publishEdit(saved);
        version = saved.version;
        setRevision(version);
        setDirty(false);
      }
      if (action === "send") {
        if (!(await checkDelivery())) {
          if (!current()) return void dismissToast(id);
          return void actionToast("Check Mail").info({
            id,
            description: "Check Sent Mail and open Drafts to review delivery.",
          });
        }
        try {
          await delivery.mark();
        } catch {
          if (!current()) return void dismissToast(id);
          return void actionToast("Reply not sent").error({
            id,
            description: "Couldn’t save the delivery check on this device.",
          });
        }
        // A poll can replace the reviewed card while storage or the draft read is pending.
        const queue = client.getQueryState<ManagedMailState>(managedMailKey(owner));
        const visible = queue?.data?.decisions.find((row) => row.threadId === decision.threadId);
        if (
          !current() ||
          queue?.status !== "success" ||
          !matchesManagedReply(decision, visible, body, version, "open")
        ) {
          await delivery.clear().catch(() => undefined);
          if (!current()) return void dismissToast(id);
          sync();
          return void actionToast("Mail changed").error({
            id,
            description: "Review the latest reply before sending.",
          });
        }
        const receipt = await api.sendManagedMailDecision(decision.threadId, {
          expectedVersion: version,
          candidateId: ownId,
          body,
        });
        if (!matchesManagedReply(decision, receipt, body, version + 1, "resolved"))
          throw new Error("Delivery not confirmed");
        setSent(version);
        await delivery.clear().catch(() => undefined);
      } else if (action !== "save")
        await api.updateManagedMailDecision(decision.threadId, {
          expectedVersion: version,
          action,
          ...(action === "snooze" && duration !== 1 ? { days: duration } : {}),
        });
      if (!current()) return void dismissToast(id);
      sync();
      actionToast(
        {
          save: "Edits saved",
          send: "Reply sent",
          snooze: duration === 1 ? "Hidden until tomorrow" : `Snoozed for ${duration} days`,
          dismiss: "Decision dismissed",
          resolve: "Marked as handled",
          not_this_kind: "Won’t ask about this kind again",
        }[action],
      ).success(
        action === "not_this_kind"
          ? { id, description: "Change this under Mail settings, Learned preferences." }
          : { id },
      );
    } catch (error) {
      if (!current()) return void dismissToast(id);
      if (action === "send") {
        const failure = sendFailure(error);
        if ("rejected" in failure) {
          await delivery.clear().catch(() => checkDelivery());
        } else {
          setRecovery({ revision, unclaimed: false });
          await checkDelivery();
        }
        if (!current()) return void dismissToast(id);
        actionToast(failure.title).error({ id, description: failure.description });
      } else {
        actionToast(
          action === "not_this_kind" && error instanceof Error && error.message
            ? error.message
            : "Couldn’t save this decision. Check for updated mail.",
        ).error({ id });
      }
      sync();
    } finally {
      if (action === "send") setReviewVersion(null);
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
        (g.dx < 0 ? !leftReady || left === "resolve" || left === "dismiss" : !ready)
      )
        return restore();
      if (g.dx > 0) {
        restore();
        void prepare();
        return;
      }
      Animated.timing(drag, {
        toValue: Math.sign(g.dx) * (cardWidth.current + 24),
        duration: 160,
        useNativeDriver: false,
      }).start();
      defer();
    },
  });
  if (sent === decision.version || recovery?.revision === decision.version) {
    return (
      <View style={{ gap: 12, padding: 18 }}>
        <Text accessibilityRole="header" style={{ color: theme.ink }}>
          {decision.title}
        </Text>
        {deadline}
        <Action
          label="Check Sent Mail and Drafts"
          disabled={pending}
          onPress={() => router.push("/mail/mailboxes")}
        />
        {canCancel && (
          <Action
            label="Cancel send and review"
            disabled={pending}
            onPress={() => void cancelSend()}
          />
        )}
        <Action label="Check again" disabled={pending} onPress={() => void checkAgain()} />
      </View>
    );
  }
  if (reviewing) {
    return (
      <View style={{ gap: 12, padding: 18 }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.ink, fontSize: 20, fontWeight: "700" }}
        >
          Review reply
        </Text>
        <Text style={{ color: theme.secondary }}>To {decision.recipients.join(", ")}</Text>
        {deadline}
        <Text style={{ color: theme.ink }}>{body}</Text>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Action
            label="Edit reply"
            disabled={pending}
            onPress={() => {
              setSelected(ownId);
              setReviewVersion(null);
            }}
          />
          <Action label="Send" disabled={pending} onPress={() => void act("send")} />
        </View>
      </View>
    );
  }
  const prepareLabel = prepared ? "Review reply" : "Save draft";
  return (
    <Animated.View
      {...(direct ? {} : pan.panHandlers)}
      onLayout={(e) => {
        cardWidth.current = e.nativeEvent.layout.width;
      }}
      style={{
        padding: 18,
        gap: 12,
        borderRadius: 18,
        backgroundColor: theme.surface,
        borderWidth: 1,
        borderColor: theme.line,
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
      {deadline}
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
                      label: "Save edits",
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
            label="Configure left action"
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
          accessibilityLabel={prepareLabel}
          disabled={pending || !ready}
          onPress={() => void prepare()}
          style={{
            flex: 1,
            minHeight: 46,
            borderRadius: 12,
            backgroundColor: theme.mail,
            opacity: pending || !ready ? 0.4 : 1,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <Text style={{ color: theme.white, fontWeight: "700" }}>{prepareLabel}</Text>
          <Icon name="chevron" size={15} color={theme.white} />
        </Pressable>
      </View>
    </Animated.View>
  );
}
