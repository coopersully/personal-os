import type {
  FinanceAccount,
  FinanceCategory,
  FinancesWorkspacePreferences,
  FinanceTransaction,
} from "@personal-os/domain";
import { byDisplayName, transactionAmountLimit } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ActionButton as Button } from "@/components/action-button";
import { ContentSkeleton } from "@/components/content-skeleton";
import { FilterTrigger, SortOptionIcon, SortTrigger } from "@/components/data-view-controls";
import { DateInput } from "@/components/date-input";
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
import { WorkspaceHeaderControls } from "@/components/workspace-header-controls";
import { WorkspaceHeaderOptions } from "@/components/workspace-header-options";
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
  "amountCurrency",
  "minAmount",
  "maxAmount",
  "hasNotes",
  "from",
  "to",
  "pending",
  "reviewState",
] as const;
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
  const activeFilters =
    transactionFilterKeys.filter(
      (key) =>
        key !== "reviewState" &&
        key !== "amountCurrency" &&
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
        <FloatingActionButton label="Add in Transactions">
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
          <Button size="icon" variant="ghost" aria-label="Display transactions" title="Group by">
            <EyeIcon />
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
  return (
    <>
      {!compactHeader ? (
        <WorkspaceHeaderControls label="Transaction view">{viewControl}</WorkspaceHeaderControls>
      ) : null}
      <WorkspaceHeaderControls label="Transaction controls">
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
              key={params.toString()}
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
                for (const key of transactionFilterKeys) {
                  const value = String(form.get(key) ?? "").trim();
                  if (value && (key === "minAmount" || key === "maxAmount"))
                    next.set(key, String(Number(value)));
                  else if (value) next.set(key, value);
                  else next.delete(key);
                }
                if (["all", "resolved", "needs_review"].includes(next.get("review") ?? ""))
                  next.delete("review");
                if (!low && !high) next.delete("amountCurrency");
                next.delete("transactionId");
                setParams(next);
                setFiltersOpen(false);
              }}
            >
              <ResponsiveDialogBody>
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
                    <FieldLabel htmlFor="transaction-currency">Amount currency</FieldLabel>
                    <NativeSelect
                      id="transaction-currency"
                      name="amountCurrency"
                      defaultValue={
                        params.get("amountCurrency") ??
                        (params.has("minAmount") || params.has("maxAmount") ? "" : "USD")
                      }
                    >
                      <NativeSelectOption value="">All currencies</NativeSelectOption>
                      {[
                        ...new Set([
                          "USD",
                          ...accounts.map((account) => account.currencyCode),
                          params.get("amountCurrency"),
                        ]),
                      ].map((unit) =>
                        unit ? (
                          <NativeSelectOption key={unit} value={unit}>
                            {unit}
                          </NativeSelectOption>
                        ) : null,
                      )}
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
                    for (const key of [...transactionFilterKeys, "transactionId"]) next.delete(key);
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
        <WorkspaceHeaderOptions>
          {compactHeader ? viewControl : null}
          {sorting}
          {grouping}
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
