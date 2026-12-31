import { ApiClientError } from "@personal-os/api-client";
import { spendingCoverage } from "@personal-os/client-features/finance";
import type {
  FinanceSpendingQuery,
  FinanceSpendingReferenceFilter,
  FinanceSpendingScope,
  FinanceTransaction,
} from "@personal-os/domain";
import { dateIn } from "@personal-os/domain";
import {
  type InfiniteData,
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { ActivityIndicator, TextInput, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Alert } from "../../components/alert";
import { FilterChip } from "../../components/filter-chip";
import { EntityPicker } from "../../components/forms/entity-picker";
import { EnumChoice } from "../../components/forms/enum-choice";
import { Action, Actions, Group } from "../../components/forms/form-rows";
import { useWorkspaceHeader } from "../../components/header-page";
import { Icon } from "../../components/icons";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { useCategoryIcon } from "./category-look";
import { categoryLabel, transactionCategoryLabel } from "./category-presentation";
import { useFinance, useFinanceRead } from "./data";
import { useManualCreation } from "./manual-creation";
import { monthName } from "./money-pictures";
import { openMonths } from "./months-data";
import {
  dateRangeLabel,
  formatLocalDate,
  formatMoney,
  recordAmount,
  reviewStatus,
  transactionAmount,
} from "./presentation";
import {
  IconTile,
  iconTone,
  moneyTone,
  SheetNote,
  SheetPage,
  SheetRow,
  SheetRows,
  Words,
} from "./sheet";
import { SpendingChart } from "./spending-chart";
import {
  readSpendingOrigin,
  spendingBasisLine,
  useSpendingAgain,
  useSpendingPreferences,
} from "./spending-data";
import {
  customRangeProblem,
  earlierMonthScopes,
  type SpendingPeriod,
  spendingComparisonScopes,
  spendingRange,
} from "./spending-math";
import { findGroup, SpendingBuckets, SpendingShops, spendingPicture } from "./spending-summary";
import {
  CustomRange,
  type OpenSpendingEvidence,
  SpendingList,
  SpendingRhythm,
  SpendingTrends,
} from "./spending-views";
import { StatementCoverage } from "./statement-coverage";
import { TidyUp } from "./tidy-up";
import { useTransactionHold } from "./transaction-actions";
import { selectionLimit, useBulkCategorize } from "./transaction-bulk";
import { useTransactionExport } from "./transaction-export";
import {
  activeFilters,
  defaultTransactionView,
  sortSummary,
  TransactionFilters,
  transactionViewQuery,
} from "./transaction-filters";
import {
  AddControl,
  BackRow,
  Card,
  Copy,
  FinanceRow,
  FinanceScreen,
  financeReads,
  Metric,
  ReadState,
  Segments,
  useFinancePageRefresh,
} from "./ui";

type Held = { item: FinanceTransaction; onSelect: (() => void) | undefined; held: boolean };
/** A row in a list of transactions. While several are being chosen, a hold does nothing. */
function HeldSheetRow({ item, onSelect, held, ...row }: Held & ComponentProps<typeof SheetRow>) {
  const hold = useTransactionHold(item, onSelect);
  return <SheetRow {...row} hold={held ? hold : undefined} />;
}
function HeldFinanceRow({
  item,
  onSelect,
  held,
  ...row
}: Held & ComponentProps<typeof FinanceRow>) {
  const hold = useTransactionHold(item, onSelect);
  return <FinanceRow {...row} hold={held ? hold : undefined} />;
}

/** The list on an iPhone page whose "…" has its commands. */
function TransactionRows({
  rows,
  selection,
  busy,
  onToggle,
  onSelect,
  more,
}: {
  rows: readonly FinanceTransaction[];
  selection: readonly string[] | null;
  /** A selection being saved, or rows about to be replaced. */
  busy: boolean;
  onToggle: (id: string) => void;
  /** Starts a selection with this row, when the list can be selected. */
  onSelect: ((id: string) => void) | undefined;
  more: { loading: boolean; load: () => void } | null;
}) {
  const categoryIcon = useCategoryIcon();
  if (!rows.length) return <SheetNote>{noTransactions}</SheetNote>;
  return (
    <SheetRows>
      {[
        ...rows.map((item) => {
          const chosen = !!selection?.includes(item.id);
          const icon = categoryIcon(transactionCategoryLabel(item));
          const income = item.direction === "income";
          return (
            <HeldSheetRow
              key={item.id}
              item={item}
              held={!selection && !busy}
              onSelect={onSelect && (() => onSelect(item.id))}
              title={item.merchant}
              detail={[
                // State is written out, so it is not carried by the glyph or color alone.
                selection ? (chosen ? "Selected" : "Not selected") : null,
                formatLocalDate(item.date),
                transactionCategoryLabel(item),
                item.pending ? "Pending" : null,
                item.hasOpenReview === undefined
                  ? item.needsReview
                    ? "Needs a look"
                    : null
                  : reviewStatus(item),
              ]
                .filter(Boolean)
                .join(" · ")}
              value={transactionAmount(item)}
              income={income}
              leading={
                chosen ? (
                  <IconTile icon="check" tone={moneyTone.green} />
                ) : (
                  <IconTile icon={icon} tone={iconTone(icon)} />
                )
              }
              onPress={
                selection
                  ? busy
                    ? undefined
                    : () => onToggle(item.id)
                  : () => router.push({ pathname: "/finance-transaction", params: { id: item.id } })
              }
            />
          );
        }),
        ...(more
          ? [
              <SheetRow
                key="more"
                title={more.loading ? "Loading…" : "Show more"}
                leading={<IconTile icon="views" tone={moneyTone.gray} />}
                onPress={more.loading ? undefined : more.load}
              />,
            ]
          : []),
      ]}
    </SheetRows>
  );
}
const noTransactions = "No transactions here.";

export function Transactions({
  budgetId,
  accountId,
  reference,
  from,
  through,
  onAdd,
  onMenu,
}: {
  /** On iPhone the page's "…" takes these commands, and the list shows only its rows. */
  onMenu?: (actions: readonly RowAction[]) => void;
  /** Shown as Add beside Select and Filters, so no floating control sits over row amounts. */
  onAdd?: () => void;
  budgetId?: string;
  from?: string;
  through?: string;
  accountId?: string;
  reference?: FinanceSpendingReferenceFilter;
}) {
  const categoryIcon = useCategoryIcon();
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const t = useTheme();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"All" | "Posted" | "Pending">("All");
  const [term, setTerm] = useState("");
  // A search can look past the page's dates; clearing it returns to them.
  const [everyDate, setEveryDate] = useState(false);
  const [view, setView] = useState(defaultTransactionView);
  const [filtering, setFiltering] = useState(false);
  const [searching, setSearching] = useState(false);
  // `null` is browsing; an array is selection mode, holding the chosen record identities.
  const [selection, setSelection] = useState<string[] | null>(null);
  const [categorizing, setCategorizing] = useState(false);
  // After a categorization the displayed revisions are suspect until a reload succeeds.
  const [reload, setReload] = useState<"current" | "reloading" | "failed">("current");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (!term) setEveryDate(false);
  }, [term]);
  const dated = !!(from || through);
  const allDates = everyDate && !!term;
  const filters = {
    budgetId,
    from: allDates ? undefined : from,
    to: allDates ? undefined : through,
    search: term || undefined,
    pending: status === "All" ? undefined : status === "Pending",
    ...transactionViewQuery(view, !budgetId),
  };
  const filterKey = JSON.stringify([accountId, filters]);
  // A selection describes the records on screen; a different list starts a new one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key is the trigger.
  useEffect(() => {
    setSelection(null);
    setCategorizing(false);
  }, [filterKey]);
  type TransactionPage =
    | Awaited<ReturnType<typeof api.listFinanceTransactions>>
    | Awaited<ReturnType<typeof api.listFinanceSpendingTransactions>>;
  const query = useInfiniteQuery<
    TransactionPage,
    Error,
    InfiniteData<TransactionPage>,
    readonly unknown[],
    string | undefined
  >({
    meta: { scopedReadFeedback: true },
    queryKey: ["finances", owner, "transactions", accountId, reference, filters],
    enabled: !!owner,
    staleTime: 30_000,
    placeholderData: (previous, previousQuery) =>
      previousQuery &&
      previousQuery.queryKey[1] === owner &&
      previousQuery.queryKey[3] === accountId &&
      previousQuery.queryKey[4] === reference &&
      (previousQuery.queryKey[5] as typeof filters).budgetId === budgetId
        ? keepPreviousData(previous)
        : undefined,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      reference
        ? api.listFinanceSpendingTransactions(reference, pageParam)
        : api.listFinanceTransactions({ ...filters, accountId, cursor: pageParam, limit: 50 }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const categories = useFinanceRead(
    ["categories"],
    (api) => api.getFinanceCategories(),
    // A budget-scoped list has no category filter, so it reads categories only to categorize.
    !reference && (categorizing || (!budgetId && (filtering || view.categoryIds.length > 0))),
  );
  const accounts = useFinanceRead(
    ["accounts", "filter-names"],
    async (api) => (await api.listFinanceAccounts()).accounts,
    !reference && !accountId && (filtering || view.accountIds.length > 0),
  );
  // The spending behind this list changed since it was opened.
  const refused =
    reference && query.error instanceof ApiClientError && query.error.status === 409
      ? query.error
      : null;
  const readingAgain = useSpendingAgain(refused, reference?.referenceRevision);
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const firstPage = query.data?.pages[0];
  const contribution = firstPage && "netCents" in firstPage ? (firstPage.netCents as number) : null;
  const selected = selection ? rows.filter((item) => selection.includes(item.id)) : [];
  // Records are selectable only as an authoritative, current read of this exact list.
  const selectable =
    !reference &&
    reload === "current" &&
    rows.length > 0 &&
    !query.isPending &&
    !query.isError &&
    !query.isPlaceholderData;

  async function reloadTransactions(announce: boolean) {
    setReload("reloading");
    const id = announce ? actionToast("Reloading transactions…").loading() : undefined;
    // Everything derived from these records is stale; this list's own reload is the one awaited.
    void client.invalidateQueries({ queryKey: ["finances", owner], refetchType: "none" });
    void client.refetchQueries({
      queryKey: ["finances", owner],
      type: "active",
      predicate: (entry) => entry.queryKey[2] !== "transactions",
    });
    const result = await query.refetch();
    setReload(result.isError ? "failed" : "current");
    // The automatic reload is silent when it works and raises one error when it does not.
    if (result.isError)
      actionToast("Transactions could not reload. Reload again before selecting.").error(
        id === undefined ? undefined : { id },
      );
    else if (id !== undefined) actionToast("Transactions reloaded").success({ id });
  }
  const bulk = useBulkCategorize(() => {
    setSelection(null);
    void reloadTransactions(false);
  });
  const toggle = (id: string) =>
    setSelection((current) => {
      if (!current) return current;
      if (current.includes(id)) return current.filter((value) => value !== id);
      if (current.length >= selectionLimit) {
        actionToast(`Select up to ${selectionLimit} transactions at a time.`).info();
        return current;
      }
      return [...current, id];
    });
  const startWith = selectable && !bulk.pending ? (id: string) => setSelection([id]) : undefined;
  const chips = activeFilters(
    view,
    {
      account: (id) => accounts.data?.find((item) => item.id === id)?.name ?? "Account",
      category: (id) => {
        const category = categories.data?.find((item) => item.id === id);
        return category ? categoryLabel(category.name) : "Category";
      },
    },
    !budgetId,
  );
  const activeCount = chips.length;
  const sorted = view.sortBy !== "date" || view.sortDirection !== "desc";
  const accent = workspaceColor(t, "finances");
  const noMatch = `Nothing matches “${term}”${dated && !allDates ? " in these dates" : ""}.`;
  const emptySearch = !!term && !reference && (
    <SettingsAccentProvider workspace="finances">
      <Actions inset={false}>
        {dated && !allDates && !budgetId && (
          <Action label="Search all dates" onPress={() => setEveryDate(true)} />
        )}
        <Action
          label="Clear search"
          onPress={() => {
            setSearch("");
            setTerm("");
          }}
        />
      </Actions>
    </SettingsAccentProvider>
  );
  const page = (cursor: string | undefined) =>
    api.listFinanceTransactions({ ...filters, accountId, cursor, limit: 100 });
  const exporting = useTransactionExport({ view: filterKey, page });
  const menu: RowAction[] = [
    {
      id: "search",
      label: searching ? "Close search" : "Search transactions",
      icon: searching ? "cancel" : "search",
      onPress: () => {
        // Closing it must not leave a search nobody can see.
        setSearch("");
        setTerm("");
        setStatus("All");
        setSearching(!searching);
      },
    },
    {
      id: "filter",
      label: "Filter and sort",
      icon: "views",
      onPress: () => setFiltering(true),
    },
    {
      id: "select",
      label: "Select transactions",
      icon: "check",
      disabled: bulk.pending || !selectable || selection !== null,
      onPress: () => setSelection([]),
    },
    ...(exporting
      ? [
          {
            id: "export",
            label: "Export transactions",
            icon: "archive" as const,
            disabled: bulk.pending || query.isPending || exporting.pending,
            onPress: () => void exporting.run(),
          },
        ]
      : []),
  ];
  const latestMenu = useRef({ menu, onMenu });
  latestMenu.current = { menu, onMenu };
  const menuShape = JSON.stringify(menu);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page is told when a row changes.
  useEffect(() => {
    latestMenu.current.onMenu?.(
      latestMenu.current.menu.map((action) => ({
        ...action,
        onPress: () => latestMenu.current.menu.find(({ id }) => id === action.id)?.onPress(),
      })),
    );
  }, [menuShape]);
  useEffect(() => () => latestMenu.current.onMenu?.([]), []);
  const quiet = !!onMenu;
  return (
    <>
      {!reference && (
        <SettingsAccentProvider workspace="finances">
          {(!quiet || searching) && (
            <View style={{ justifyContent: "center" }}>
              <TextInput
                accessibilityLabel="Search transactions"
                placeholder={hasPictures ? "Search transactions" : "Groceries, coffee, rent"}
                value={search}
                onChangeText={setSearch}
                placeholderTextColor={t.secondary}
                style={{
                  color: t.ink,
                  backgroundColor: t.surface,
                  borderRadius: radius.menu,
                  padding: spacing.lg,
                  ...(hasPictures ? { paddingLeft: 48, fontSize: 16 } : {}),
                  minHeight: 44,
                }}
              />
              {hasPictures && (
                <View pointerEvents="none" style={{ position: "absolute", left: spacing.lg }}>
                  <Icon name="search" size={20} color={t.secondary} />
                </View>
              )}
            </View>
          )}
          {!budgetId && (!quiet || searching) && (
            <Segments value={status} options={["All", "Posted", "Pending"]} onChange={setStatus} />
          )}
          {(activeCount > 0 || sorted || allDates) && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
              {chips.map((chip) => (
                <FilterChip
                  key={chip.key}
                  selected
                  color={accent}
                  label={chip.label}
                  onPress={() => setView({ ...view, ...chip.clear })}
                />
              ))}
              {allDates && (
                <FilterChip
                  selected
                  color={accent}
                  label="All dates"
                  onPress={() => setEveryDate(false)}
                />
              )}
              {sorted && (
                <FilterChip
                  selected
                  color={accent}
                  label={`Sorted by ${sortSummary(view).toLowerCase()}`}
                  onPress={() => setView({ ...view, sortBy: "date", sortDirection: "desc" })}
                />
              )}
            </View>
          )}
          {(!quiet || selection) && (
            <Actions inset={false}>
              {selection ? (
                <>
                  <Action
                    label="Cancel"
                    accessibilityLabel="Cancel selection"
                    disabled={bulk.pending}
                    onPress={() => setSelection(null)}
                  />
                  <Action
                    label={`Categorize ${selected.length}`}
                    accessibilityLabel={`Categorize ${selected.length} selected ${selected.length === 1 ? "transaction" : "transactions"}`}
                    disabled={bulk.pending || !selectable || selected.length === 0}
                    onPress={() => setCategorizing(true)}
                  />
                </>
              ) : (
                <>
                  {onAdd && <AddControl label="Add transaction" onPress={onAdd} />}
                  <Action
                    label="Select"
                    accessibilityLabel="Select transactions"
                    disabled={bulk.pending || !selectable}
                    onPress={() => setSelection([])}
                  />
                  {exporting && (
                    <Action
                      label="Export"
                      accessibilityLabel="Export transactions as CSV"
                      disabled={bulk.pending || query.isPending || exporting.pending}
                      onPress={() => void exporting.run()}
                    />
                  )}
                  <Action
                    label="Filters"
                    accessibilityLabel={`Filters and sort, ${activeCount} ${activeCount === 1 ? "filter" : "filters"} active, sorted by ${sortSummary(view).toLowerCase()}`}
                    onPress={() => setFiltering(true)}
                  />
                </>
              )}
            </Actions>
          )}
          {reload === "failed" && (
            <FinanceRow
              title="Reload transactions"
              subtitle="These records may be out of date. Reload before selecting again."
              icon="refresh"
              onPress={() => void reloadTransactions(true)}
            />
          )}
          {filtering && (
            <TransactionFilters
              view={view}
              categories={categories}
              accounts={accounts}
              withCategory={!budgetId}
              withAccounts={!accountId}
              onChange={setView}
              onClose={() => setFiltering(false)}
            />
          )}
          {categorizing && selected.length > 0 && (
            <ReadState query={categories}>
              <EntityPicker
                title="Categories"
                icon="grid"
                value={null}
                options={(categories.data ?? []).map((item) => ({
                  label: categoryLabel(item.name),
                  icon: categoryIcon(item.name),
                  value: item.id,
                }))}
                onChange={(value) => {
                  const category = categories.data?.find((item) => item.id === value);
                  if (!category) return;
                  const records = [...selected];
                  Alert.alert(
                    `Categorize ${records.length} ${records.length === 1 ? "transaction" : "transactions"} as ${categoryLabel(category.name)}?`,
                    "Their current categories are replaced. Merchant rules stay unchanged.",
                    [
                      { text: "Cancel", style: "cancel" },
                      { text: "Categorize", onPress: () => void bulk.apply(category, records) },
                    ],
                  );
                }}
                onClose={() => setCategorizing(false)}
              />
            </ReadState>
          )}
        </SettingsAccentProvider>
      )}
      <ReadState
        notifyErrors={!refused}
        query={{
          ...query,
          isPending: query.isPending || (readingAgain && !query.data),
          feedbackKey: JSON.stringify([
            "finances",
            owner,
            "transactions",
            accountId,
            reference,
            filters,
          ]),
        }}
      >
        {quiet && !rows.length && term && !query.isPlaceholderData ? (
          <>
            <SheetNote>{noMatch}</SheetNote>
            {emptySearch}
          </>
        ) : quiet ? (
          <TransactionRows
            rows={rows}
            selection={selection}
            busy={bulk.pending || query.isPlaceholderData}
            onToggle={toggle}
            onSelect={startWith}
            more={
              query.hasNextPage && !query.isPlaceholderData
                ? {
                    loading: query.isFetchingNextPage,
                    load: () => void query.fetchNextPage(),
                  }
                : null
            }
          />
        ) : (
          <Card rows={rows.length > 0 && !reference}>
            {query.isPlaceholderData && (
              <ActivityIndicator accessibilityLabel="Updating transactions" color={t.secondary} />
            )}
            {reference && (
              <>
                <Copy>
                  Spending contribution:{" "}
                  {formatMoney(contribution == null ? null : contribution / 100, "USD")}
                </Copy>
                <Copy secondary>Transaction amounts below show the full records.</Copy>
              </>
            )}
            {rows.length === 0
              ? // Rows kept from the last search say nothing about this one.
                !query.isPlaceholderData && (
                  <>
                    <Copy secondary>{term ? noMatch : "No transactions in this view."}</Copy>
                    {emptySearch}
                  </>
                )
              : rows.map((item) => {
                  const chosen = !!selection && selection.includes(item.id);
                  return (
                    <HeldFinanceRow
                      key={item.id}
                      item={item}
                      held={!selection}
                      onSelect={startWith && (() => startWith(item.id))}
                      title={item.merchant}
                      icon={chosen ? "check" : categoryIcon(transactionCategoryLabel(item))}
                      subtitle={[
                        // State is written out, so it is not carried by the glyph or colour alone.
                        selection ? (chosen ? "Selected" : "Not selected") : null,
                        formatLocalDate(item.date),
                        transactionCategoryLabel(item),
                        item.matchingCategoryAmount === undefined
                          ? null
                          : "Category share " +
                            recordAmount(item.matchingCategoryAmount, item.currencyCode),
                        item.pending ? "Pending" : null,
                        reviewStatus(item),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      value={transactionAmount(item)}
                      onPress={
                        selection
                          ? bulk.pending
                            ? undefined
                            : () => toggle(item.id)
                          : () =>
                              router.push({
                                pathname: "/finance-transaction",
                                params: { id: item.id },
                              })
                      }
                    />
                  );
                })}
            {query.hasNextPage && !query.isPlaceholderData && (
              <FinanceRow
                title={query.isFetchingNextPage ? "Loading…" : "Load more transactions"}
                onPress={query.isFetchingNextPage ? undefined : () => void query.fetchNextPage()}
              />
            )}
          </Card>
        )}
      </ReadState>
    </>
  );
}
const periodLabels = {
  today: "Today",
  week: "This week",
  month: "This month",
  custom: "Custom dates",
} as const satisfies Record<SpendingPeriod, string>;
const periods = Object.keys(periodLabels) as SpendingPeriod[];
const viewLabels = { list: "List", trends: "Trends", rhythm: "Rhythm" } as const;
const views = Object.values(viewLabels);
type SpendingView = (typeof views)[number];
/** Statements is a page of its own on iPhone; the browser keeps it under the summary. */
type SpendingMode = "Summary" | "Transactions" | "Statements";
const isMode = (value: unknown): value is SpendingMode =>
  value === "Summary" || value === "Transactions" || (hasPictures && value === "Statements");
const isPeriod = (value: unknown): value is SpendingPeriod =>
  periods.includes(value as SpendingPeriod);

export function FinanceSpendingScreen() {
  const { origin, mode } = useLocalSearchParams<{ origin?: string; mode?: string }>();
  if (hasPictures && mode === "Tidy")
    return <TidyUp onBack={() => router.setParams({ mode: "Summary" })} />;
  return <SpendingVisit key={origin ?? "saved"} origin={readSpendingOrigin(origin)} />;
}
function SpendingVisit({ origin }: { origin: FinanceSpendingQuery | null }) {
  // The ordinary page's frame does this for itself.
  useFinancePageRefresh(hasPictures ? "Spending" : "");
  const { timezone: ownerTimezone } = useFinance();
  const timezone = origin?.scope.timezone ?? ownerTimezone;
  const [mode, setMode] = useState<SpendingMode>("Summary");
  const [choosingPeriod, setChoosingPeriod] = useState(false);
  const [listMenu, setListMenu] = useState<readonly RowAction[]>([]);
  // An open bucket on iPhone lists its shops; every charge is one step further.
  const [everyCharge, setEveryCharge] = useState(false);
  // Null follows the saved default view and period; a choice here lasts for this visit only.
  const [chosenView, setView] = useState<SpendingView | null>(null);
  const [chosen, setChosen] = useState<SpendingPeriod | null>(null);
  const [custom, setCustom] = useState<{ from: string; through: string } | null>(null);
  // The last custom range that could be read, kept while the fields hold one that cannot.
  const [usable, setUsable] = useState<{ from: string; through: string } | null>(null);
  const [openedEvidence, setEvidence] = useState<{
    title: string;
    reference: FinanceSpendingReferenceFilter;
  } | null>(null);
  const {
    period: routePeriod,
    mode: routeMode,
    from: routeFrom,
    through: routeThrough,
  } = useLocalSearchParams<{
    period?: string;
    mode?: string;
    from?: string;
    through?: string;
  }>();
  // Custom dates stay in the address, so a refresh or a shared link opens the same days.
  useEffect(() => {
    if (routePeriod !== "custom" || !routeFrom || !routeThrough) return;
    if (customRangeProblem(routeFrom, routeThrough)) return;
    const range = { from: routeFrom, through: routeThrough };
    setCustom(range);
    setUsable(range);
  }, [routePeriod, routeFrom, routeThrough]);
  useEffect(() => {
    if (isPeriod(routePeriod)) {
      setChosen(routePeriod);
      setEvidence(null);
    }
    if (isMode(routeMode)) setMode(routeMode);
  }, [routePeriod, routeMode]);
  const preferences = useSpendingPreferences();
  const saved =
    preferences.data && origin
      ? {
          ...preferences.data,
          ...origin.scope,
          includeUncategorized: origin.includeUncategorized,
          grouping: origin.grouping,
          period: "month" as const,
          view: "list" as const,
        }
      : preferences.data;
  // The iPhone page is about the month. "This week" is the setting nobody chose, so Settings
  // doesn't offer it there; the menu still opens this week.
  const period =
    chosen ?? (hasPictures && saved?.period === "week" ? "month" : (saved?.period ?? "week"));
  const view = chosenView ?? (saved ? viewLabels[saved.view] : "List");
  const today = timezone ? dateIn(timezone) : null;
  const dates = custom ?? (today ? { from: today, through: today } : null);
  const problem =
    period === "custom" && dates ? customRangeProblem(dates.from, dates.through) : null;
  const range =
    today && saved && !problem
      ? origin && period === "month"
        ? { from: origin.scope.from, through: origin.scope.through }
        : spendingRange(period, today, saved.weekStartsOn, dates ?? undefined)
      : null;
  // Transactions keeps its list on the last usable range; only the fields show the correction.
  // Without the saved preferences nothing is listed, so their loading or retry stays in view.
  const listed =
    range ?? (problem && today && saved ? (usable ?? { from: today, through: today }) : null);
  const scope: FinanceSpendingScope | null =
    range && saved && timezone
      ? {
          ...range,
          timezone,
          accountIds: saved.accountIds,
          categoryIds: origin?.scope.categoryIds ?? null,
          basis: saved.basis,
          includePending: saved.includePending,
          subtractRefunds: saved.subtractRefunds,
        }
      : null;
  // Trends measures the period so far against the equal span before it.
  const trends = mode === "Summary" && view === "Trends";
  // The drawing compares too, whichever view is below it.
  const comparison =
    scope && today && (trends || hasPictures)
      ? spendingComparisonScopes(scope, period, today)
      : null;
  const request: FinanceSpendingQuery | null =
    scope && saved
      ? {
          scope: trends && comparison ? comparison.current : scope,
          grouping: saved.grouping,
          includeUncategorized: saved.includeUncategorized,
        }
      : null;
  const query = useFinanceRead(
    ["spending", request],
    (api) => {
      if (!request) throw new Error("Spending needs a period.");
      return api.getFinanceSpending(request);
    },
    !!request,
  );
  // Trends stops at today; the drawing keeps the whole period, which is List's own read.
  const wholeRequest = request && scope ? { ...request, scope } : null;
  const whole = useFinanceRead(
    ["spending", wholeRequest],
    (api) => {
      if (!wholeRequest) throw new Error("Spending needs a period.");
      return api.getFinanceSpending(wholeRequest);
    },
    hasPictures && !!wholeRequest,
  );
  const previousRequest = request && comparison ? { ...request, scope: comparison.previous } : null;
  const previous = useFinanceRead(
    ["spending", previousRequest],
    (api) => {
      if (!previousRequest) throw new Error("Spending needs a comparison period.");
      return api.getFinanceSpending(previousRequest);
    },
    !!previousRequest,
  );
  const earlierScopes =
    hasPictures && period === "month" && !origin && scope && today
      ? earlierMonthScopes(scope, today)
      : [];
  const earlier = useFinanceRead(
    ["spending", "earlier", request, earlierScopes],
    (api) =>
      Promise.all(
        earlierScopes.map((scope) =>
          api.getFinanceSpending({ ...(request as FinanceSpendingQuery), scope }),
        ),
      ),
    !!request && earlierScopes.length > 0,
  );
  const allGroups = query.data?.effectiveGrouping === "buckets" ? "All buckets" : "All categories";
  const revision = query.data?.referenceRevision;
  const open: OpenSpendingEvidence | undefined =
    request && revision
      ? (title, from, through, groupId) =>
          setEvidence({
            title,
            reference: {
              query: request,
              referenceRevision: revision,
              groupId: groupId ?? null,
              from,
              through,
            },
          })
      : undefined;
  // Changing a charge changes the revision, and the server answers only for the current one. An
  // open list therefore follows its total instead of keeping the revision it was opened with.
  const evidence =
    openedEvidence && request && revision
      ? {
          ...openedEvidence,
          reference: { ...openedEvidence.reference, query: request, referenceRevision: revision },
        }
      : openedEvidence;
  const closeEvidence = () => {
    setEvidence(null);
    setEveryCharge(false);
  };
  // A bucket leaves the total with its last charge, and a new day can move the dates on.
  if (
    evidence &&
    request &&
    query.data &&
    (evidence.reference.from < request.scope.from ||
      evidence.reference.through > request.scope.through ||
      (evidence.reference.groupId !== null && !findGroup(query.data, evidence.reference.groupId)))
  )
    closeEvidence();
  const { canAddTransaction } = useManualCreation();
  const add = canAddTransaction ? () => router.push("/finance-transaction-edit") : undefined;
  // Adding needs nothing from the spending read, so it stays reachable while that loads or fails.
  const addAction = add && <AddControl label="Add transaction" onPress={add} />;
  // Preferences come first: without them there is no honest period or basis to read.
  const waiting = !timezone
    ? { ...preferences, configurationMissing: true }
    : !saved
      ? preferences
      : null;
  const choosePeriod = (next: string) => {
    const value = isPeriod(next) ? next : "week";
    setChosen(value);
    router.setParams({
      period: value,
      ...(value !== "custom" && { from: undefined, through: undefined }),
    });
    setEvidence(null);
  };
  const chooseView = (next: SpendingView) => {
    setView(next);
    setEvidence(null);
  };
  const periodOptions = periods.map((item) => ({
    value: item,
    label:
      // A month opened from Months or a bill is that month, whatever today is.
      item === "month" && origin && !today?.startsWith(origin.scope.from.slice(0, 7))
        ? monthName(origin.scope.from)
        : periodLabels[item],
  }));
  const openList = mode === "Transactions" && listed;
  const usesSaved = origin && (
    <FinanceRow
      title="Back to current spending"
      onPress={() => router.setParams({ origin: undefined, period: undefined })}
    />
  );
  const modes = !hasPictures && (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Segments
          value={mode === "Transactions" ? mode : "Summary"}
          options={["Summary", "Transactions"]}
          onChange={(next) => {
            setMode(next);
            router.setParams({ mode: next });
          }}
        />
      </View>
      {!openList && addAction}
    </View>
  );
  const customDates = period === "custom" && dates && (
    <CustomRange
      from={dates.from}
      through={dates.through}
      problem={problem}
      shown={mode === "Transactions" && problem ? listed : null}
      onChange={(from, through) => {
        setCustom({ from, through });
        if (!customRangeProblem(from, through)) {
          setUsable({ from, through });
          router.setParams({ from, through });
        }
        setEvidence(null);
      }}
    />
  );
  const opened = evidence && (
    <>
      <BackRow
        title={view === "List" ? allGroups : `Back to ${view.toLowerCase()}`}
        onPress={() => setEvidence(null)}
      />
      <Copy>{evidence.title}</Copy>
      <Transactions reference={evidence.reference} />
    </>
  );
  const chart =
    query.data &&
    saved &&
    (view === "Trends" ? (
      <SpendingTrends
        dashboard={query.data}
        previous={previous}
        comparisonLabel={comparison?.label ?? "Previous period"}
        onOpen={open}
      />
    ) : (
      <SpendingRhythm dashboard={query.data} weekStartsOn={saved.weekStartsOn} onOpen={open} />
    ));
  const coverage = query.data && spendingCoverage(query.data);
  const statementGap = query.data?.source.historyGaps?.find((gap) => gap.statementSupported);
  const notes = query.data
    ? [
        ["stale", "unavailable"].includes(query.data.source.freshness)
          ? "Some accounts need an update."
          : "",
        query.data.currency.unsupported.length ? "Other currencies are left out." : "",
      ].filter(Boolean)
    : [];
  const basis = notes.length > 0 && <Copy secondary>{notes.join(" ")}</Copy>;
  const showMode = (next: SpendingMode) => {
    setMode(next);
    router.setParams({ mode: next });
  };
  const editBuckets = {
    id: "buckets",
    label: "Edit buckets",
    icon: "edit",
    onPress: () => router.push({ pathname: "/finance-budget-plan", params: { view: "buckets" } }),
  } as const;
  const changeDates = {
    id: "dates",
    label: "Change dates",
    icon: "calendar",
    onPress: () => setChoosingPeriod(true),
  } as const;
  const addToMenu = add
    ? [{ id: "add", label: "Add transaction", icon: "add" as const, onPress: add }]
    : [];
  useWorkspaceHeader(
    mode === "Summary" && evidence
      ? {
          menu: [
            everyCharge
              ? {
                  id: "shops",
                  label: "Show shops",
                  icon: "views",
                  onPress: () => setEveryCharge(false),
                }
              : {
                  id: "charges",
                  label: "Show every charge",
                  icon: "receipt",
                  onPress: () => setEveryCharge(true),
                },
            editBuckets,
          ],
          detail: { title: evidence.title, onBack: closeEvidence },
        }
      : mode === "Summary" && view === "List"
        ? {
            menu: [
              {
                id: "transactions",
                label: "All transactions",
                icon: "receipt",
                onPress: () => showMode("Transactions"),
              },
              {
                id: "tidy",
                label: "Tidy up",
                icon: "categorySparkles",
                onPress: () => router.setParams({ mode: "Tidy" }),
              },
              ...addToMenu,
              changeDates,
              {
                id: "months",
                label: "By month",
                icon: "calendar",
                onPress: () => openMonths({ view: "out" }),
              },
              {
                id: "trends",
                label: "Trends",
                icon: "history",
                onPress: () => chooseView("Trends"),
              },
              {
                id: "rhythm",
                label: "Rhythm",
                icon: "views",
                onPress: () => chooseView("Rhythm"),
              },
              {
                id: "statements",
                label: "Check a statement",
                icon: "check",
                onPress: () => showMode("Statements"),
              },
            ],
          }
        : {
            menu:
              mode === "Statements"
                ? []
                : mode === "Transactions"
                  ? [...listMenu, changeDates, ...addToMenu]
                  : [changeDates],
            detail: {
              title: mode === "Summary" ? view : mode,
              onBack: () => (mode === "Summary" ? chooseView("List") : showMode("Summary")),
            },
          },
  );
  if (hasPictures) {
    const periodPicker = choosingPeriod && (
      <EntityPicker
        title="Dates"
        icon="calendar"
        value={period}
        options={periodOptions}
        onChange={(next) => {
          if (next) choosePeriod(next);
          setChoosingPeriod(false);
        }}
        onClose={() => setChoosingPeriod(false)}
      />
    );
    if (mode === "Statements")
      return (
        <SheetPage>
          <StatementCoverage gap={statementGap} />
        </SheetPage>
      );
    if (mode === "Transactions")
      return (
        <SheetPage>
          {customDates}
          {listed ? (
            <Transactions from={listed.from} through={listed.through} onMenu={setListMenu} />
          ) : (
            waiting && <ReadState query={waiting}>{null}</ReadState>
          )}
          {periodPicker}
        </SheetPage>
      );
    const picture = spendingPicture({
      dashboard: wholeRequest ? whole.data : undefined,
      previous: previousRequest ? previous.data : undefined,
      earlier: earlier.data,
      compared: previousRequest ? comparison?.previous : undefined,
      period,
      groupId: evidence?.reference.groupId ?? null,
      today,
      state: problem
        ? "dates"
        : !timezone
          ? "timezone"
          : (waiting ?? whole).isError
            ? "failed"
            : "loading",
    });
    return (
      <PictureScreen
        refreshScope={financeReads}
        picture={{ ...picture, detail: <Words>{picture.detail}</Words> }}
      >
        {usesSaved}
        {customDates}
        {coverage?.messages.map((message) => (
          <SheetNote key={message}>{message}</SheetNote>
        ))}
        {statementGap && <StatementCoverage gap={statementGap} />}
        {waiting ? (
          <ReadState query={waiting}>{null}</ReadState>
        ) : problem ? null : (
          <ReadState query={query}>
            {query.data &&
              saved &&
              request &&
              (evidence ? (
                everyCharge ? (
                  <Transactions reference={evidence.reference} />
                ) : (
                  <SpendingShops
                    title={evidence.title}
                    dashboard={query.data}
                    reference={evidence.reference}
                  />
                )
              ) : view === "List" ? (
                <SpendingBuckets
                  key={JSON.stringify(request)}
                  dashboard={query.data}
                  from={request.scope.from}
                  through={request.scope.through}
                  onOpen={open}
                />
              ) : (
                <>
                  {chart}
                  <SheetNote>{spendingBasisLine(saved)}</SheetNote>
                  {basis}
                </>
              ))}
          </ReadState>
        )}
        {periodPicker}
      </PictureScreen>
    );
  }
  return (
    <FinanceScreen title="Spending" tabBar>
      {usesSaved}
      {modes}
      {/* The period is a menu: one choice that frames everything below it. */}
      <SettingsAccentProvider workspace="finances">
        <Group>
          <EnumChoice
            label="Period"
            icon="calendar"
            value={period}
            options={periodOptions}
            onChange={choosePeriod}
          />
        </Group>
      </SettingsAccentProvider>
      {customDates}
      {mode === "Summary" && <Segments value={view} options={views} onChange={chooseView} />}
      {openList ? (
        <Transactions from={openList.from} through={openList.through} onAdd={add} />
      ) : waiting ? (
        <ReadState query={waiting}>{null}</ReadState>
      ) : mode === "Summary" && !problem ? (
        <ReadState query={query}>
          {query.data && saved && request && (
            <>
              <Metric
                label={dateRangeLabel(
                  request.scope.from,
                  request.scope.through,
                  today?.slice(0, 4),
                  " – ",
                )}
                value={
                  coverage?.amountCents == null
                    ? "Unavailable"
                    : formatMoney(coverage.amountCents / 100, "USD")
                }
                hint={
                  coverage?.amountCents != null && coverage.missing
                    ? `Partial total · ${spendingBasisLine(saved)}`
                    : spendingBasisLine(saved)
                }
              >
                {view === "List" && <SpendingChart dashboard={query.data} />}
              </Metric>
              {basis}
              {coverage?.messages.map((message) => (
                <Copy key={message}>{message}</Copy>
              ))}
              {opened ||
                (view === "List" ? (
                  <SpendingList
                    key={JSON.stringify(request)}
                    dashboard={query.data}
                    from={request.scope.from}
                    through={request.scope.through}
                    onOpen={open}
                  />
                ) : (
                  chart
                ))}
            </>
          )}
        </ReadState>
      ) : null}
      {(mode === "Transactions" || statementGap) && <StatementCoverage gap={statementGap} />}
    </FinanceScreen>
  );
}
