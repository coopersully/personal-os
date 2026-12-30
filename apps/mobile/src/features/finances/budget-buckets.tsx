import type {
  FinanceBudgetBucket,
  FinanceBudgetBucketRollup,
  FinanceBudgetBucketTaxonomy,
  FinanceCategory,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { editorDismissOptions } from "../../components/editor-header";
import { Action, Actions, ToggleRow } from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace, useFormKeyboardOffset } from "../../components/forms/form-save";
import { PaddedSurfaceRows } from "../../components/forms/section-content";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { Placeholder } from "../../components/placeholder";
import { RoundButton } from "../../components/round-button";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useLooks, useRecordLook } from "../appearance/data";
import { LookRow } from "../appearance/look-editor";
import { lookIcon, RecordIcon } from "../appearance/record-icon";
import { TextRow } from "./account-editor";
import { bucketNameTaken, fillBucket, newBucket } from "./bucket-save";
import { monthName, writeFailure } from "./budget-write";
import { categoryIcon, categoryLabel } from "./category-presentation";
import { MoneyCreateWaiting } from "./create-page";
import { useCurrentSession } from "./current-session";
import { useFinance, useFinanceRead } from "./data";
import { confirmChoice } from "./goal-confirm";
import { monthName as shortMonth, wholeMoney } from "./money-pictures";
import { appliedTransaction } from "./mutations";
import { NewBucket } from "./new-bucket";
import { formatMoney } from "./presentation";
import { PushedPage } from "./pushed-page";
import { moneyTone } from "./sheet";
import { BucketBar, bucketArtHeight, bucketColor, SpendingWater } from "./spending-picture";
import {
  Card,
  Copy,
  FinanceFloatingAdd,
  FinanceRow,
  FinanceScreen,
  financeReads,
  ReadState,
  Section,
} from "./ui";

const route = "/finance-budget-plan" as const;
const useBuckets = (month: string) =>
  useFinanceRead(["budget-buckets", month], (api) => api.listFinanceBudgetBuckets(month));
const count = (n: number) => `${n} ${n === 1 ? "category" : "categories"}`;

function BucketIcon({ bucket }: { bucket: FinanceBudgetBucket }) {
  const look = useLooks()("budget_bucket", bucket.id);
  return (
    <RecordIcon icon={lookIcon(look, bucket.name, "categoryLayers")} color={look.color} size={32} />
  );
}

/** The month's buckets: what each has used, and a tap to change it. */
export function BudgetBuckets({ month }: { month: string }) {
  return hasPictures ? <BucketsPicturePage month={month} /> : <BucketsPage month={month} />;
}

type Rollup = Pick<FinanceBudgetBucketRollup, "budgeted" | "remaining" | "spent">;
const addUp = (rollups: readonly Rollup[]) =>
  rollups.reduce(
    (sum, item) => ({
      budgeted: sum.budgeted + item.budgeted,
      remaining: sum.remaining + item.remaining,
      spent: sum.spent + item.spent,
    }),
    { budgeted: 0, remaining: 0, spent: 0 },
  );

