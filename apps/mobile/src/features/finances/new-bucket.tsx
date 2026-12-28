import type {
  FinanceBudgetBucket,
  FinanceBudgetVersion,
  FinanceCategory,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { Icon, type IconName } from "../../components/icons";
import { tabular, useTheme, withAlpha } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { LookButton } from "../appearance/look-editor";
import { lookIcon } from "../appearance/record-icon";
import { FieldLabel, MoreLine, SurfaceInput } from "../tasks/create-page";
import { chipWrap, PageChip } from "../tasks/page-parts";
import { saveNewBucket } from "./bucket-save";
import { approveBudget, bucketRoom, withBucketAmount } from "./budget-amounts";
import { categoryLabel } from "./category-presentation";
import { AmountDrag, MoneyCreatePage, StepButton } from "./create-page";
import { useCurrentSession } from "./current-session";
import { useFinance } from "./data";
import { IconPicks } from "./icon-picks";
import { wholeMoney } from "./money-pictures";
import { SheetNote } from "./sheet";
import { type UsualSpending, useUsualSpending } from "./usual-spending";

const leaf = "#157a49";
const notes = {
  spokenFor: "Every dollar in your budget already has a job. Edit your plan to free some for this.",
  most: "That’s all the money without another job.",
  noBudget: "Make a budget to give this an amount.",
};
/** Categories offered before "More", the ones with the most spending first. */
const offered = 8;

/** The tile this makes, filled with what is usually spent by this day. */
function BucketPreview({
  name,
  icon,
  color,
  amount,
  byNow,
  disabled,
  record,
  onName,
}: {
  name: string;
  icon: IconName;
  color: string;
  /** Whole dollars, or null while there is no budget to take them from. */
  amount: number | null;
  byNow: number | null;
  disabled: boolean;
  record: ReturnType<typeof useRecordLook>;
  onName: (name: string) => void;
}) {
  const t = useTheme();
  // With nothing to compare yet the whole tile is its color.
  const fill = amount && byNow !== null ? Math.min(1, Math.max(0, byNow / amount)) : 1;
  const above = fill > 0.8 ? "#ffffff" : t.ink;
  const below = fill > 0.45 ? "#ffffff" : t.ink;
  return (
    <View
      style={{
        minHeight: 150,
        borderRadius: 26,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: t.surface,
      }}
    >
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: `${fill * 100}%`,
          backgroundColor: color,
        }}
      />
      <View style={{ flex: 1, paddingHorizontal: 18, paddingVertical: 10 }}>
        <View
          style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
        >
          <LookButton record={record} name={name} fallback="categoryLayers" disabled={disabled}>
            <View style={{ width: 44, height: 44, justifyContent: "center" }}>
              <Icon name={icon} size={24} color={above} />
            </View>
          </LookButton>
          {amount !== null && (
            <Text style={{ color: above, fontSize: 24, fontWeight: "700", ...tabular }}>
              {wholeMoney(amount)}
            </Text>
          )}
        </View>
        <View style={{ marginTop: "auto", paddingBottom: 6 }}>
          <TextInput
            accessibilityLabel="Name"
            autoFocus
            editable={!disabled}
            maxLength={80}
            maxFontSizeMultiplier={1.6}
            placeholder="Name this bucket"
            placeholderTextColor={withAlpha(below, 0.75)}
            value={name}
            onChangeText={onName}
            style={{ color: below, fontSize: 22, fontWeight: "700", padding: 0 }}
          />
          {byNow !== null && (
            <Text maxFontSizeMultiplier={1.6} style={{ color: below, fontSize: 14 }}>
              You usually spend {wholeMoney(byNow)} by now
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

const spentOn = (ids: readonly string[], amounts: UsualSpending["byNow"] | undefined) =>
  amounts && ids.length ? ids.reduce((sum, id) => sum + (amounts.get(id) ?? 0), 0) / 100 : null;

/** A new bucket on iPhone: what it looks like, how much it gets and what goes in it. */
export function NewBucket({
  buckets,
  categories,
  plan,
  month,
}: {
  buckets: readonly FinanceBudgetBucket[];
  categories: readonly FinanceCategory[];
  /** The approved budget. Without one there is no money to give a bucket. */
  plan: FinanceBudgetVersion | null;
  /** This month, as in 2026-12. A plan from a month that is over is never the one that changes. */
  month: string;
}) {
  const t = useTheme();
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const current = useCurrentSession();
  const look = useRecordLook("budget_bucket", undefined);
  const { usual } = useUsualSpending();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  // Null follows what the plan already gives the chosen categories.
  const [chosen, setChosen] = useState<number | null>(null);
  const [allCategories, setAllCategories] = useState(false);
  const [more, setMore] = useState(false);
  const [pending, setPending] = useState(false);
  const key = useRef(randomUUID());
  const leave = useDirtyDismiss(
    !!name || !!description || !!selected.length || look.drafted,
    pending,
  );

  const color = look.look.color ?? leaf;
  const icon = lookIcon(look.look, name, "categoryLayers");
  const room = plan && selected.length ? bucketRoom(plan, selected) : null;
  const most = room ? Math.floor(room.most / 100) : 0;
  const planned = room ? Math.round(room.planned / 100) : 0;
  const amount = room ? Math.min(chosen ?? planned, most) : null;
  const ranked = [...categories].sort(
    (a, b) => (usual?.byCategory.get(b.id) ?? 0) - (usual?.byCategory.get(a.id) ?? 0),
  );
  const shown = allCategories
    ? ranked
    : ranked.filter((category, index) => index < offered || selected.includes(category.id));
  const moving = selected.flatMap((id) => {
    const from = buckets.find((bucket) => bucket.categories.includes(id));
    const category = categories.find((item) => item.id === id);
    return from && category
      ? [`${categoryLabel(category.name)} moves here from ${from.name}.`]
      : [];
  });

  /** Puts the amount in the budget. True once the budget in use has it. */
  async function budgetAmount(dollars: number) {
    if (!plan) return false;
    const lines = withBucketAmount(
      plan,
      categories.filter((category) => selected.includes(category.id)),
      dollars * 100,
    );
    if (!lines) return false;
    const saved = await api.reviseFinanceBudget({
      name: "Monthly plan",
      planId: plan.planId,
      expectedVersion: plan.version,
      allocations: lines,
      assumptions: plan.assumptions,
      effectiveFrom: plan.effectiveFrom > month ? plan.effectiveFrom : month,
      rationale: `${name.trim()} gets ${wholeMoney(dollars)} a month.`,
      resources: plan.resources,
      idempotencyKey: randomUUID(),
    });
    return !!saved.data && (await approveBudget(api, saved.data, randomUUID()));
  }

  async function save() {
    if (pending || !name.trim()) return;
    setPending(true);
    const id = actionToast("Adding bucket…").loading();
    try {
      const result = await saveNewBucket(api, {
        name: name.trim(),
        description: description.trim() || null,
        categoryIds: selected,
        idempotencyKey: key.current,
      });
      if (!current()) return void dismissToast(id);
      if (result.outcome === "failed") {
        if (result.settled) key.current = randomUUID();
        actionToast(result.message).error({ id });
        return;
      }
      if (result.outcome === "added") {
        await look.saveFor(result.bucket.id, { color });
        // The budget changes only when the person chose an amount.
        const budgeted =
          chosen === null ||
          amount === null ||
          amount === planned ||
          (await budgetAmount(amount).catch(() => false));
        if (!current()) return void dismissToast(id);
        if (!result.filled)
          actionToast("Bucket added, but not its categories. Open it to choose them.").error({
            id,
          });
        else if (!budgeted)
          actionToast(
            `Bucket added, but its ${wholeMoney(amount ?? 0)} isn’t in your budget yet. Edit your plan to add it.`,
          ).error({ id });
        else actionToast(`${name.trim()} added`).success({ id });
      } else actionToast(result.message).info({ id });
      void client.invalidateQueries({ queryKey: ["finances", owner] });
      leave();
      router.back();
    } finally {
      if (current()) setPending(false);
    }
  }

  return (
    <MoneyCreatePage
      title="New bucket"
      onClose={() => router.back()}
      action={{
        label: "Add bucket",
        disabled: pending || !name.trim(),
        onPress: () => void save(),
      }}
    >
      <BucketPreview
        name={name}
        icon={icon}
        color={color}
        amount={amount}
        byNow={spentOn(selected, usual?.byNow)}
        disabled={pending}
        record={look}
        onName={setName}
      />
      <IconPicks
        record={look}
        name={name}
        fallback="categoryLayers"
        color={color}
        disabled={pending}
      />
      {amount !== null && (
        <View style={{ gap: 8 }}>
          <FieldLabel label="A month" />
          {most > 0 ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <StepButton
                icon="minus"
                label="$10 less"
                disabled={pending || amount <= 0}
                onPress={() => setChosen(Math.max(0, amount - 10))}
              />
              <View style={{ flex: 1 }}>
                <AmountDrag
                  label="A month"
                  value={amount}
                  words={wholeMoney(amount)}
                  max={most}
                  disabled={pending}
                  onChange={setChosen}
                >
                  <View style={{ height: 44, justifyContent: "center" }}>
                    <View
                      style={{
                        height: 10,
                        borderRadius: 5,
                        overflow: "hidden",
                        backgroundColor: withAlpha(t.ink, 0.12),
                      }}
                    >
                      <View
                        style={{
                          width: `${(amount / most) * 100}%`,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: color,
                        }}
                      />
                    </View>
                  </View>
                </AmountDrag>
              </View>
              <StepButton
                icon="add"
                label="$10 more"
                disabled={pending || amount >= most}
                onPress={() => setChosen(Math.min(most, amount + 10))}
              />
            </View>
          ) : (
            <SheetNote>{notes.spokenFor}</SheetNote>
          )}
          {most > 0 && amount === most && <SheetNote>{notes.most}</SheetNote>}
        </View>
      )}
      {categories.length > 0 && (
        <View style={{ gap: 8 }}>
          <FieldLabel label="What goes in it" />
          <View style={chipWrap}>
            {shown.map((category) => {
              const on = selected.includes(category.id);
              return (
                <PageChip
                  key={category.id}
                  label={categoryLabel(category.name)}
                  on={on}
                  disabled={pending}
                  onPress={() => {
                    setChosen(null);
                    setSelected((ids) =>
                      on ? ids.filter((id) => id !== category.id) : [...ids, category.id],
                    );
                  }}
                />
              );
            })}
            {!allCategories && shown.length < categories.length && (
              <PageChip label="More" icon="add" onPress={() => setAllCategories(true)} />
            )}
          </View>
          {moving.length > 0 && <SheetNote>{moving.join(" ")}</SheetNote>}
          {!plan && selected.length > 0 && <SheetNote>{notes.noBudget}</SheetNote>}
        </View>
      )}
      {more ? (
        <SurfaceInput
          label="Description"
          editable={!pending}
          maxLength={240}
          placeholder="Restaurants, coffee and delivery"
          value={description}
          onChangeText={setDescription}
        />
      ) : (
        <MoreLine onPress={() => setMore(true)} />
      )}
    </MoneyCreatePage>
  );
}
