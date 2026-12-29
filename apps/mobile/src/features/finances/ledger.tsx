import type { FinanceAccount, FinanceTransaction } from "@personal-os/domain";
import { type InfiniteData, keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { FilterChip } from "../../components/filter-chip";
import { Action, Actions } from "../../components/forms/form-rows";
import { RowPressable } from "../../components/row-pressable";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { radius, spacing, tabular, useTheme, workspaceColor } from "../../theme";
import { useCategoryIcon } from "./category-look";
import { categoryLabel, transactionCategoryLabel } from "./category-presentation";
import { useFinance, useFinanceRead } from "./data";
import { type LedgerState, ledgerHref, ledgerParams } from "./ledger-url";
import { useManualCreation } from "./manual-creation";
import { dateRangeLabel, formatLocalDate, reviewStatus, transactionAmount } from "./presentation";
import { ExportTransactions } from "./transaction-export";
import {
  activeFilters,
  sortSummary,
  TransactionFilters,
  type TransactionView,
  transactionViewQuery,
} from "./transaction-filters";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Segments } from "./ui";

/** The web shell's "Add transaction" address (`workspace-header.tsx`, workspace search). */
export const addTransactionHash = "#finance-add-transaction";

const statusLabels = { all: "All", posted: "Posted", pending: "Pending" } as const;
const statuses = Object.values(statusLabels);

/** The API request for a ledger page, without its cursor. */
export function ledgerQuery(ledger: LedgerState) {
  return {
    search: ledger.search.trim() || undefined,
    pending: ledger.pending === "all" ? undefined : ledger.pending === "pending",
    from: ledger.from,
    to: ledger.to,
    ...transactionViewQuery(ledger.view, true),
  };
}

/**
 * The browser's transaction ledger (`/finances/transactions`, inventory A-F8, NOH-155). The
 * address is the state: search, posting state, every filter, the date range and the sort are
 * read from `ledger` and each change updates the address through Expo Router, so reload, back
 * and links reopen the same view. A row opens its transaction by adding `transactionId`, which
 * the route draws over this ledger; closing it returns here with the filters kept.
 */
