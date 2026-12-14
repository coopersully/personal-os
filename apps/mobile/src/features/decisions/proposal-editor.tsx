import {
  localDateTimeToUtc,
  type MailRule,
  type MailSetupContext,
  type ScheduleProposal,
} from "@personal-os/domain";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { CardOptions } from "../../components/dashboard-ui";
import { Field } from "../../components/forms/form-rows";
import { PlanningPicker } from "../../components/forms/planning-picker";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";
import { useFinance } from "../finances/data";

function Save({
  disabled,
  onPress,
  label = "Save changes",
}: {
  disabled: boolean;
  onPress: () => void;
  label?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{
        alignItems: "center",
        justifyContent: "center",
        minHeight: 44,
        borderRadius: 12,
        backgroundColor: t.ink,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Text style={{ color: t.canvas, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}
function useSave(close: () => void, refresh: () => Promise<void>) {
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  async function save(change: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    const toast = actionToast("Edit proposal");
    const id = toast.loading("Saving changes…");
    try {
      await change();
      toast.success("Changes saved for review.", { id });
      close();
    } catch {
      toast.error("Couldn’t save changes. Check the current proposal and try again.", { id });
    } finally {
      try {
        await refresh();
      } finally {
        lock.current = false;
        setSaving(false);
      }
    }
  }
  return { save, saving };
}

function CheckboxRow({
  label,
  value,
  disabled,
  detail,
  onChange,
}: {
  label: string;
  value: boolean;
  disabled: boolean;
  detail?: string;
  onChange: (checked: boolean) => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityHint={detail}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 44,
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 5,
          borderWidth: 1.5,
          borderColor: value ? t.information : t.secondary,
          backgroundColor: value ? t.information : "transparent",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {value && <Icon name="save" size={16} color={t.canvas} />}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: t.ink, fontSize: 16 }}>{label}</Text>
        {detail && <Text style={{ color: t.secondary, fontSize: 13 }}>{detail}</Text>}
      </View>
    </Pressable>
  );
}

export function MailProposalEditor({
  rule,
  setup,
  close,
  refresh,
}: {
  rule: MailRule;
  setup: MailSetupContext;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const t = useTheme(),
    { api } = useFinance();
  const [sources, setSources] = useState(rule.sourceIds);
  const [value, setValue] = useState(rule.condition.value);
  const [selected, setSelected] = useState(rule.actions.map(() => true));
  const { save, saving } = useSave(close, refresh);
  const actions = rule.actions.filter((_, i) => selected[i]);
  const incompatible = actions.some(
    (a) =>
      a.type === "add_label" &&
      (sources.length !== 1 ||
        !setup.accounts
          .find((account) => account.accountId === sources[0])
          ?.mailboxes.some((box) => box.id === a.mailboxId)),
  );
  const changed =
    value.trim() !== rule.condition.value ||
    selected.includes(false) ||
    sources.length !== rule.sourceIds.length ||
    sources.some((id) => !rule.sourceIds.includes(id));
  const field = {
    any: "Sender, subject or preview",
    sender: "Sender",
    subject: "Subject",
    snippet: "Message preview",
  }[rule.condition.field];
  const operator = { equals: "equals", ends_with: "ends with", contains: "contains" }[
    rule.condition.operator
  ];
  return (
    <CardOptions
      title="Edit rule"
      description="Choose accounts and actions."
      close={() => {
        if (!saving) close();
      }}
    >
      <Text accessibilityRole="header" style={{ color: t.secondary, fontWeight: "600" }}>
        Accounts · {sources.length} selected
      </Text>
      {setup.accounts.map((a) => (
        <CheckboxRow
          key={a.accountId}
          label={a.email ?? a.label}
          value={sources.includes(a.accountId)}
          disabled={saving || (!a.automaticRuleExecution && !sources.includes(a.accountId))}
          {...(!a.automaticRuleExecution ? { detail: "Automatic rules require Gmail." } : {})}
          onChange={(on) =>
            setSources((ids) =>
              on ? [...ids, a.accountId] : ids.filter((id) => id !== a.accountId),
            )
          }
        />
      ))}
      <Text accessibilityRole="header" style={{ color: t.secondary, fontWeight: "600" }}>
        Match
      </Text>
      <Field
        label={field + " " + operator}
        value={value}
        editable={!saving}
        maxLength={500}
        onChangeText={setValue}
        autoCapitalize="none"
      />
      <Text accessibilityRole="header" style={{ color: t.secondary, fontWeight: "600" }}>
        Actions
      </Text>
      {rule.actions.map((a, i) => {
        const label =
          a.type === "add_label"
            ? "Apply " +
              (setup.accounts
                .flatMap((account) => account.mailboxes)
                .find((b) => b.id === a.mailboxId)?.name ?? "label")
            : {
                archive: "Archive",
                mark_read: "Mark as read",
                star: "Star",
                trash: "Move to Trash",
              }[a.type];
        return (
          <CheckboxRow
            // biome-ignore lint/suspicious/noArrayIndexKey: A versioned rule has an immutable ordered action list and can repeat an action.
            key={a.type + ":" + i}
            label={label}
            {...(a.afterDays ? { detail: `After ${a.afterDays} days` } : {})}
            value={!!selected[i]}
            disabled={saving}
            onChange={(on) => setSelected((old) => old.map((v, j) => (j === i ? on : v)))}
          />
        );
      })}
      {incompatible && (
        <Text style={{ color: t.secondary }}>
          Uncheck the label action to use it outside its original inbox.
        </Text>
      )}
      <Save
        disabled={
          saving || !changed || !value.trim() || !sources.length || !actions.length || incompatible
        }
        onPress={() =>
          void save(() =>
            api.updateMailRule(rule.id, {
              expectedVersion: rule.version,
              sourceIds: sources,
              condition: { ...rule.condition, value: value.trim() },
              actions,
            }),
          )
        }
      />
    </CardOptions>
  );
}

function parts(instant: Date, timeZone: string) {
  const bits = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${bits.year}-${bits.month}-${bits.day}`, time: `${bits.hour}:${bits.minute}` };
}
export function ScheduleProposalEditor({
  proposal,
  refresh,
  close,
}: {
  proposal: ScheduleProposal;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const { api } = useFinance();
  const { saving, save } = useSave(close, refresh);
  const initial = parts(new Date(proposal.scheduledAt), proposal.timezone);
  const [date, setDate] = useState(initial.date),
    [time, setTime] = useState(initial.time);
  const [year, month, day] = date.split("-").map(Number),
    [hour, minute] = time.split(":").map(Number);
  let next: string | undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    const instant = localDateTimeToUtc(
      { year: year!, month: month!, day: day! },
      60 * hour! + minute!,
      proposal.timezone,
    );
    const wall = parts(instant, proposal.timezone);
    if (wall.date === date && wall.time === time) next = instant.toISOString();
  }
  return (
    <CardOptions
      title="Edit proposed time"
      description={proposal.title + " · " + proposal.timezone}
      close={() => {
        if (!saving) close();
      }}
    >
      <PlanningPicker
        mode="date"
        label="Date"
        value={date}
        timeZone={proposal.timezone}
        onChange={setDate}
        disabled={saving}
      />
      <PlanningPicker
        mode="time"
        label="Time"
        value={time}
        timeZone={proposal.timezone}
        onChange={setTime}
        disabled={saving}
      />
      <Save
        disabled={!next || (initial.date === date && initial.time === time) || saving}
        onPress={() => {
          if (next)
            void save(() => api.reviseScheduleProposal(proposal.workspace, proposal.id, next));
        }}
      />
    </CardOptions>
  );
}