/** What is left in the buckets that have a limit, or what was spent when none has one. */
export function bucketsPicture(
  taxonomy: FinanceBudgetBucketTaxonomy | null | undefined,
  month: string,
  failed: boolean,
): PictureProps {
  const plain = { palette: picturePalette.fog, art: null, artHeight: 44 };
  if (taxonomy === undefined)
    return {
      ...plain,
      ...(!failed && { palette: picturePalette.checking, waiting: true, titleSize: "small" }),
      title: failed ? "I couldn’t load your buckets" : "Adding up your buckets",
    };
  if (!taxonomy?.buckets.length)
    return {
      ...plain,
      title: "No buckets yet",
      detail: "Put categories together, like restaurants and coffee, and watch them as one.",
    };
  const uncategorized = taxonomy.uncategorizedSpent ?? 0;
  const palette = picturePalette.spending;
  const name = shortMonth(`${month}-01`);
  const limited = addUp(taxonomy.rollups.filter((item) => item.budgeted > 0));
  if (!limited.budgeted)
    return {
      ...plain,
      palette,
      titleSize: "small",
      title: `Spent in ${name}`,
      figure: wholeMoney(addUp(taxonomy.rollups).spent + uncategorized),
      detail: "None of your buckets has a limit yet.",
    };
  const over = Math.round(limited.remaining) < 0;
  const others = addUp(taxonomy.rollups.filter((item) => !item.budgeted)).spent + uncategorized;
  const label = `${wholeMoney(limited.spent)} of ${wholeMoney(limited.budgeted)}`;
  return {
    palette,
    titleSize: "small",
    title: over ? `Over your ${name} limits` : `Left in ${name}`,
    figure: wholeMoney(Math.abs(limited.remaining)),
    detail:
      Math.round(others) > 0
        ? `And ${wholeMoney(others)} spent where there is no limit.`
        : undefined,
    art: (
      <SpendingWater
        height={bucketArtHeight}
        spent={limited.spent}
        limit={limited.budgeted}
        usual={null}
        spentLabel={label}
        usualLabel=""
        tight={limited.spent > limited.budgeted * 0.85}
      />
    ),
    artHeight: bucketArtHeight,
    artLabel: `${label} spent`,
  };
}

