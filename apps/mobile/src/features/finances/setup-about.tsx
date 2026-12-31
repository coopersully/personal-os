import {
  dateIn,
  type FinanceAccount,
  type FinanceGoal,
  type FinanceProfile,
  type FinanceProfileVersion,
  financeSetupHistoryMonths,
  isLocalDate,
  updateFinanceProfileInputSchema,
  updateFinancialProfileInputSchema,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { inOwnApp } from "../../navigation/app-words";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { accountStructure } from "./account-kind";
import { amountCents } from "./budget-write";
import { useCurrentSession } from "./current-session";
import { useFinance } from "./data";
import { confirmedRejection, rejectionReason } from "./mutations";
import {
  Chip,
  Chips,
  financeSetupAccent,
  financeSetupPrimary,
  Hint,
  Lead,
  Page,
  type PageProps,
  Question,
} from "./setup-pieces";

type Common = Omit<PageProps, "title" | "next" | "nextLabel" | "children">;

/** What nohmi already knows about the person: read when setup opens, then kept current. */
export type AboutKnown = {
  profile: FinanceProfileVersion | null;
  payroll: FinanceProfile | null;
  goals: FinanceGoal[];
  /** Records a saved version, so the next write doesn't wait on a refetch to expect it. */
  remember: (saved: { profile?: FinanceProfileVersion; payroll?: FinanceProfile }) => void;
};

/** Which of the three asks this visit shows: only the ones nohmi has no answer for yet. */
export function aboutAsks(known: Omit<AboutKnown, "remember">) {
  const { profile, payroll, goals } = known;
  return {
    about: !profile?.jurisdiction || profile.householdSize === null || !payroll?.housingStatus,
    goals: !goals.some((goal) => goal.status !== "removed"),
    keep: !profile?.preferences.notes.length,
  };
}

const emptyPreferences: FinanceProfileVersion["preferences"] = {
  bufferTarget: null,
  debtPriority: null,
  emergencyReserveMonths: null,
  notes: [],
};

/** How far nohmi has read back through the person's transactions, toward a year. */
export function HistoryProgress({ months, syncing }: { months: number; syncing: boolean }) {
  const t = useTheme();
  const shown = Math.min(months, financeSetupHistoryMonths);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: financeSetupHistoryMonths, now: shown }}
      style={{ gap: 6 }}
    >
      <Text style={{ color: t.secondary, fontSize: 14, fontWeight: "600" }}>
        {`${syncing ? "Reading your history" : "Your history"} · ${shown} of ${financeSetupHistoryMonths} months`}
      </Text>
      <View
        style={{
          height: 6,
          borderRadius: 3,
          backgroundColor: `${financeSetupAccent}66`,
          overflow: "hidden",
        }}
      >
        <View
          style={{
            width: `${(shown / financeSetupHistoryMonths) * 100}%`,
            height: 6,
            borderRadius: 3,
            backgroundColor: financeSetupPrimary,
          }}
        />
      </View>
      {!syncing && shown < financeSetupHistoryMonths && (
        <Hint>That’s all your bank has shared so far.</Hint>
      )}
    </View>
  );
}

/** One idempotency key per write payload, kept until the server answers it for certain. */
function useKeys() {
  const keys = useRef(new Map<string, string>());
  return {
    has(slot: string) {
      return keys.current.has(slot);
    },
    keyFor(slot: string) {
      const key = keys.current.get(slot) ?? randomUUID();
      keys.current.set(slot, key);
      return key;
    },
    clear(slot: string) {
      keys.current.delete(slot);
    },
  };
}

const inputStyle = (t: ReturnType<typeof useTheme>) =>
  ({
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.line,
    paddingHorizontal: 12,
    color: t.ink,
    fontSize: 16,
  }) as const;

