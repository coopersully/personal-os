import type { FinanceCategory, FinanceTransaction } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Alert } from "../../components/alert";
import { Modal } from "../../components/modal";
import { useTheme } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { LookButton } from "../appearance/look-editor";
import { LookChoices, LookPatch, LookPreview } from "../appearance/look-fields";
import { lookIcon } from "../appearance/record-icon";
import { SurfaceInput } from "../tasks/create-page";
import { ChoiceRow, rowGray } from "../tasks/create-rows";
import { fillBucket } from "./bucket-save";
import { categoryLabel } from "./category-presentation";
import { MoneyCreatePage } from "./create-page";
import { useFinance, useFinanceRead } from "./data";
import { confirmedRejection } from "./mutations";
import { formatLocalDate, formatMoney } from "./presentation";
import { CheckTile, IconTile, moneyTone, SheetRow, SheetRows } from "./sheet";
import { spendingMonth } from "./spending-math";
import { useBulkCategorize } from "./transaction-bulk";

const violet = "#7928ff";
const fits = (total: number) => `${total} look${total === 1 ? "s" : ""} like this`;

/** Past charges whose shop says the category's name. Nothing moves until the person looks. */
function PastCharges({
  term,
  chosen,
  onChoose,
}: {
  term: string;
  /** Null until the list was opened, which is what offers to move them. */
  chosen: readonly FinanceTransaction[] | null;
  onChoose: (records: FinanceTransaction[] | null) => void;
}) {
  const matches = useFinanceRead(
    ["transactions", "category-matches", term],
    (api) => api.listFinanceTransactions({ search: term, limit: 50 }),
    term.length > 2,
  );
  const items = (matches.data?.items ?? []).filter(
    (item) => item.direction === "expense" && !item.pending,
  );
  if (!items.length) return null;
  return (
    <SheetRows>
      <SheetRow
        title="Move past charges"
        detail={fits(items.length)}
        value={chosen ? `${chosen.length} chosen` : "Review"}
        leading={<IconTile icon="receipt" tone={rowGray} />}
        onPress={() => onChoose(chosen ? null : items)}
      />
      {chosen &&
        items.map((item) => {
          const on = chosen.some(({ id }) => id === item.id);
          return (
            <SheetRow
              key={item.id}
              title={item.merchant}
              detail={formatLocalDate(item.date)}
              value={formatMoney(item.amount, item.currencyCode)}
              leading={
                <View style={{ width: 36, alignItems: "center" }}>
                  {on ? <CheckTile /> : <Unchecked />}
                </View>
              }
              accessibilityLabel={`${on ? "Leave out" : "Move"} ${item.merchant}, ${formatLocalDate(item.date)}`}
              onPress={() =>
                onChoose(on ? chosen.filter(({ id }) => id !== item.id) : [...chosen, item])
              }
            />
          );
        })}
    </SheetRows>
  );
}

function Unchecked() {
  const t = useTheme();
  return (
    <View
      style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: t.secondary }}
    />
  );
}

