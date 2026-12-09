import type {
  FinanceAccount,
  FinanceCategory,
  FinanceTransactionFlow,
  FinanceTransactionQuery,
} from "@personal-os/domain";
import { useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EnumChoice } from "../../components/forms/enum-choice";
import { EnumChoiceLabel } from "../../components/forms/enum-choice-label";
import { Action, Actions, Field, Group, Section } from "../../components/forms/form-rows";
import { SegmentedControl } from "../../components/forms/segmented-control";
import { Icon, type IconName } from "../../components/icons";
import { SettingsAccentProvider, useSettingsAccent } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";
import { categoryLabel } from "./category-presentation";
import { formatMoney } from "./presentation";
import { ReadState } from "./ui";

export interface TransactionView {
  /** Any of these categories; empty means every category. */
  categoryIds: string[];
  /** Also, or only, transactions without a category. */
  uncategorized: boolean;
  /** Any of these accounts; empty means every account. */
  accountIds: string[];
  flow: FinanceTransactionFlow | "all";
  /** Inclusive dollar bounds on the amount; either may be open. */
  minAmount: number | null;
  maxAmount: number | null;
  notes: "any" | "with" | "without";
  review: FinanceTransactionQuery["review"];
  sortBy: FinanceTransactionQuery["sortBy"];
  sortDirection: FinanceTransactionQuery["sortDirection"];
}
export const defaultTransactionView: TransactionView = {
  categoryIds: [],
  uncategorized: false,
  accountIds: [],
  flow: "all",
  minAmount: null,
  maxAmount: null,
  notes: "any",
  review: "all",
  sortBy: "date",
  sortDirection: "desc",
};

const reviewOptions = [
  { value: "all", label: "Any review state" },
  { value: "needs_review", label: "Needs review" },
  { value: "resolved", label: "No review needed" },
] as const;
const notesOptions = [
  { value: "any", label: "Any" },
  { value: "with", label: "Has notes" },
  { value: "without", label: "No notes" },
] as const;
const flowOptions = [
  { id: "all", label: "All" },
  { id: "out", label: "Out" },
  { id: "in", label: "In" },
  { id: "transfer", label: "Transfers" },
] as const;
const flowLabels: Record<FinanceTransactionFlow, string> = {
  in: "Money in",
  out: "Money out",
  transfer: "Transfers",
};
const sortOptions = [
  { value: "date", label: "Date" },
  { value: "amount", label: "Amount" },
  { value: "merchant", label: "Merchant" },
] as const;
const orderLabels: Record<TransactionView["sortBy"], Record<"asc" | "desc", string>> = {
  date: { desc: "Newest first", asc: "Oldest first" },
  amount: { desc: "Highest first", asc: "Lowest first" },
  merchant: { asc: "A to Z", desc: "Z to A" },
};
/** The order a person expects when first sorting by a field. */
const naturalOrder: Record<TransactionView["sortBy"], "asc" | "desc"> = {
  date: "desc",
  amount: "desc",
  merchant: "asc",
};

const reviewLabels: Record<TransactionView["review"], string> = {
  all: "Any review state",
  needs_review: "Needs review",
  resolved: "No review needed",
};
const sortLabels: Record<TransactionView["sortBy"], string> = {
  date: "Date",
  amount: "Amount",
  merchant: "Merchant",
};
export function reviewLabel(review: TransactionView["review"]) {
  return reviewLabels[review];
}
/** "Amount, highest first": the effective order in a person's words. */
export function sortSummary(view: TransactionView) {
  return `${sortLabels[view.sortBy]}, ${orderLabels[view.sortBy][view.sortDirection].toLowerCase()}`;
}
/** "$20.00 to $100.00", "$20.00 or more": an amount range in a person's words. */
export function amountSummary(view: Pick<TransactionView, "minAmount" | "maxAmount">) {
  const money = (value: number) => formatMoney(value, "USD");
  if (view.minAmount !== null && view.maxAmount !== null)
    return `${money(view.minAmount)} to ${money(view.maxAmount)}`;
  if (view.minAmount !== null) return `${money(view.minAmount)} or more`;
  if (view.maxAmount !== null) return `${money(view.maxAmount)} or less`;
  return "Any amount";
}

export interface ActiveFilter {
  key: string;
  label: string;
  /** What to merge into the view to remove only this filter. */
  clear: Partial<TransactionView>;
}