type Supports = "me" | "partner" | "family";
type Home = "renting" | "owning" | "shared";
const supportsChoices: { key: Supports; label: string }[] = [
  { key: "me", label: "Just me" },
  { key: "partner", label: "Me and a partner" },
  { key: "family", label: "A family" },
];
const homeChoices: { key: Home; label: string }[] = [
  { key: "renting", label: "Rent" },
  { key: "owning", label: "Own" },
  { key: "shared", label: "Live with family" },
];

function supportsFrom(profile: FinanceProfileVersion | null): Supports | null {
  const size = profile?.householdSize;
  if (!size) return null;
  if (size === 1) return "me";
  if (size === 2 && !profile?.dependents) return "partner";
  return "family";
}

/** The household fields an answer sets; a family keeps whatever dependents were already known. */
export function householdFor(
  supports: Supports | null,
  familySize: number | null,
  profile: FinanceProfileVersion | null,
) {
  if (supports === "me") return { householdSize: 1, dependents: 0 };
  if (supports === "partner") return { householdSize: 2, dependents: 0 };
  if (supports === "family" && familySize && familySize >= 2)
    return { householdSize: familySize, dependents: profile?.dependents ?? null };
  return null;
}

type ProfileFields = Partial<
  Pick<FinanceProfileVersion, "jurisdiction" | "householdSize" | "dependents" | "preferences">
>;

/** The fields of `next` that differ from `profile`, or null when nothing changed. */
function profileChanges(profile: FinanceProfileVersion | null, next: ProfileFields) {
  const before: ProfileFields = {
    jurisdiction: profile?.jurisdiction ?? null,
    householdSize: profile?.householdSize ?? null,
    dependents: profile?.dependents ?? null,
    preferences: profile?.preferences ?? emptyPreferences,
  };
  const changes = Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(before[key as keyof ProfileFields]),
    ),
  ) as ProfileFields;
  const previous = Object.fromEntries(
    Object.keys(changes).map((key) => [key, before[key as keyof ProfileFields]]),
  ) as ProfileFields;
  return Object.keys(changes).length ? { changes, previous } : null;
}

/** Writes financial-profile fields and returns the saved version, or throws with a reason. */
async function writeProfile(
  api: ReturnType<typeof useFinance>["api"],
  expectedVersion: number,
  changes: ProfileFields,
  idempotencyKey: string,
) {
  const result = await api.updateFinancialProfile(
    updateFinancialProfileInputSchema.parse({ expectedVersion, idempotencyKey, changes }),
  );
  if (result.outcome !== "completed" || !result.data)
    throw new Rejected(result.communication.headline);
  return result.data;
}

/** Writes the home answer onto the payroll profile, keeping every other field as it was. */
async function writeHome(
  api: ReturnType<typeof useFinance>["api"],
  payroll: FinanceProfile | null,
  housingStatus: FinanceProfile["housingStatus"],
  timezone: string,
) {
  const result = await api.updateFinanceProfile(
    updateFinanceProfileInputSchema.parse({
      ...payroll,
      expectedUpdatedAt: payroll?.updatedAt ?? null,
      effectiveDate: payroll?.effectiveDate ?? dateIn(timezone),
      housingStatus,
    }),
  );
  if ("status" in result) {
    if (result.status !== "applied" || !result.result)
      throw new Rejected(
        result.status === "pending_review"
          ? "Your home is waiting for review."
          : "nohmi needs more before it can save your home.",
      );
    return result.result;
  }
  return result;
}

/** A write the server answered and refused, with the reason to show. */
class Rejected extends Error {}

function failure(error: unknown, what: string, retrying = false) {
  if (error instanceof Rejected) return `${what} not saved. ${error.message}`;
  return confirmedRejection(error, retrying)
    ? `${what} not saved.${rejectionReason(error)}`
    : `Couldn’t confirm ${what.toLowerCase()} was saved. Try again; it won’t be saved twice.`;
}