function bucketWords(rollup: Rollup | undefined, categories: number) {
  if (!rollup) return count(categories);
  if (!rollup.budgeted) return `${wholeMoney(rollup.spent)} spent, no limit`;
  const over = Math.round(-rollup.remaining);
  return [
    `${wholeMoney(rollup.spent)} of ${wholeMoney(rollup.budgeted)}`,
    over > 0 ? `${wholeMoney(over)} over` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Budget buckets on iPhone: one list, each with what it has used of its limit. */
function BucketsPicturePage({ month }: { month: string }) {
  const query = useBuckets(month);
  const looks = useLooks();
  const taxonomy = query.data?.taxonomy;
  const rollups = new Map(taxonomy?.rollups.map((item) => [item.bucketId, item]));
  const rest = rollups.get(null);
  const uncategorized = taxonomy?.uncategorizedSpent ?? 0;
  const add = () => router.push({ pathname: route, params: { view: "bucket", month } });
  return (
    <PushedPage title="Budget buckets" parent="/finances/spending">
      <View style={{ flex: 1 }}>
        <PictureScreen
          tabBar={false}
          refreshScope={financeReads}
          picture={bucketsPicture(query.data && taxonomy, month, query.isError)}
        >
          <ReadState query={query}>
            <View style={{ gap: 10 }}>
              {taxonomy?.buckets.map((bucket, place) => {
                const look = looks("budget_bucket", bucket.id);
                const icon = look.icon
                  ? lookIcon(look, "", "categoryLayers")
                  : categoryIcon(bucket.name, undefined, "bucket");
                const rollup = rollups.get(bucket.id);
                return (
                  <BucketBar
                    key={bucket.id}
                    name={bucket.name}
                    icon={icon}
                    color={bucketColor(icon, place, look.color)}
                    spent={rollup?.spent ?? 0}
                    limit={rollup?.budgeted || null}
                    detail={bucketWords(rollup, bucket.categories.length)}
                    accessibilityHint="Edit this bucket"
                    onPress={() =>
                      router.push({
                        pathname: route,
                        params: { view: "bucket", id: bucket.id, month },
                      })
                    }
                  />
                );
              })}
              {rest && (rest.spent > 0 || rest.budgeted > 0) && (
                <BucketBar
                  name="Not in a bucket"
                  icon="categoryTags"
                  color={moneyTone.gray}
                  spent={rest.spent}
                  limit={rest.budgeted || null}
                  detail={bucketWords(rest, 0)}
                />
              )}
              {!!taxonomy?.buckets.length && uncategorized > 0 && (
                <BucketBar
                  name="No category yet"
                  icon="categoryTags"
                  color={moneyTone.gray}
                  spent={uncategorized}
                  limit={null}
                  detail={`${wholeMoney(uncategorized)} spent, not counted in a bucket`}
                />
              )}
            </View>
          </ReadState>
          {/* The last row scrolls clear of the round button. */}
          <View style={{ height: 72 }} />
        </PictureScreen>
        <RoundButton icon="add" workspace="finances" label="Add bucket" onPress={add} />
      </View>
    </PushedPage>
  );
}

function BucketsPage({ month }: { month: string }) {
  const query = useBuckets(month);
  const taxonomy = query.data?.taxonomy;
  return (
    <View style={{ flex: 1 }}>
      <FinanceScreen title="Budget buckets">
        <Copy secondary>
          Buckets group transaction categories for planning. A category belongs to one bucket.
        </Copy>
        <ReadState query={query}>
          {taxonomy?.buckets.length ? (
            <>
              <Section title={monthName(month)}>
                <Card rows>
                  {taxonomy.rollups.map((rollup) => (
                    <FinanceRow
                      key={rollup.bucketId ?? "unmapped"}
                      title={rollup.label}
                      subtitle={count(rollup.categoryIds.length)}
                      value={
                        rollup.budgeted
                          ? `${formatMoney(rollup.spent, "USD")} of ${formatMoney(rollup.budgeted, "USD")}`
                          : `${formatMoney(rollup.spent, "USD")} spent, no limit`
                      }
                      valueTone={rollup.budgeted && rollup.remaining < 0 ? "attention" : undefined}
                      icon="categoryLayers"
                    />
                  ))}
                  {!!taxonomy.uncategorizedSpent && (
                    <FinanceRow
                      title="No category yet"
                      subtitle="Not counted in a bucket"
                      value={`${formatMoney(taxonomy.uncategorizedSpent, "USD")} spent`}
                      icon="categoryLayers"
                    />
                  )}
                </Card>
              </Section>
              <Section title="Buckets">
                <Card rows>
                  {taxonomy.buckets.map((bucket) => (
                    <FinanceRow
                      key={bucket.id}
                      title={bucket.name}
                      subtitle={bucket.description ?? count(bucket.categories.length)}
                      leading={<BucketIcon bucket={bucket} />}
                      onPress={() =>
                        router.push({
                          pathname: route,
                          params: { view: "bucket", id: bucket.id, month },
                        })
                      }
                    />
                  ))}
                </Card>
              </Section>
            </>
          ) : (
            <Copy secondary>
              No buckets yet. Category limits stay under Unmapped categories until you add one.
            </Copy>
          )}
        </ReadState>
        <View style={{ height: 80 }} />
      </FinanceScreen>
      <FinanceFloatingAdd
        label="Add bucket"
        onPress={() => router.push({ pathname: route, params: { view: "bucket", month } })}
      />
    </View>
  );
}

function BucketForm({
  record,
  buckets,
  categories,
  onReload,
}: {
  record: FinanceBudgetBucket | null;
  buckets: FinanceBudgetBucket[];
  categories: FinanceCategory[];
  onReload: () => void;
}) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const keyboardOffset = useFormKeyboardOffset();
  const current = useCurrentSession();
  // The reviewed version stays with the draft; a background refresh never replaces either.
  const [snapshot] = useState(record);
  const [name, setName] = useState(snapshot?.name ?? "");
  const [description, setDescription] = useState(snapshot?.description ?? "");
  const [selected, setSelected] = useState(snapshot?.categories ?? []);
  const look = useRecordLook("budget_bucket", snapshot?.id);
  const [edited, setEdited] = useState(false);
  const [pending, setPending] = useState(false);
  const [stale, setStale] = useState(false);
  const lock = useRef(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const invalid = !name.trim();
  const close = () =>
    edited
      ? confirmChoice({
          title: "Discard changes?",
          message: "Unsaved edits to this bucket will be lost.",
          cancel: "Keep editing",
          accept: "Discard",
          destructive: true,
          onAccept: () => router.back(),
        })
      : router.back();
  const reload = () =>
    confirmChoice({
      title: "Reload latest version?",
      message: "Your draft will be replaced by the bucket as it is now.",
      cancel: "Keep draft",
      accept: "Reload",
      destructive: true,
      onAccept: onReload,
    });

  async function save() {
    if (lock.current || !edited || stale || invalid) return;
    const nextDescription = description.trim() || null;
    const sameCategories =
      !!snapshot &&
      selected.length === snapshot.categories.length &&
      selected.every((id) => snapshot.categories.includes(id));
    const changes = snapshot
      ? {
          ...(name.trim() !== snapshot.name ? { name: name.trim() } : {}),
          ...(nextDescription !== snapshot.description ? { description: nextDescription } : {}),
          ...(sameCategories ? {} : { categoryIds: selected }),
        }
      : { name: name.trim(), description: nextDescription };
    if (snapshot && !Object.keys(changes).length) {
      actionToast("No changes to save").info();
      router.back();
      return;
    }
    const payload = JSON.stringify({ id: snapshot?.id, version: snapshot?.version, changes });
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: randomUUID() };
    const idempotencyKey = attempt.current.key;
    lock.current = true;
    setPending(true);
    const id = actionToast(snapshot ? "Saving bucket…" : "Adding bucket…").loading();
    try {
      const result = snapshot
        ? await api.updateFinanceBudgetBucket(snapshot.id, {
            ...changes,
            expectedVersion: snapshot.version,
            idempotencyKey,
          })
        : await api.createFinanceBudgetBucket({
            name: name.trim(),
            description: nextDescription,
            idempotencyKey,
          });
      if (!current()) return void dismissToast(id);
      attempt.current = null;
      // Spending and the category pages group by bucket too.
      void client.invalidateQueries({ queryKey: ["finances", owner] });
      if (!appliedTransaction(result)) {
        actionToast(
          "status" in result && result.status === "needs_input"
            ? "More information is needed. The bucket has not changed."
            : "Submitted for approval. The bucket has not changed.",
        ).info({ id });
        router.back();
        return;
      }
      const added = snapshot ? null : newBucket(result, name.trim());
      if (added) {
        await look.saveFor(added.id);
        // A new bucket is made first and filled second. It stays if filling it fails.
        const filled = await fillBucket(api, added, selected);
        void client.invalidateQueries({ queryKey: ["finances", owner] });
        if (!current()) return void dismissToast(id);
        if (!filled) {
          actionToast("Bucket added, but not its categories. Open it to choose them.").error({
            id,
          });
          router.back();
          return;
        }
      }
      actionToast(snapshot ? "Bucket saved" : "Bucket added").success({ id });
      router.back();
    } catch (error) {
      if (!current()) return void dismissToast(id);
      const failure = writeFailure(error);
      if (failure !== "unknown" && failure !== "in_progress") attempt.current = null;
      const taken = bucketNameTaken(error);
      if (failure === "conflict" && !taken) {
        setStale(true);
        void client.invalidateQueries({ queryKey: ["finances", owner, "budget-buckets"] });
      }
      actionToast(
        taken
          ? "A bucket with that name already exists. Choose another name."
          : failure === "conflict"
            ? "This bucket changed elsewhere. Your draft is still here; reload the latest version to edit it."
            : failure === "failed_before"
              ? "That save failed and nothing was saved. Your draft is still here; save again to retry."
              : failure === "in_progress"
                ? "This save is still in progress. Wait a moment, then save again."
                : failure === "rejected"
                  ? "Couldn’t save this bucket. Your draft is still here."
                  : "Couldn’t confirm the save. Your draft is still here; saving again won’t apply it twice.",
      ).error({ id });
    } finally {
      lock.current = false;
      if (current()) setPending(false);
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: "",
          gestureEnabled: false,
          headerBackVisible: false,
          ...editorDismissOptions({
            label: edited ? "Cancel" : "Close",
            onPress: close,
            disabled: pending,
          }),
        }}
      />
      <SettingsAccentProvider workspace="finances">
        <FinanceScreen editor title={snapshot ? "Edit bucket" : "Add bucket"}>
          {stale && (
            // The toast reports the conflict; only its recovery control stays on the page.
            <Actions inset={false}>
              <Action label="Reload latest version" disabled={pending} onPress={reload} />
            </Actions>
          )}
          <Card rows>
            <PaddedSurfaceRows>
              <TextRow
                label="Name"
                value={name}
                onChangeText={(value) => {
                  setName(value);
                  setEdited(true);
                }}
                editable={!pending}
                maxLength={80}
                placeholder="Required"
              />
              <LookRow record={look} name={name} fallback="categoryLayers" disabled={pending} />
              <TextRow
                label="Description"
                value={description}
                onChangeText={(value) => {
                  setDescription(value);
                  setEdited(true);
                }}
                editable={!pending}
                maxLength={240}
                placeholder="Optional"
              />
            </PaddedSurfaceRows>
          </Card>
          {categories.length > 0 && (
            <Section title="Categories">
              <Card rows>
                <PaddedSurfaceRows>
                  {categories.map((category) => {
                    const on = selected.includes(category.id);
                    const other = buckets.find(
                      (item) => item.id !== snapshot?.id && item.categories.includes(category.id),
                    );
                    return (
                      <ToggleRow
                        key={category.id}
                        label={categoryLabel(category.name)}
                        detail={
                          other && !on
                            ? `In ${other.name}. Turning this on moves it here.`
                            : undefined
                        }
                        value={on}
                        disabled={pending}
                        onChange={(value) => {
                          setSelected((list) =>
                            value
                              ? [...list.filter((id) => id !== category.id), category.id]
                              : list.filter((id) => id !== category.id),
                          );
                          setEdited(true);
                        }}
                      />
                    );
                  })}
                </PaddedSurfaceRows>
              </Card>
            </Section>
          )}
          <View style={{ height: 80 }} />
        </FinanceScreen>
        <FormSaveSpace />
        <FormSave
          label={snapshot ? "Save changes" : "Add bucket"}
          workspace="finances"
          keyboardOffset={keyboardOffset}
          disabled={!edited || pending || stale || invalid}
          onPress={() => void save()}
        />
      </SettingsAccentProvider>
    </View>
  );
}