/** A new category on iPhone: how it looks, its bucket and the charges that already fit. */
export function NewCategory({
  categories,
  onCreated,
  onClose,
}: {
  categories: readonly FinanceCategory[];
  onCreated: (category: FinanceCategory) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const { api, owner, timezone, currentSession } = useFinance();
  const client = useQueryClient();
  const look = useRecordLook("finance_category", undefined);
  const [name, setName] = useState("");
  const [term, setTerm] = useState("");
  const [bucketId, setBucketId] = useState("");
  const [chosen, setChosen] = useState<FinanceTransaction[] | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const bulk = useBulkCategorize(
    () => void client.invalidateQueries({ queryKey: ["finances", owner] }),
  );
  const month = timezone ? spendingMonth(timezone) : undefined;
  const buckets = useFinanceRead(["budget-buckets", month], (api) =>
    api.listFinanceBudgetBuckets(month),
  );
  const options = buckets.data?.taxonomy?.buckets ?? [];
  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(name.trim());
      setChosen(null);
    }, 400);
    return () => clearTimeout(timer);
  }, [name]);

  const color = look.look.color ?? violet;
  const close = () =>
    name || look.drafted
      ? Alert.alert("Discard changes?", "This category will not be added.", [
          { text: "Keep editing", style: "cancel" },
          { text: "Discard", style: "destructive", onPress: onClose },
        ])
      : onClose();

  async function save() {
    const typed = name.trim();
    if (busy.current || !typed) return;
    // Compared as displayed: a second category that reads the same is a duplicate to a person.
    const existing = categories.find(
      (item) => categoryLabel(item.name).trim().toLowerCase() === typed.toLowerCase(),
    );
    if (existing) {
      actionToast(`“${categoryLabel(existing.name)}” already exists. It is now selected.`).info();
      onCreated(existing);
      onClose();
      return;
    }
    busy.current = true;
    setPending(true);
    const id = actionToast("Adding category…").loading();
    try {
      const category = await api.createFinanceCategory({ name: typed });
      if (!currentSession()) return void dismissToast(id);
      await look.saveFor(category.id, { color });
      const bucket = options.find((item) => item.id === bucketId);
      const filed = !bucket || (await fillBucket(api, bucket, [...bucket.categories, category.id]));
      if (!currentSession()) return void dismissToast(id);
      client.setQueryData<FinanceCategory[]>(["finances", owner, "categories"], (rows) =>
        rows && !rows.some((item) => item.id === category.id) ? [...rows, category] : rows,
      );
      // Joining a bucket changes that bucket's totals in Spending as well.
      void client.invalidateQueries({
        queryKey: ["finances", owner, ...(bucket ? [] : ["categories"])],
      });
      if (filed) actionToast(`${categoryLabel(category.name)} added`).success({ id });
      else
        actionToast(`${categoryLabel(category.name)} added, but not to ${bucket?.name}.`).error({
          id,
        });
      // Its own toast follows, so a charge that can't move is never hidden behind the category.
      if (chosen?.length) await bulk.apply(category, chosen);
      onCreated(category);
      onClose();
    } catch (error) {
      if (!currentSession()) return void dismissToast(id);
      actionToast(
        confirmedRejection(error)
          ? "Couldn’t add this category. Check the name and try again."
          : "Couldn’t confirm the category was added. Adding it again will not create a duplicate.",
      ).error({ id });
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <MoneyCreatePage
        sheet
        title="New category"
        onClose={close}
        action={{
          label: "Add category",
          disabled: pending || !name.trim(),
          onPress: () => void save(),
        }}
      >
        <LookPreview
          color={color}
          icon={
            <LookButton
              record={look}
              name={name}
              fallback="categoryTags"
              standard={{ color }}
              disabled={pending}
            >
              <LookPatch icon={lookIcon(look.look, name, "categoryTags")} color={color} />
            </LookButton>
          }
        >
          <TextInput
            accessibilityLabel="New category name"
            autoFocus
            editable={!pending}
            maxLength={80}
            maxFontSizeMultiplier={1.6}
            placeholder="Name"
            placeholderTextColor={t.secondary}
            value={name}
            onChangeText={setName}
            style={{
              color: t.ink,
              fontSize: 24,
              fontWeight: "700",
              letterSpacing: -0.4,
              padding: 0,
            }}
          />
          {!!look.look.description && (
            <Text style={{ color: t.secondary, fontSize: 15 }}>{look.look.description}</Text>
          )}
        </LookPreview>
        <SurfaceInput
          label="Description"
          editable={!pending}
          maxLength={500}
          placeholder="What belongs in it"
          value={look.look.description ?? ""}
          onChangeText={(description) => void look.change({ description })}
        />
        <LookChoices
          record={look}
          name={name}
          fallback="categoryTags"
          color={color}
          disabled={pending}
        />
        {options.length > 0 && (
          <SheetRows>
            <ChoiceRow
              label="Bucket"
              icon="categoryLayers"
              color={moneyTone.leaf}
              value={bucketId}
              options={[
                { value: "", label: "None" },
                ...options.map((bucket) => ({ value: bucket.id, label: bucket.name })),
              ]}
              onChange={setBucketId}
            />
          </SheetRows>
        )}
        <PastCharges term={term} chosen={chosen} onChoose={setChosen} />
      </MoneyCreatePage>
    </Modal>
  );
}