/** Offers a ten-second Undo on a saved toast; `undo` runs at most once. */
function withUndo(
  id: string | number,
  title: string,
  undo: () => Promise<void>,
  undone: string,
  refresh: () => void,
) {
  let used = false;
  actionToast(title).success({
    id,
    action: {
      label: "Undo",
      onClick: () => {
        if (used) return;
        used = true;
        const undoId = actionToast("Undoing…").loading();
        void undo()
          .then(() => actionToast(undone).success({ id: undoId }))
          .catch((error: unknown) =>
            actionToast(
              error instanceof Rejected || confirmedRejection(error)
                ? `Not undone.${error instanceof Rejected ? ` ${error.message}` : rejectionReason(error)}`
                : `Couldn’t confirm it was undone. Check ${inOwnApp("finances", "Settings", "Settings › Finances")}.`,
            ).error({ id: undoId }),
          )
          .finally(refresh);
      },
    },
  });
}

export function AboutYouStep({
  common,
  known,
  months,
  syncing,
  next,
}: {
  common: Common;
  known: AboutKnown;
  months: number;
  syncing: boolean;
  next: () => void;
}) {
  const { api, owner, timezone } = useFinance();
  const { state } = useAuth();
  const client = useQueryClient();
  const current = useCurrentSession();
  const t = useTheme();
  const keys = useKeys();
  const { profile, payroll } = known;
  const fromPhone = state.user?.homeLocation?.label ?? null;
  const [where, setWhere] = useState(profile?.jurisdiction ?? fromPhone ?? "");
  const [supports, setSupports] = useState<Supports | null>(supportsFrom(profile));
  const [familyText, setFamilyText] = useState(
    supportsFrom(profile) === "family" ? String(profile?.householdSize) : "",
  );
  const [home, setHome] = useState<Home | null>(
    payroll?.housingStatus && payroll.housingStatus !== "other" ? payroll.housingStatus : null,
  );
  const [saving, setSaving] = useState(false);
  const familySize = /^\d+$/.test(familyText.trim()) ? Number(familyText.trim()) : null;
  const badFamily =
    supports === "family" && !!familyText.trim() && !(familySize && familySize >= 2);
  const refresh = () => void client.invalidateQueries({ queryKey: ["finances", owner] });

  async function save() {
    const household = householdFor(supports, familySize, profile);
    const diff = profileChanges(profile, {
      ...(where.trim() ? { jurisdiction: where.trim().slice(0, 120) } : {}),
      ...(household ?? {}),
    });
    const homeChanged = home !== null && home !== payroll?.housingStatus;
    if (!diff && !homeChanged) return next();
    setSaving(true);
    const id = actionToast("Saving about you…").loading();
    const slot = `${owner}:about:${JSON.stringify(diff?.changes)}`;
    let saved: FinanceProfileVersion | null = null;
    try {
      if (diff) {
        saved = await writeProfile(api, profile?.version ?? 0, diff.changes, keys.keyFor(slot));
        keys.clear(slot);
        known.remember({ profile: saved });
      }
      const savedHome = homeChanged ? await writeHome(api, payroll, home, timezone ?? "UTC") : null;
      if (savedHome) known.remember({ payroll: savedHome });
      if (!current()) return void dismissToast(id);
      refresh();
      withUndo(
        id,
        "Saved about you",
        async () => {
          if (saved && diff)
            known.remember({
              profile: await writeProfile(api, saved.version, diff.previous, randomUUID()),
            });
          if (savedHome)
            known.remember({
              payroll: await writeHome(
                api,
                savedHome,
                payroll?.housingStatus ?? null,
                timezone ?? "UTC",
              ),
            });
        },
        "About you is back as it was",
        refresh,
      );
      next();
    } catch (error) {
      if (error instanceof Rejected || confirmedRejection(error)) keys.clear(slot);
      if (!current()) return void dismissToast(id);
      if (saved) refresh();
      actionToast(
        saved ? `${failure(error, "Your home")} The rest was saved.` : failure(error, "About you"),
      ).error({ id });
    } finally {
      if (current()) setSaving(false);
    }
  }

  return (
    <Page
      {...common}
      title="About you"
      next={() => void save()}
      nextLabel="Continue"
      disabled={common.disabled || saving || badFamily}
    >
      <HistoryProgress months={months} syncing={syncing} />
      <Lead>A few things about you</Lead>
      <Hint>
        Your bank can’t tell nohmi these. They help it judge whether your spending is normal for
        your home. Everything here is optional.
      </Hint>
      <Question
        title="Where you live"
        detail={
          fromPhone && where === fromPhone
            ? "Filled in from your phone. City and state are enough. nohmi uses it for taxes and local prices."
            : "City and state are enough. nohmi uses it for taxes and local prices."
        }
      >
        <TextInput
          accessibilityLabel="Where you live"
          placeholder="City or state"
          placeholderTextColor={t.secondary}
          value={where}
          onChangeText={setWhere}
          maxLength={120}
          style={inputStyle(t)}
        />
      </Question>
      <Question
        title="Who your money supports"
        detail="Everyone whose food, housing or bills you pay for, you included."
      >
        <Chips
          options={supportsChoices}
          selected={supports}
          onSelect={(key) => setSupports(key as Supports)}
        />
        {supports === "family" && (
          <TextInput
            accessibilityLabel="How many people, you included"
            placeholder="How many people, you included"
            placeholderTextColor={t.secondary}
            keyboardType="number-pad"
            value={familyText}
            onChangeText={setFamilyText}
            style={inputStyle(t)}
          />
        )}
        {badFamily && <Hint>Enter how many people, 2 or more.</Hint>}
      </Question>
      <Question
        title="Your home"
        detail="This tells nohmi whether to expect rent, a mortgage or neither."
      >
        <Chips options={homeChoices} selected={home} onSelect={(key) => setHome(key as Home)} />
      </Question>
    </Page>
  );
}