export function FinanceLedger({
  ledger,
  navigate,
}: {
  ledger: LedgerState;
  navigate: (href: string, options?: { replace?: boolean }) => void;
}) {
  const categoryIcon = useCategoryIcon();
  const { api, owner } = useFinance();
  const t = useTheme();
  const accent = workspaceColor(t, "finances");
  const { width } = useWindowDimensions();
  const [available, setAvailable] = useState(width);
  const { canAddTransaction } = useManualCreation();
  const [filtering, setFiltering] = useState(false);
  const [searching, setSearching] = useState(false);
  const go = (next: Partial<LedgerState>, replace = false) => {
    const destination = { ...ledger, ...next, transactionId: undefined };
    // Replacing the whole route unmounts the focused input and closes its sheet.
    if (replace) router.setParams(ledgerParams(destination));
    else navigate(ledgerHref(destination), { replace: false });
  };
  const changeView = (view: TransactionView, replace = false) => go({ view }, replace);

  // The field keeps what is typed; the address takes it after a pause, replacing the entry like
  // the web ledger. An address change that did not come from the field (back, a link) wins.
  const [draft, setDraft] = useState(ledger.search);
  const written = useRef(ledger.search);
  useEffect(() => {
    if (ledger.search === written.current) return;
    written.current = ledger.search;
    setDraft(ledger.search);
  }, [ledger.search]);
  const latest = useRef(go);
  latest.current = go;
  useEffect(() => {
    const text = draft.trim();
    if (text === written.current.trim()) return;
    const timer = setTimeout(() => {
      written.current = text;
      latest.current({ search: text }, true);
    }, 250);
    return () => clearTimeout(timer);
  }, [draft]);

  // The shell's "Add transaction" lands here with a fragment; open the Expo editor once.
  useEffect(() => {
    if (!canAddTransaction || typeof window === "undefined") return;
    if (window.location.hash !== addTransactionHash) return;
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, "", `${pathname}${search}`);
    router.push("/finance-transaction-edit");
  }, [canAddTransaction]);

  const filters = ledgerQuery(ledger);
  const filterKey = JSON.stringify([undefined, filters]);
  type Page = Awaited<ReturnType<typeof api.listFinanceTransactions>>;
  // The same cache key as the iPhone list, so edits and categorizations invalidate both.
  const query = useInfiniteQuery<
    Page,
    Error,
    InfiniteData<Page>,
    readonly unknown[],
    string | undefined
  >({
    meta: { scopedReadFeedback: true },
    queryKey: ["finances", owner, "transactions", undefined, undefined, filters],
    enabled: !!owner,
    staleTime: 30_000,
    placeholderData: (previous, previousQuery) =>
      previousQuery && previousQuery.queryKey[1] === owner ? keepPreviousData(previous) : undefined,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.listFinanceTransactions({ ...filters, cursor: pageParam, limit: 50 }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const categories = useFinanceRead(
    ["categories"],
    (api) => api.getFinanceCategories(),
    filtering || ledger.view.categoryIds.length > 0,
  );
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const columns = ledgerColumns(available, rows);
  // Wide windows name each row's account, so they read the accounts list up front.
  const accounts = useFinanceRead(
    ["accounts", "filter-names"],
    async (api) => (await api.listFinanceAccounts()).accounts,
    !!columns || filtering || ledger.view.accountIds.length > 0,
  );
  const accountName = (id: string) =>
    accounts.data?.find((item: FinanceAccount) => item.id === id)?.name;
  const chips = activeFilters(
    ledger.view,
    {
      account: (id) => accountName(id) ?? "Account",
      category: (id) => {
        const category = categories.data?.find((item) => item.id === id);
        return category ? categoryLabel(category.name) : "Category";
      },
    },
    true,
  );
  const sorted = ledger.view.sortBy !== "date" || ledger.view.sortDirection !== "desc";
  const open = (item: FinanceTransaction) =>
    navigate(ledgerHref({ ...ledger, transactionId: item.id }));
  const sortBy = (field: TransactionView["sortBy"]) => {
    const current = ledger.view;
    const sortDirection =
      current.sortBy === field
        ? current.sortDirection === "desc"
          ? "asc"
          : "desc"
        : field === "merchant"
          ? "asc"
          : "desc";
    changeView({ ...current, sortBy: field, sortDirection });
  };
  const activeCount = chips.length + (ledger.from || ledger.to ? 1 : 0);
  return (
    <FinanceScreen title="Transactions" browserPage>
      <SettingsAccentProvider workspace="finances">
        {(searching || !!draft || !!ledger.search) && (
          <TextInput
            accessibilityLabel="Search transactions"
            autoFocus={searching}
            onFocus={() => setSearching(true)}
            onBlur={() => setSearching(false)}
            placeholder="Groceries, coffee, rent"
            value={draft}
            maxLength={160}
            onChangeText={setDraft}
            placeholderTextColor={t.secondary}
            style={{
              color: t.ink,
              backgroundColor: t.surface,
              borderRadius: radius.menu,
              padding: spacing.lg,
              minHeight: 44,
            }}
          />
        )}
        <Segments
          value={statusLabels[ledger.pending]}
          options={statuses}
          onChange={(label) =>
            go({
              pending: label === "Pending" ? "pending" : label === "Posted" ? "posted" : "all",
            })
          }
        />
        {(activeCount > 0 || sorted) && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
            {(ledger.from || ledger.to) && (
              <FilterChip
                selected
                color={accent}
                label={dateRangeLabel(ledger.from, ledger.to)}
                onPress={() => go({ from: undefined, to: undefined })}
              />
            )}
            {chips.map((chip) => (
              <FilterChip
                key={chip.key}
                selected
                color={accent}
                label={chip.label}
                onPress={() => changeView({ ...ledger.view, ...chip.clear })}
              />
            ))}
            {sorted && (
              <FilterChip
                selected
                color={accent}
                label={`Sorted by ${sortSummary(ledger.view).toLowerCase()}`}
                onPress={() =>
                  changeView({ ...ledger.view, sortBy: "date", sortDirection: "desc" })
                }
              />
            )}
          </View>
        )}
        <Actions inset={false}>
          {canAddTransaction && (
            <Action
              label="Add"
              accessibilityLabel="Add transaction"
              onPress={() => router.push("/finance-transaction-edit")}
            />
          )}
          <ExportTransactions
            view={filterKey}
            disabled={query.isPending}
            page={(cursor) => api.listFinanceTransactions({ ...filters, cursor, limit: 100 })}
          />
          <Action
            label="Search"
            accessibilityLabel="Search transactions"
            onPress={() => setSearching(true)}
          />
          <Action
            label="Filters"
            accessibilityLabel={`Filters and sort, ${activeCount} ${activeCount === 1 ? "filter" : "filters"} active, sorted by ${sortSummary(ledger.view).toLowerCase()}`}
            onPress={() => setFiltering(true)}
          />
        </Actions>
        {filtering && (
          <TransactionFilters
            view={ledger.view}
            categories={categories}
            accounts={accounts}
            withCategory
            // Each change replaces the entry, so closing the sheet leaves one step to go back.
            onChange={(view) => changeView(view, true)}
            onClose={() => setFiltering(false)}
          />
        )}
      </SettingsAccentProvider>
      <ReadState query={{ ...query, feedbackKey: JSON.stringify(["ledger", owner, filters]) }}>
        <Card rows={rows.length > 0}>
          <View onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}>
            {query.isPlaceholderData && (
              <ActivityIndicator accessibilityLabel="Updating transactions" color={t.secondary} />
            )}
            {rows.length === 0 ? (
              !query.isPlaceholderData && (
                <>
                  <Copy secondary>
                    {ledger.search.trim()
                      ? `Nothing matches “${ledger.search.trim()}”.`
                      : "No transactions in this view."}
                  </Copy>
                  {!!ledger.search.trim() && (
                    <Actions inset={false}>
                      <Action label="Clear search" onPress={() => setDraft("")} />
                    </Actions>
                  )}
                </>
              )
            ) : columns ? (
              <>
                <LedgerHeader columns={columns} view={ledger.view} onSort={sortBy} />
                {rows.map((item) => (
                  <LedgerRow
                    columns={columns}
                    key={item.id}
                    item={item}
                    account={accountName(item.accountId)}
                    onPress={() => open(item)}
                  />
                ))}
              </>
            ) : (
              rows.map((item) => (
                <FinanceRow
                  key={item.id}
                  title={item.merchant}
                  icon={categoryIcon(transactionCategoryLabel(item))}
                  subtitle={[
                    formatLocalDate(item.date),
                    transactionCategoryLabel(item),
                    item.pending ? "Pending" : null,
                    reviewStatus(item),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  value={transactionAmount(item)}
                  onPress={() => open(item)}
                />
              ))
            )}
            {query.hasNextPage && !query.isPlaceholderData && (
              <FinanceRow
                title={query.isFetchingNextPage ? "Loading…" : "Load more transactions"}
                onPress={query.isFetchingNextPage ? undefined : () => void query.fetchNextPage()}
              />
            )}
          </View>
        </Card>
      </ReadState>
    </FinanceScreen>
  );
}

const baseColumns = {
  date: { flex: 1, minWidth: 72 },
  merchant: { flex: 3, minWidth: 120 },
  category: { flex: 2, minWidth: 96 },
  account: { flex: 2, minWidth: 96 },
  amount: { flex: 1.5, minWidth: 96 },
} as const;

/** Measure the card interior. Sidebars and the conversation can vary at a fixed window width. */
export function ledgerColumns(available: number, rows: FinanceTransaction[]) {
  // 15 px tabular figures fit in 10 px each. Reserve the longest signed value, currency included.
  const minWidth = rows.reduce(
    (width, row) => Math.max(width, transactionAmount(row).length * 10),
    baseColumns.amount.minWidth as number,
  );
  const columns = { ...baseColumns, amount: { ...baseColumns.amount, minWidth } };
  const cells = Object.values(columns);
  const minimum =
    cells.reduce((total, cell) => total + cell.minWidth, 0) +
    2 * spacing.lg +
    (cells.length - 1) * spacing.md;
  return available >= minimum ? columns : null;
}
type LedgerColumns = NonNullable<ReturnType<typeof ledgerColumns>>;

function LedgerHeader({
  columns,
  view,
  onSort,
}: {
  columns: LedgerColumns;
  view: TransactionView;
  onSort: (field: TransactionView["sortBy"]) => void;
}) {
  const t = useTheme();
  const heading = (label: string, field?: TransactionView["sortBy"], end = false) => {
    const active = field && view.sortBy === field;
    const text = (
      <Text
        style={{
          color: active ? t.ink : t.secondary,
          fontSize: 13,
          fontWeight: "600",
          textAlign: end ? "right" : "left",
        }}
      >
        {label}
        {active ? (view.sortDirection === "desc" ? " ↓" : " ↑") : ""}
      </Text>
    );
    if (!field) return text;
    const order = active
      ? view.sortDirection === "desc"
        ? "descending"
        : "ascending"
      : "not sorted";
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Sort by ${label.toLowerCase()}, ${order}`}
        onPress={() => onSort(field)}
      >
        {text}
      </Pressable>
    );
  };
  return (
    <View
      accessibilityRole="header"
      style={{
        flexDirection: "row",
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
      }}
    >
      <View style={columns.date}>{heading("Date", "date")}</View>
      <View style={columns.merchant}>{heading("Merchant", "merchant")}</View>
      <View style={columns.category}>{heading("Category")}</View>
      <View style={columns.account}>{heading("Account")}</View>
      <View style={columns.amount}>{heading("Amount", "amount", true)}</View>
    </View>
  );
}

function LedgerRow({
  columns,
  item,
  account,
  onPress,
}: {
  columns: LedgerColumns;
  item: FinanceTransaction;
  account: string | undefined;
  onPress: () => void;
}) {
  const t = useTheme();
  const state = [item.pending ? "Pending" : null, reviewStatus(item)].filter(Boolean).join(" · ");
  const cell = { color: t.ink, fontSize: 15 } as const;
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={[
        item.merchant,
        transactionAmount(item),
        formatLocalDate(item.date),
        transactionCategoryLabel(item),
        state || null,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        minHeight: 44,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={[cell, columns.date, { color: t.secondary }]}>{formatLocalDate(item.date)}</Text>
      <View style={columns.merchant}>
        <Text numberOfLines={1} style={cell}>
          {item.merchant}
        </Text>
        {state ? <Text style={{ color: t.secondary, fontSize: 12 }}>{state}</Text> : null}
      </View>
      <Text numberOfLines={1} style={[cell, columns.category]}>
        {transactionCategoryLabel(item)}
      </Text>
      <Text numberOfLines={1} style={[cell, columns.account, { color: t.secondary }]}>
        {account ?? ""}
      </Text>
      <Text style={[cell, columns.amount, tabular, { textAlign: "right" }]}>
        {transactionAmount(item)}
      </Text>
    </RowPressable>
  );
}
