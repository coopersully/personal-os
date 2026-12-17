import type {
  FinanceAccount,
  FinanceCategory,
  FinancesWorkspacePreferences,
  FinanceTransaction,
} from "@personal-os/domain";
import {
  addLocalDays,
  byDisplayName,
  localDateAt,
  localDateToIso,
  transactionAmountLimit,
  type User,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ActionButton as Button } from "@/components/action-button";
import { ContentSkeleton } from "@/components/content-skeleton";
import {
  choiceFilter,
  FilterBubble,
  FilterBubbles,
  FilterTrigger,
  SortOptionIcon,
  SortTrigger,
  useDesktopFilters,
} from "@/components/data-view-controls";
import { DateInput } from "@/components/date-input";
import { FilterOptions, setChoices } from "@/components/filter-options";
import {
  FloatingActionButton,
  FloatingActionRegion,
  FloatingActions,
} from "@/components/floating-actions";
import {
  EyeIcon,
  GridIcon,
  LayersIcon,
  PlusIcon,
  ReceiptIcon,
  TagsIcon,
  UploadIcon,
} from "@/components/icons";
import { PageSearch } from "@/components/page-search";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from "@/components/responsive-dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/settings-field";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { WorkspaceHeaderControls } from "@/components/workspace-header-controls";
import { WorkspaceHeaderOptions } from "@/components/workspace-header-options";
import { hasGlass } from "@/features/desktop/glass";
import { useMediaQuery } from "@/hooks/use-media-query";
import { api } from "../../api.js";
import { InlineError } from "../../components/async-state.js";
import { formatAccountMoney } from "./format.js";
import { requireFinanceResult } from "./position-material.js";
import {
  useFinancePresentationParams,
  useSaveFinancePresentation,
} from "./presentation-preferences";
import {
  type FinanceCategoryReadState,
  financeTransactionCategoryLabel,
} from "./transaction-category";
import { transactionGroupingOptions } from "./transaction-groups";
import { financeTransactionFilters } from "./transaction-query";
import { useFinanceWorkspaceReadiness } from "./use-finance-workspace-readiness";

const linkedFilters = ["accountIds", "categoryIds", "merchantIds", "uncategorized"] as const;

/** Every URL key the filter dialog owns; applying or clearing touches only these. */
const transactionFilterKeys = [
  ...linkedFilters,
  "search",
  "accountId",
  "categoryId",
  "flow",
  "minAmount",
  "maxAmount",
  "hasNotes",
  "from",
  "to",
  "pending",
  "reviewState",
] as const;
function TransactionSearch() {
  const [params, setParams] = useSearchParams();
  const query = params.get("search") ?? "";
  // A navigation can finish after the user has already cleared or edited
  // the field. Only retire a draft when the URL acknowledges that exact text.
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? query;
  const pending = useRef<string | null>(null);
  useEffect(() => {
    if (pending.current === query) pending.current = null;
    if (draft === null) return;
    const text = draft.trim() ? draft : "";
    if (text === query && pending.current === null) {
      if (draft === text) setDraft(null);
      return;
    }
    if (pending.current === text) return;
    function commit() {
      const next = new URLSearchParams(params);
      if (text) next.set("search", text);
      else next.delete("search");
      next.delete("transactionId");
      pending.current = text;
      setParams(next, { replace: true });
    }
    if (!text) {
      commit();
      return;
    }
    const timer = window.setTimeout(commit, 200);
    return () => window.clearTimeout(timer);
  }, [params, query, setParams, draft]);
  return (
    <PageSearch
      label="Search transactions"
      onClear={() => setDraft("")}
      value={value}
      maxLength={160}
      onChange={(event) => setDraft(event.target.value)}
    />
  );
}