/** One removable description for each active filter; the list shows them as chips. */
export function activeFilters(
  view: TransactionView,
  names: { account: (id: string) => string; category: (id: string) => string },
  withCategory: boolean,
): ActiveFilter[] {
  const chips: ActiveFilter[] = [];
  if (view.flow !== "all")
    chips.push({ key: "flow", label: flowLabels[view.flow], clear: { flow: "all" } });
  if (view.minAmount !== null || view.maxAmount !== null)
    chips.push({
      key: "amount",
      label: amountSummary(view),
      clear: { minAmount: null, maxAmount: null },
    });
  for (const id of view.accountIds)
    chips.push({
      key: `account:${id}`,
      label: names.account(id),
      clear: { accountIds: view.accountIds.filter((value) => value !== id) },
    });
  if (withCategory) {
    for (const id of view.categoryIds)
      chips.push({
        key: `category:${id}`,
        label: names.category(id),
        clear: { categoryIds: view.categoryIds.filter((value) => value !== id) },
      });
    if (view.uncategorized)
      chips.push({ key: "uncategorized", label: "Uncategorized", clear: { uncategorized: false } });
  }
  if (view.notes !== "any")
    chips.push({
      key: "notes",
      label: view.notes === "with" ? "Has notes" : "No notes",
      clear: { notes: "any" },
    });
  if (view.review !== "all")
    chips.push({ key: "review", label: reviewLabels[view.review], clear: { review: "all" } });
  return chips;
}

/** Only what differs from the default is sent, so an untouched list keeps its original request. */
export function transactionViewQuery(view: TransactionView, withCategory: boolean) {
  const sorted = view.sortBy !== "date" || view.sortDirection !== "desc";
  return {
    accountIds: view.accountIds.length > 0 ? view.accountIds : undefined,
    categoryIds: withCategory && view.categoryIds.length > 0 ? view.categoryIds : undefined,
    uncategorized: withCategory && view.uncategorized ? true : undefined,
    flow: view.flow === "all" ? undefined : view.flow,
    minAmount: view.minAmount ?? undefined,
    maxAmount: view.maxAmount ?? undefined,
    hasNotes: view.notes === "any" ? undefined : view.notes === "with",
    review: view.review === "all" ? undefined : view.review,
    sortBy: sorted ? view.sortBy : undefined,
    sortDirection: sorted ? view.sortDirection : undefined,
  };
}

/** A typed dollar amount, or null for an empty or unreadable field. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/gu, "");
  if (!/^\d+(\.\d{0,2})?$/u.test(cleaned)) return null;
  return Number(cleaned);
}

type Read<T> = Parameters<typeof ReadState>[0]["query"] & { data: T | undefined };

/** Matching filters and presentation order for a transaction list; changes apply at once. */
export function TransactionFilters({
  view,
  categories,
  accounts,
  withCategory,
  withAccounts = true,
  onChange,
  onClose,
}: {
  view: TransactionView;
  categories: Read<FinanceCategory[]>;
  accounts: Read<FinanceAccount[]>;
  /** A list already scoped to one budget category does not offer a second category filter. */
  withCategory: boolean;
  /** A list already scoped to one account does not offer an account filter. */
  withAccounts?: boolean;
  onChange: (view: TransactionView) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [picking, setPicking] = useState<"accounts" | "categories" | null>(null);
  // The fields keep what was typed; the view takes it only once it reads as an amount.
  const [least, setLeast] = useState(view.minAmount?.toString() ?? "");
  const [most, setMost] = useState(view.maxAmount?.toString() ?? "");
  const reversed =
    view.minAmount !== null && view.maxAmount !== null && view.minAmount > view.maxAmount;
  const filtered =
    activeFilters(view, { account: () => "", category: () => "" }, withCategory).length > 0;
  const accountList = accounts.data ?? [];
  const categoryList = categories.data ?? [];
  const chosen = (count: number, total: number, all: string) =>
    count === 0 ? all : `${count} of ${total}`;
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title="Filters" label="Done" dismiss="trailing" onClose={onClose} />
        <SettingsAccentProvider workspace="finances">
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              gap: spacing.lg,
              paddingHorizontal: spacing.page,
              paddingBottom: Math.max(insets.bottom, spacing.page),
            }}
          >
            <SegmentedControl
              label="Money"
              options={flowOptions}
              value={view.flow}
              disabled={false}
              onChange={(flow) => onChange({ ...view, flow: flow as TransactionView["flow"] })}
            />
            <Section title="Amount">
              <Field
                label="At least"
                icon="wallet"
                keyboardType="decimal-pad"
                placeholder="Any"
                value={least}
                onChangeText={(text) => {
                  setLeast(text);
                  onChange({ ...view, minAmount: parseAmount(text) });
                }}
              />
              <Field
                label="At most"
                icon="wallet"
                keyboardType="decimal-pad"
                placeholder="Any"
                value={most}
                onChangeText={(text) => {
                  setMost(text);
                  onChange({ ...view, maxAmount: parseAmount(text) });
                }}
              />
            </Section>
            {reversed && (
              <Text style={{ color: t.secondary, fontSize: 13 }}>
                The smallest amount is larger than the largest, so nothing can match.
              </Text>
            )}
            <Group>
              {withAccounts && (
                <ReadState query={accounts}>
                  <ChoiceRow
                    label="Accounts"
                    icon="wallet"
                    value={chosen(view.accountIds.length, accountList.length, "All accounts")}
                    onPress={() => setPicking("accounts")}
                  />
                </ReadState>
              )}
              {withCategory && (
                <ReadState query={categories}>
                  <ChoiceRow
                    label="Categories"
                    icon="grid"
                    value={
                      view.uncategorized && view.categoryIds.length === 0
                        ? "Uncategorized"
                        : chosen(
                            view.categoryIds.length + (view.uncategorized ? 1 : 0),
                            categoryList.length + 1,
                            "All categories",
                          )
                    }
                    onPress={() => setPicking("categories")}
                  />
                </ReadState>
              )}
              <EnumChoice
                label="Review"
                icon="attention"
                value={view.review}
                options={reviewOptions}
                onChange={(value) =>
                  onChange({ ...view, review: value as TransactionView["review"] })
                }
              />
              <EnumChoice
                label="Notes"
                icon="note"
                value={view.notes}
                options={notesOptions}
                onChange={(value) =>
                  onChange({ ...view, notes: value as TransactionView["notes"] })
                }
              />
            </Group>
            <Group>
              <EnumChoice
                label="Sort by"
                value={view.sortBy}
                options={sortOptions}
                onChange={(value) => {
                  const sortBy = value as TransactionView["sortBy"];
                  onChange({ ...view, sortBy, sortDirection: naturalOrder[sortBy] });
                }}
              />
              <EnumChoice
                label="Order"
                value={view.sortDirection}
                options={(["desc", "asc"] as const).map((direction) => ({
                  value: direction,
                  label: orderLabels[view.sortBy][direction],
                }))}
                onChange={(value) =>
                  onChange({ ...view, sortDirection: value as TransactionView["sortDirection"] })
                }
              />
            </Group>
            <Actions inset={false}>
              <Action
                label="Reset filters"
                disabled={!filtered}
                onPress={() => {
                  setLeast("");
                  setMost("");
                  onChange({
                    ...defaultTransactionView,
                    sortBy: view.sortBy,
                    sortDirection: view.sortDirection,
                  });
                }}
              />
            </Actions>
          </ScrollView>
          {picking === "accounts" && (
            <MultiChoice
              title="Accounts"
              options={accountList.map((account) => ({ value: account.id, label: account.name }))}
              values={view.accountIds}
              onChange={(accountIds) => onChange({ ...view, accountIds })}
              onClose={() => setPicking(null)}
            />
          )}
          {picking === "categories" && (
            <MultiChoice
              title="Categories"
              options={[
                { value: uncategorizedValue, label: "Uncategorized" },
                ...categoryList.map((item) => ({
                  value: item.id,
                  label: categoryLabel(item.name),
                })),
              ]}
              values={[...(view.uncategorized ? [uncategorizedValue] : []), ...view.categoryIds]}
              onChange={(values) =>
                onChange({
                  ...view,
                  uncategorized: values.includes(uncategorizedValue),
                  categoryIds: values.filter((value) => value !== uncategorizedValue),
                })
              }
              onClose={() => setPicking(null)}
            />
          )}
        </SettingsAccentProvider>
      </View>
    </Modal>
  );
}