const goalPresets = [
  "Emergency fund",
  "Pay off debt",
  "Retirement",
  "A home",
  "A big trip",
  "A car",
  "A wedding",
];
type GoalDraft = { name: string; amount: string; deadline: string };

export function GoalsStep({
  common,
  known,
  accounts,
  months,
  syncing,
  next,
}: {
  common: Common;
  known: AboutKnown;
  accounts: FinanceAccount[];
  months: number;
  syncing: boolean;
  next: () => void;
}) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const current = useCurrentSession();
  const t = useTheme();
  const keys = useKeys();
  const [picked, setPicked] = useState<GoalDraft[]>([]);
  const [custom, setCustom] = useState("");
  const [saving, setSaving] = useState(false);
  /** Goals this visit already added, so a retry after a partial failure adds only the rest. */
  const added = useRef(new Map<string, FinanceGoal>());
  const structures = accountStructure(accounts);
  const retirement = accounts.find((account) => structures.get(account.id)?.role === "retirement");
  const toggle = (name: string) =>
    setPicked((before) =>
      before.some((goal) => goal.name === name)
        ? before.filter((goal) => goal.name !== name)
        : [...before, { name, amount: "", deadline: "" }],
    );
  const set = (name: string, patch: Partial<GoalDraft>) =>
    setPicked((before) =>
      before.map((goal) => (goal.name === name ? { ...goal, ...patch } : goal)),
    );
  const invalid = picked.some(
    (goal) =>
      !(amountCents(goal.amount) ?? 0) ||
      (goal.deadline.trim() !== "" && !isLocalDate(goal.deadline.trim())),
  );
  const refresh = () => void client.invalidateQueries({ queryKey: ["finances", owner] });

  async function save() {
    if (!picked.length) return next();
    setSaving(true);
    const id = actionToast(
      picked.length === 1 ? "Adding your goal…" : "Adding your goals…",
    ).loading();
    let retrying = false;
    try {
      for (const goal of picked) {
        if (added.current.has(goal.name)) continue;
        const input = {
          name: goal.name,
          targetAmount: (amountCents(goal.amount) ?? 0) / 100,
          deadline: goal.deadline.trim() || null,
          priority: "medium" as const,
        };
        const slot = `${owner}:goal:${JSON.stringify(input)}`;
        retrying = keys.has(slot);
        let result: Awaited<ReturnType<typeof api.manageFinanceGoal>>;
        try {
          result = await api.manageFinanceGoal({
            operation: "create",
            ...input,
            idempotencyKey: keys.keyFor(slot),
          });
        } catch (error) {
          if (confirmedRejection(error, retrying)) keys.clear(slot);
          throw error;
        }
        keys.clear(slot);
        if (result.outcome !== "completed" || !result.data)
          throw new Rejected(result.communication.headline);
        added.current.set(goal.name, result.data);
      }
      if (!current()) return void dismissToast(id);
      refresh();
      const goals = [...added.current.values()];
      withUndo(
        id,
        goals.length === 1 ? "Goal added" : `${goals.length} goals added`,
        async () => {
          for (const goal of goals) {
            const result = await api.manageFinanceGoal({
              operation: "remove",
              goalId: goal.id,
              expectedVersion: goal.version,
              idempotencyKey: randomUUID(),
            });
            if (result.outcome !== "completed") throw new Rejected(result.communication.headline);
          }
        },
        goals.length === 1 ? "Goal removed" : "Goals removed",
        refresh,
      );
      next();
    } catch (error) {
      if (!current()) return void dismissToast(id);
      if (added.current.size) refresh();
      const done = added.current.size;
      actionToast(
        `${failure(error, "Goal", retrying)}${done ? ` ${done} ${done === 1 ? "was" : "were"} added; saving again adds only the rest.` : ""}`,
      ).error({ id });
    } finally {
      if (current()) setSaving(false);
    }
  }

  const existing = known.goals.filter((goal) => goal.status !== "removed");
  const offered = [
    ...goalPresets,
    ...picked.map((goal) => goal.name).filter((name) => !goalPresets.includes(name)),
  ].filter((name) => !existing.some((goal) => goal.name === name));
  return (
    <Page
      {...common}
      title="Goals"
      next={() => void save()}
      nextLabel={picked.length ? "Save goals" : "Skip"}
      disabled={common.disabled || saving || invalid}
    >
      <HistoryProgress months={months} syncing={syncing} />
      <Lead>What are you saving for?</Lead>
      <Hint>
        A goal is something you’re setting money aside for, or a debt you’re paying off. Pick any,
        then say how much it takes and by when. nohmi needs the date to save room for a goal in your
        budget each month. It never moves the money itself.
      </Hint>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        {offered.map((name) => (
          <Chip
            key={name}
            label={name}
            selected={picked.some((goal) => goal.name === name)}
            onPress={() => toggle(name)}
          />
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        <TextInput
          accessibilityLabel="Add your own goal"
          placeholder="Add your own"
          placeholderTextColor={t.secondary}
          value={custom}
          onChangeText={setCustom}
          maxLength={240}
          onSubmitEditing={() => {
            const name = custom.trim();
            if (name && !picked.some((goal) => goal.name === name)) toggle(name);
            setCustom("");
          }}
          style={[inputStyle(t), { flex: 1 }]}
        />
        <Chip
          label="Add"
          role="checkbox"
          selected={false}
          onPress={() => {
            const name = custom.trim();
            if (name && !picked.some((goal) => goal.name === name)) toggle(name);
            setCustom("");
          }}
        />
      </View>
      {retirement && (
        <Hint>{`${retirement.name} is linked, so nohmi won’t suggest saving for retirement twice.`}</Hint>
      )}
      {picked.map((goal) => (
        <Question key={goal.name} title={goal.name}>
          <TextInput
            accessibilityLabel={`${goal.name} amount`}
            placeholder="Amount"
            placeholderTextColor={t.secondary}
            keyboardType="decimal-pad"
            value={goal.amount}
            onChangeText={(amount) => set(goal.name, { amount })}
            style={inputStyle(t)}
          />
          <TextInput
            accessibilityLabel={`${goal.name} date`}
            placeholder="By (YYYY-MM-DD, optional)"
            placeholderTextColor={t.secondary}
            autoCapitalize="none"
            value={goal.deadline}
            onChangeText={(deadline) => set(goal.name, { deadline })}
            style={inputStyle(t)}
          />
        </Question>
      ))}
      {invalid && <Hint>Each goal needs an amount. A date is optional, like 2027-06-01.</Hint>}
      {existing.length > 0 && (
        <Hint>{`Already saving for ${existing.map((goal) => goal.name).join(", ")}.`}</Hint>
      )}
    </Page>
  );
}

const notePresets = [
  "I overspend on food delivery",
  "I forget yearly renewals",
  "I’m good at saving",
  "Don’t flag small purchases",
  "My income changes",
];

export function KeepInMindStep({
  common,
  known,
  months,
  syncing,
  next,
}: {
  common: Common;
  known: AboutKnown;
  months: number;
  syncing: boolean;
  next: () => void;
}) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const current = useCurrentSession();
  const t = useTheme();
  const keys = useKeys();
  const { profile } = known;
  const before = profile?.preferences ?? emptyPreferences;
  const [chosen, setChosen] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const [saving, setSaving] = useState(false);
  const notes = [
    ...chosen,
    ...own
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  ].filter((note, index, all) => all.indexOf(note) === index && !before.notes.includes(note));
  const refresh = () => void client.invalidateQueries({ queryKey: ["finances", owner] });

  async function save() {
    if (!notes.length) return next();
    const preferences = { ...before, notes: [...before.notes, ...notes].slice(-100) };
    const slot = `${owner}:keep:${JSON.stringify(preferences)}`;
    setSaving(true);
    const id = actionToast("Saving what to keep in mind…").loading();
    try {
      const saved = await writeProfile(
        api,
        profile?.version ?? 0,
        { preferences },
        keys.keyFor(slot),
      );
      keys.clear(slot);
      known.remember({ profile: saved });
      if (!current()) return void dismissToast(id);
      refresh();
      withUndo(
        id,
        "nohmi will keep this in mind",
        async () => {
          known.remember({
            profile: await writeProfile(api, saved.version, { preferences: before }, randomUUID()),
          });
        },
        "Notes removed",
        refresh,
      );
      next();
    } catch (error) {
      if (error instanceof Rejected || confirmedRejection(error)) keys.clear(slot);
      if (!current()) return void dismissToast(id);
      actionToast(failure(error, "Notes")).error({ id });
    } finally {
      if (current()) setSaving(false);
    }
  }

  return (
    <Page
      {...common}
      title="Keep in mind"
      next={() => void save()}
      nextLabel={notes.length ? "Save" : "Skip"}
      disabled={common.disabled || saving}
    >
      <HistoryProgress months={months} syncing={syncing} />
      <Lead>What should nohmi keep in mind?</Lead>
      <Hint>
        Tell nohmi about your money habits, so it knows what to point out and what to leave alone.
        Pick any that fit or write your own. An agent you connect reads these too.
      </Hint>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        {notePresets.map((note) => (
          <Chip
            key={note}
            label={note}
            selected={chosen.includes(note)}
            onPress={() =>
              setChosen((list) =>
                list.includes(note) ? list.filter((item) => item !== note) : [...list, note],
              )
            }
          />
        ))}
      </View>
      <TextInput
        accessibilityLabel="Write your own"
        placeholder="Write your own"
        placeholderTextColor={t.secondary}
        value={own}
        onChangeText={(value) => setOwn(value.slice(0, 1000))}
        multiline
        style={[inputStyle(t), { minHeight: 64, paddingVertical: 10, textAlignVertical: "top" }]}
      />
    </Page>
  );
}