/** Adds a bucket, or edits the name, description and categories of the bucket named by `id`. */
export function BudgetBucketEditor({ id, month }: { id?: string; month: string }) {
  const query = useBuckets(month);
  const categories = useFinanceRead(["categories"], (api) => api.getFinanceCategories());
  const plan = useFinanceRead(["budget"], (api) => api.getFinanceBudget(), hasPictures && !id);
  const [generation, setGeneration] = useState(0);
  const current = useCurrentSession();
  const buckets = query.data?.taxonomy?.buckets ?? [];
  const record = id ? buckets.find((item) => item.id === id) : null;
  async function reload() {
    const feedback = actionToast("Loading the latest bucket…").loading();
    const result = await query.refetch();
    if (!current()) return void dismissToast(feedback);
    if (result.isError) {
      actionToast("Couldn’t load the latest bucket. Your draft is still here.").error({
        id: feedback,
      });
      return;
    }
    actionToast("Latest bucket loaded").success({ id: feedback });
    setGeneration((value) => value + 1);
  }
  if (hasPictures && !id) {
    // A budget that can't be read only leaves out the amount.
    if (query.data && categories.data && !plan.isPending)
      return (
        <NewBucket
          buckets={buckets}
          categories={categories.data}
          month={month}
          plan={plan.data?.data?.status === "active" ? plan.data.data : null}
        />
      );
    return (
      <MoneyCreateWaiting title="New bucket" onClose={() => router.back()}>
        <ReadState query={query}>
          <ReadState query={categories}>
            <Placeholder label="Loading finance data" />
          </ReadState>
        </ReadState>
      </MoneyCreateWaiting>
    );
  }
  return (
    <ReadState query={query}>
      {record === undefined ? (
        <FinanceScreen title="Bucket">
          <Copy secondary>This bucket is unavailable.</Copy>
        </FinanceScreen>
      ) : (
        <ReadState query={categories}>
          <BucketForm
            key={generation}
            record={record}
            buckets={buckets}
            categories={categories.data ?? []}
            onReload={() => void reload()}
          />
        </ReadState>
      )}
    </ReadState>
  );
}