/** Never a category id, so it can share the category picker's value list. */
const uncategorizedValue = "uncategorized";

function ChoiceRow({
  label,
  icon,
  value,
  onPress,
}: {
  label: string;
  icon: IconName;
  value: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      <EnumChoiceLabel
        label={label}
        icon={icon}
        value={value}
        valueLabel={value}
        options={[]}
        onChange={() => undefined}
      />
    </Pressable>
  );
}

/** Choose any number of options; none chosen means all of them. */
export function MultiChoice({
  title,
  options,
  values,
  onChange,
  onClose,
}: {
  title: string;
  options: { value: string; label: string }[];
  values: string[];
  onChange: (values: string[]) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const accent = useSettingsAccent();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title={title} label="Done" dismiss="trailing" onClose={onClose} />
        <ScrollView
          contentContainerStyle={{
            gap: spacing.lg,
            paddingHorizontal: spacing.page,
            paddingBottom: Math.max(insets.bottom, spacing.page),
          }}
        >
          <Group>
            {options.map((option) => {
              const checked = values.includes(option.value);
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="checkbox"
                  accessibilityLabel={option.label}
                  accessibilityState={{ checked, selected: checked }}
                  onPress={() =>
                    onChange(
                      checked
                        ? values.filter((value) => value !== option.value)
                        : [...values, option.value],
                    )
                  }
                  style={{
                    minHeight: 44,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.md,
                    paddingHorizontal: spacing.lg,
                    paddingVertical: spacing.md,
                  }}
                >
                  <Text style={{ flex: 1, color: t.ink, fontSize: 17 }}>{option.label}</Text>
                  {checked && <Icon name="save" color={accent} size={20} />}
                </Pressable>
              );
            })}
          </Group>
          <Actions inset={false}>
            <Action label="Show all" disabled={values.length === 0} onPress={() => onChange([])} />
          </Actions>
        </ScrollView>
      </View>
    </Modal>
  );
}
