import type {
  MailThreadSummary,
  ManagedMailCandidate,
  ManagedMailDecision,
} from "@personal-os/domain";
import { managedReplyText } from "@personal-os/domain";
import { router } from "expo-router";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { PanResponder, Text, View } from "react-native";
import { toast } from "sonner-native";
import { CardActionsDropdown } from "../../components/dashboard-ui";
import { EnumChoice } from "../../components/forms/enum-choice";
import { Action, Field } from "../../components/forms/form-rows";
import { useTheme } from "../../theme";
import { useMail, useMailThreadRead } from "../mail/data";
import { MailReader } from "../mail/reader";
import { managerDraft } from "../manager/conversation-draft";
import type { FinanceDecisionReply } from "./finance-decisions";
import { ReplyFieldPicker } from "./reply-field-picker";

const ownId = "write_my_own";
const ownReply = (): ManagedMailCandidate => ({
  id: ownId,
  label: "Write my own",
  segments: [{ kind: "freeform", value: "", label: "Your reply" }],
});
export function MailReplyCard({
  decision,
  moreActions,
  replyRef,
  refresh,
}: {
  decision: ManagedMailDecision;
  moreActions: React.ReactNode;
  replyRef?: Ref<FinanceDecisionReply> | undefined;
  refresh: () => Promise<void>;
}) {
  const { api, timeZone, owner } = useMail();
  const theme = useTheme();
  const [candidates, setCandidates] = useState(decision.candidates);
  const [selected, setSelected] = useState(decision.candidates[0]?.id ?? ownId);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [revision, setRevision] = useState(decision.version);
  const [pending, setPending] = useState(false);
  const [thread, setThread] = useState<MailThreadSummary | null>(null);
  const readThread = useMailThreadRead();
  const busy = useRef(false);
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
  async function act(action: "save" | "send" | "snooze" | "dismiss" | "resolve") {
    if (busy.current || (action === "send" && !canSend)) return;
    busy.current = true;
    setPending(true);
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
        });
      await refresh();
      toast.success(
        {
          save: "Draft saved",
          send: "Reply sent",
          snooze: "Hidden until tomorrow",
          dismiss: "Decision dismissed",
          resolve: "Marked as handled",
        }[action],
        { id },
      );
    } catch {
      toast.error(
        action === "send"
          ? "Delivery is unconfirmed. Check Sent Mail before retrying."
          : "Couldn’t save this decision. Check for updated mail.",
        { id },
      );
      await refresh();
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      !pending && Math.abs(g.dx) > 20 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
    onPanResponderRelease: (_, g) => {
      if (g.dx < -72) void act("snooze");
      if (g.dx > 72 && canSend) void act("send");
    },
  });
  return (
    <View
      {...pan.panHandlers}
      style={{ padding: 14, gap: 8, backgroundColor: theme.surface, borderRadius: 14 }}
    >
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text accessibilityRole="header" style={{ flex: 1, color: theme.ink, fontWeight: "600" }}>
            {decision.title}
          </Text>
          {moreActions}
        </View>
        <Text style={{ color: theme.ink }}>{decision.summary}</Text>
        <Text style={{ color: theme.secondary }}>{decision.evidence}</Text>
        {!replyRef && (
          <Action
            label="Ask agent about this decision"
            onPress={() => {
              managerDraft.forOwner(owner).link({
                key: `mail-decision:${decision.threadId}@${decision.version}`,
                id: `managed-mail:${owner}:${decision.threadId}:${decision.version}`,
                label: decision.title,
              });
              router.push("/agent-chat");
            }}
          />
        )}
        <Action
          label="Open source conversation"
          onPress={() => void readThread(decision.threadId).then(setThread)}
        />
      </View>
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
      <EnumChoice
        label="Reply"
        value={active.id}
        options={choices.map((c) => ({ value: c.id, label: c.label }))}
        onChange={(v) => {
          setSelected(v);
          setEditing(false);
        }}
        disabled={pending}
      />
      {decision.recipients.length > 0 && (
        <Text style={{ color: theme.secondary }}>To {decision.recipients.join(", ")}</Text>
      )}
      <Text style={{ color: theme.ink }}>
        {managedReplyText({
          ...active,
          segments: active.segments.map((s) =>
            s.value || s.kind === "text"
              ? s
              : { ...s, kind: "text", value: `[${s.label ?? s.kind}]` },
          ),
        })}
      </Text>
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
            editable={!pending}
            value={s.value}
            onChangeText={(v) => change(i, v)}
          />
        );
      })}
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
        <Action label="Tomorrow" disabled={pending} onPress={() => void act("snooze")} />
        <CardActionsDropdown
          label="More deferral options"
          actions={[
            {
              id: "dismiss",
              label: "Not important · Dismiss permanently",
              icon: "chevron",
              disabled: pending,
              onPress: () => void act("dismiss"),
            },
            {
              id: "resolve",
              label: "Already handled",
              icon: "chevron",
              disabled: pending,
              onPress: () => void act("resolve"),
            },
          ]}
        />
        {active.segments.some((s) => s.kind === "text") && !editing && (
          <Action label="Edit" disabled={pending} onPress={() => setEditing(true)} />
        )}
        {dirty && <Action label="Save draft" disabled={pending} onPress={() => void act("save")} />}
        <Action label="Send" disabled={pending || !canSend} onPress={() => void act("send")} />
      </View>
    </View>
  );
}