export function FinanceTransactionControls({
  accounts,
  onImport,
  onAddCategory,
  exportAction,
  categories,
  sort,
  onSort,
}: {
  accounts: FinanceAccount[];
  onImport?: () => void;
  onAddCategory?: () => void;
  exportAction?: ReactNode;
  categories: FinanceCategory[];
  sort?: string;
  onSort?: (value: string) => void;
}) {
  const [params, setParams] = useSearchParams();
  const compactHeader = useMediaQuery("(max-width: 767px)");
  const workspace = useFinanceWorkspaceReadiness();
  const canCreate =
    workspace.manualCreationVisible === true &&
    !workspace.isError &&
    !workspace.isPending &&
    workspace.readiness?.workspaceAccessible === true &&
    !params.has("financeTask");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const maximum = useRef<HTMLInputElement>(null);
  const openingDialog = useRef(false);
  const legacyReview = params.get("review");
  const reviewState =
    params.get("reviewState") ??
    (["all", "resolved", "needs_review"].includes(legacyReview ?? "") ? legacyReview : "all");
  const applied = financeTransactionFilters(params);
  const bubbles = useDesktopFilters();
  const headerSearch = hasGlass() && !compactHeader;
  // The header owns search when it shows one; the dialog owns every other filter key.
  const filterKeys = transactionFilterKeys.filter((key) => !(headerSearch && key === "search"));
  const activeFilters =
    filterKeys.filter(
      (key) =>
        key !== "reviewState" &&
        applied[key] !== undefined &&
        !(key === "uncategorized" && !applied.uncategorized),
    ).length + (reviewState && reviewState !== "all" ? 1 : 0);
  const presentation = useFinancePresentationParams();
  const savePresentation = useSaveFinancePresentation();
  const view = presentation.get("view") === "cards" ? "cards" : "table";
  const ViewIcon = view === "cards" ? GridIcon : ReceiptIcon;
  const viewControl = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Transaction view: ${view === "cards" ? "Cards" : "Table"}`}
        >
          <ViewIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={view}
          onValueChange={(value) => {
            savePresentation.mutate({
              financeTransactionView:
                value as FinancesWorkspacePreferences["financeTransactionView"],
            });
            setParams((current) => {
              const next = new URLSearchParams(current);
              next.set("view", value);
              return next;
            });
          }}
        >
          <DropdownMenuRadioItem value="table">
            <ReceiptIcon />
            Table
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="cards">
            <GridIcon />
            Cards
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const createAction = canCreate ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <FloatingActionButton label="Add in Transactions" macLabel="Add">
          <PlusIcon />
        </FloatingActionButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          if (openingDialog.current) event.preventDefault();
          openingDialog.current = false;
        }}
      >
        <DropdownMenuItem
          asChild
          onSelect={() => {
            openingDialog.current = true;
          }}
        >
          <Link
            to={{
              pathname: "/finances/transactions",
              search: `?${params}`,
              hash: "finance-add-transaction",
            }}
          >
            <PlusIcon />
            Add transaction
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            openingDialog.current = true;
            onAddCategory?.();
          }}
        >
          <TagsIcon />
          Add category
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            openingDialog.current = true;
            onImport?.();
          }}
        >
          <UploadIcon />
          Import transactions
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;
  const grouping =
    view === "cards" ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            aria-label={bubbles ? "Group by" : "Display transactions"}
            title="Group by"
          >
            {bubbles ? <LayersIcon /> : <EyeIcon />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Group by</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={presentation.get("group") ?? "none"}
            onValueChange={(value) => {
              savePresentation.mutate({
                financeTransactionGroup:
                  value as FinancesWorkspacePreferences["financeTransactionGroup"],
              });
              setParams((current) => {
                const next = new URLSearchParams(current);
                next.set("group", value);
                return next;
              });
            }}
          >
            {transactionGroupingOptions.map(([value, label]) => (
              <DropdownMenuRadioItem key={value} value={value}>
                <LayersIcon />
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null;
  const sorting = onSort ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SortTrigger compact label="Sort transactions" aria-label="Sort transactions" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={sort ?? "date:desc"} onValueChange={onSort}>
          {(
            [
              ["date:desc", "Newest first"],
              ["date:asc", "Oldest first"],
              ["amount:desc", "Highest amount"],
              ["amount:asc", "Lowest amount"],
              ["merchant:asc", "Merchant A–Z"],
              ["merchant:desc", "Merchant Z–A"],
            ] as const
          ).map(([value, label]) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <SortOptionIcon value={value} />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;
  const multiple = (key: string) => ({
    values: params.getAll(key),
    change: (values: string[]) => {
      const next = new URLSearchParams(params);
      setChoices(next, key, values);
      next.delete("transactionId");
      setParams(next);
    },
  });
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === "reviewState" && ["all", "resolved", "needs_review"].includes(legacyReview ?? ""))
      next.delete("review");
    next.delete("transactionId");
    setParams(next);
  };
  return (
    <>
      {bubbles && (
        <WorkspaceHeaderControls label="Transaction filters" placement="filters">
          <FilterBubbles
            filters={[
              choiceFilter(
                "accountId",
                "Account",
                params.get("accountId") ?? "",
                [
                  ["", "All accounts"],
                  ...byDisplayName(accounts, (a) => a.name).map((a) => [a.id, a.name] as const),
                ],
                (v) => change("accountId", v),
                "",
                multiple("accountId"),
              ),
              choiceFilter(
                "categoryId",
                "Category",
                params.get("categoryId") ?? "",
                [["", "All categories"], ...categories.map((a) => [a.id, a.name] as const)],
                (v) => change("categoryId", v),
                "",
                multiple("categoryId"),
              ),
              choiceFilter(
                "reviewState",
                "Review",
                reviewState ?? "all",
                [
                  ["all", "All review states"],
                  ["needs_review", "Needs review"],
                  ["resolved", "Reviewed"],
                ],
                (v) => change("reviewState", v === "all" ? "" : v),
                "all",
              ),
              ...(["from", "to"] as const).map((id) => {
                const label = id === "from" ? "From" : "Through";
                const value = params.get(id) ?? "";
                return {
                  id,
                  label,
                  active: !!value,
                  control: (
                    <DateBubble id={id} label={label} value={value} change={(v) => change(id, v)} />
                  ),
                };
              }),
              choiceFilter(
                "pending",
                "Posting state",
                params.get("pending") ?? "",
                [
                  ["", "Pending and posted"],
                  ["pending", "Pending"],
                  ["posted", "Posted"],
                ],
                (v) => change("pending", v),
              ),
            ]}
          >
            {grouping}
            {sorting}
          </FilterBubbles>
        </WorkspaceHeaderControls>
      )}
      {headerSearch && (
        <WorkspaceHeaderControls label="Transaction search" placement="workspace">
          <TransactionSearch />
        </WorkspaceHeaderControls>
      )}
      {!compactHeader ? (
        <WorkspaceHeaderControls label="Transaction view" placement="leading">
          {viewControl}
        </WorkspaceHeaderControls>
      ) : null}
      <WorkspaceHeaderControls label="Transaction controls">
        {!bubbles && (
          <ResponsiveDialog open={filtersOpen} onOpenChange={setFiltersOpen}>
            <ResponsiveDialogTrigger asChild>
              <FilterTrigger
                compact
                label="Filters"
                active={activeFilters > 0}
                count={activeFilters}
                aria-label={activeFilters ? `Filters (${activeFilters} active)` : "Filters"}
              />
            </ResponsiveDialogTrigger>
            <ResponsiveDialogContent data-finance-dialog data-finance-size="default">
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>Filter transactions</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>
                  Choose which transactions appear in this view.
                </ResponsiveDialogDescription>
              </ResponsiveDialogHeader>
              <form
                className="flex min-h-0 flex-col overflow-hidden"
                aria-label="Filter transactions"
                key={headerSearch ? undefined : params.toString()}
                onInput={() => maximum.current?.setCustomValidity("")}
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const low = form.get("minAmount");
                  const high = form.get("maxAmount");
                  if (low && high && Number(low) > Number(high)) {
                    maximum.current?.setCustomValidity("The maximum must be at least the minimum.");
                    maximum.current?.reportValidity();
                    return;
                  }
                  const next = new URLSearchParams(params);
                  for (const key of filterKeys) {
                    const value = String(form.get(key) ?? "").trim();
                    if (value && (key === "minAmount" || key === "maxAmount"))
                      next.set(key, String(Number(value)));
                    else if (value) next.set(key, value);
                    else next.delete(key);
                  }
                  if (["all", "resolved", "needs_review"].includes(next.get("review") ?? ""))
                    next.delete("review");
                  next.delete("transactionId");
                  setParams(next);
                  setFiltersOpen(false);
                }}
              >
                <ResponsiveDialogBody>
                  {!headerSearch && (
                    <FieldGroup className="mb-5">
                      <Field>
                        <FieldLabel htmlFor="transaction-search">Search</FieldLabel>
                        <Input
                          id="transaction-search"
                          name="search"
                          maxLength={160}
                          defaultValue={params.get("search") ?? ""}
                          placeholder="Merchant or notes"
                        />
                      </Field>
                    </FieldGroup>
                  )}
                  <FieldGroup className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {linkedFilters.map((key) => {
                      const value = applied[key];
                      if (!value) return null;
                      const label = {
                        accountIds: "Linked accounts",
                        categoryIds: "Linked categories",
                        merchantIds: "Linked merchants",
                        uncategorized: "Uncategorized",
                      }[key];
                      return (
                        <Field key={key}>
                          <FieldLabel htmlFor={key}>{label}</FieldLabel>
                          <NativeSelect id={key} name={key} defaultValue={String(value)}>
                            <NativeSelectOption value={String(value)}>
                              {Array.isArray(value) ? `${value.length} selected` : "Include"}
                            </NativeSelectOption>
                            <NativeSelectOption value="">Remove filter</NativeSelectOption>
                          </NativeSelect>
                        </Field>
                      );
                    })}
                    <Field>
                      <FieldLabel htmlFor="transaction-account">Account</FieldLabel>
                      <NativeSelect
                        id="transaction-account"
                        name="accountId"
                        defaultValue={params.get("accountId") ?? ""}
                      >
                        <NativeSelectOption value="">All accounts</NativeSelectOption>
                        {byDisplayName(accounts, (account) => account.name).map((account) => (
                          <NativeSelectOption key={account.id} value={account.id}>
                            {account.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="transaction-category">Category</FieldLabel>
                      <NativeSelect
                        id="transaction-category"
                        name="categoryId"
                        defaultValue={params.get("categoryId") ?? ""}
                      >
                        <NativeSelectOption value="">All categories</NativeSelectOption>
                        {categories.map((category) => (
                          <NativeSelectOption key={category.id} value={category.id}>
                            {category.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="transaction-flow">Money</FieldLabel>
                      <NativeSelect
                        id="transaction-flow"
                        name="flow"
                        defaultValue={params.get("flow") ?? ""}
                      >
                        <NativeSelectOption value="">In, out and transfers</NativeSelectOption>
                        <NativeSelectOption value="out">Money out</NativeSelectOption>
                        <NativeSelectOption value="in">Money in</NativeSelectOption>
                        <NativeSelectOption value="transfer">Transfers</NativeSelectOption>
                      </NativeSelect>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="transaction-min-amount">At least</FieldLabel>
                      <Input
                        id="transaction-min-amount"
                        name="minAmount"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={transactionAmountLimit}
                        step="0.01"
                        placeholder="Any amount"
                        defaultValue={params.get("minAmount") ?? ""}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="transaction-max-amount">At most</FieldLabel>
                      <Input
                        ref={maximum}
                        id="transaction-max-amount"
                        name="maxAmount"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={transactionAmountLimit}
                        step="0.01"
                        placeholder="Any amount"
                        defaultValue={params.get("maxAmount") ?? ""}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="transaction-notes">Notes</FieldLabel>
                      <NativeSelect
                        id="transaction-notes"
                        name="hasNotes"
                        defaultValue={params.get("hasNotes") ?? ""}
                      >
                        <NativeSelectOption value="">With or without notes</NativeSelectOption>
                        <NativeSelectOption value="true">Has notes</NativeSelectOption>
                        <NativeSelectOption value="false">No notes</NativeSelectOption>
                      </NativeSelect>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="transaction-review">Review</FieldLabel>
                      <NativeSelect
                        id="transaction-review"
                        name="reviewState"
                        defaultValue={reviewState ?? "all"}
                      >
                        <NativeSelectOption value="all">All review states</NativeSelectOption>
                        <NativeSelectOption value="needs_review">Needs review</NativeSelectOption>
                        <NativeSelectOption value="resolved">Reviewed</NativeSelectOption>
                      </NativeSelect>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="transaction-from">From</FieldLabel>
                      <TransactionDate
                        id="transaction-from"
                        name="from"
                        initialValue={params.get("from") ?? ""}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="transaction-to">Through</FieldLabel>
                      <TransactionDate
                        id="transaction-to"
                        name="to"
                        initialValue={params.get("to") ?? ""}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="transaction-posted">Posting state</FieldLabel>
                      <NativeSelect
                        id="transaction-posted"
                        name="pending"
                        defaultValue={params.get("pending") ?? ""}
                      >
                        <NativeSelectOption value="">Pending and posted</NativeSelectOption>
                        <NativeSelectOption value="pending">Pending</NativeSelectOption>
                        <NativeSelectOption value="posted">Posted</NativeSelectOption>
                      </NativeSelect>
                    </Field>
                  </FieldGroup>
                </ResponsiveDialogBody>
                <ResponsiveDialogFooter className="flex-row justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      const next = new URLSearchParams(params);
                      for (const key of [...filterKeys, "transactionId"]) next.delete(key);
                      if (["all", "resolved", "needs_review"].includes(next.get("review") ?? ""))
                        next.delete("review");
                      setParams(next);
                      setFiltersOpen(false);
                    }}
                  >
                    Clear filters
                  </Button>
                  <Button type="submit">Apply filters</Button>
                </ResponsiveDialogFooter>
              </form>
            </ResponsiveDialogContent>
          </ResponsiveDialog>
        )}
        <WorkspaceHeaderOptions>
          {compactHeader ? viewControl : null}
          {!bubbles && sorting}
          {!bubbles && grouping}
          {exportAction}
        </WorkspaceHeaderOptions>
      </WorkspaceHeaderControls>
      {createAction ? (
        <FloatingActionRegion align="end">
          <FloatingActions aria-label="Transaction actions">{createAction}</FloatingActions>
        </FloatingActionRegion>
      ) : null}
    </>
  );
}

function DateBubble({
  id,
  label,
  value,
  change,
}: {
  id: string;
  label: string;
  value: string;
  change: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const zone =
    client.getQueryData<User>(["me"])?.planningTimezone ??
    Intl.DateTimeFormat().resolvedOptions().timeZone;
  const day = open ? localDateAt(new Date(), zone) : null;
  function apply(next: string) {
    change(next);
    setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterBubble label={label} active={!!value}>
          {value}
        </FilterBubble>
      </PopoverTrigger>
      <PopoverContent align="start" className="grid gap-2">
        {day && (
          <FilterOptions
            label={label}
            selected={[value]}
            choices={[
              [localDateToIso(day), "Today"],
              [localDateToIso(addLocalDays(day, -1)), "Yesterday"],
              [localDateToIso(addLocalDays(day, -7)), "One week ago"],
              ["", "Clear date"],
            ]}
            choose={apply}
          />
        )}
        <Field>
          <FieldLabel htmlFor={`transaction-${id}`}>{label}</FieldLabel>
          <DateInput id={`transaction-${id}`} name={id} value={value} onValueChange={change} />
        </Field>
      </PopoverContent>
    </Popover>
  );
}

function TransactionDate({
  id,
  name,
  initialValue,
}: {
  id: string;
  name: string;
  initialValue: string;
}) {
  const [value, setValue] = useState(initialValue);
  return <DateInput id={id} name={name} value={value} onValueChange={setValue} />;
}

export function FinanceLinkedTransaction({
  id,
  categories = [],
  categoryReadState = "unavailable",
  onBreakdown,
  onCategorize,
}: {
  id: string;
  categories?: FinanceCategory[];
  categoryReadState?: FinanceCategoryReadState;
  onBreakdown: (transaction: FinanceTransaction) => void;
  onCategorize: (transaction: FinanceTransaction) => void;
}) {
  const transaction = useQuery({
    queryKey: ["finance-transaction", id],
    queryFn: async () => requireFinanceResult(await api.getFinanceTransaction(id)),
  });
  if (transaction.isPending)
    return <ContentSkeleton label="Loading source transaction…" rows={3} />;
  if (transaction.isError && !transaction.data)
    return (
      <div>
        <InlineError
          error={transaction.error}
          retry={() => transaction.refetch()}
          stale={transaction.data !== undefined}
        />
        <Button variant="outline" onClick={() => void transaction.refetch()}>
          Retry
        </Button>
      </div>
    );
  if (!transaction.data) return null;
  const item = transaction.data.data;
  return (
    <section aria-label="Source transaction" className="rounded-lg border p-4">
      {transaction.isError ? (
        <InlineError error={transaction.error} retry={() => transaction.refetch()} stale />
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">Source transaction</p>
          <h2 className="font-medium">{item.merchant}</h2>
          <p>
            {formatAccountMoney(item.amount, item.currencyCode)} · {item.date}
          </p>
        </div>
        <Badge variant="secondary">{item.pending ? "Pending" : "Posted"}</Badge>
      </div>
      <dl className="my-4 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Category</dt>
          <dd>{financeTransactionCategoryLabel(item, categories, categoryReadState)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Direction</dt>
          <dd>{item.direction}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Evidence</dt>
          <dd>{item.categoryRationale ?? "No categorization rationale recorded."}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Notes</dt>
          <dd>{item.notes ?? "None"}</dd>
        </div>
      </dl>
      {item.rawMerchant && item.rawMerchant !== item.merchant ? (
        <p className="mb-3 text-sm text-muted-foreground">Reported merchant: {item.rawMerchant}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => onCategorize(item)}>
          Categorize
        </Button>
        <Button variant="outline" size="sm" onClick={() => onBreakdown(item)}>
          View breakdown
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link to="/finances/review">Back to review</Link>
        </Button>
      </div>
    </section>
  );
}
