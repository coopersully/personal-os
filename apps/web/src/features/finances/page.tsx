import type {
  FinanceAccount,
  FinanceBudgetPacePeriod,
  FinanceBudgetStatus,
  FinanceCategory,
  FinanceForecast,
  FinanceIncomeStream,
  FinanceLedgerHealth,
  FinancePlaybookResponse,
  FinanceRecurringObligation,
  FinanceReviewCase,
  FinanceStatus,
  FinanceTransaction,
  FinanceTransactionQuery,
  FinanceWealthSummary,
  UpdateFinanceIncomeStreamInput,
  UpdateFinanceRecurringObligationInput,
} from "@personal-os/domain";
import {
  addMonths,
  byDisplayName,
  financeBudgetStatusNotes,
  formatDateOnly,
  formatMonth,
  hasFinanceBudgetRoom,
} from "@personal-os/domain";
import {
  type QueryKey,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { toast } from "sonner";
import { ActionButton as ShadcnButton } from "@/components/action-button";
import { ContentSkeleton } from "@/components/content-skeleton";
import { CurrencyInput } from "@/components/currency-input";
import { type DataColumn, DataTable } from "@/components/data-table";
import { SortTrigger } from "@/components/data-view-controls";
import { DateDisplay } from "@/components/date-display";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleHelpIcon,
  ClockIcon,
  DownloadIcon,
  MerchantIcon,
  ReceiptIcon,
  SearchIcon,
} from "@/components/icons";
import { MaterialEmpty } from "@/components/material-state";
import {
  ResponsiveDialogBody as ImportBody,
  ResponsiveDialogContent as ImportContent,
  ResponsiveDialogDescription as ImportDescription,
  ResponsiveDialog as ImportDialog,
  ResponsiveDialogHeader as ImportHeader,
  ResponsiveDialogTitle as ImportTitle,
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialog as ShadcnDialog,
  ResponsiveDialogContent as ShadcnDialogContent,
  ResponsiveDialogDescription as ShadcnDialogDescription,
  ResponsiveDialogFooter as ShadcnDialogFooter,
  ResponsiveDialogHeader as ShadcnDialogHeader,
  ResponsiveDialogTitle as ShadcnDialogTitle,
} from "@/components/responsive-dialog";
import {
  Field as ShadcnField,
  FieldDescription as ShadcnFieldDescription,
  FieldGroup as ShadcnFieldGroup,
  FieldLabel as ShadcnFieldLabel,
} from "@/components/settings-field";
import { TablePagination } from "@/components/table-pagination";
import { Badge as ShadcnBadge } from "@/components/ui/badge";
import {
  Card as ShadcnCard,
  CardAction as ShadcnCardAction,
  CardContent as ShadcnCardContent,
  CardDescription as ShadcnCardDescription,
  CardHeader as ShadcnCardHeader,
  CardTitle as ShadcnCardTitle,
} from "@/components/ui/card";
import {
  Collapsible as ShadcnCollapsible,
  CollapsibleContent as ShadcnCollapsibleContent,
  CollapsibleTrigger as ShadcnCollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu as ShadcnDropdownMenu,
  DropdownMenuContent as ShadcnDropdownMenuContent,
  DropdownMenuItem as ShadcnDropdownMenuItem,
  DropdownMenuLabel as ShadcnDropdownMenuLabel,
  DropdownMenuSeparator as ShadcnDropdownMenuSeparator,
  DropdownMenuTrigger as ShadcnDropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input as ShadcnInput } from "@/components/ui/input";
import {
  Item as ShadcnItem,
  ItemActions as ShadcnItemActions,
  ItemContent as ShadcnItemContent,
  ItemDescription as ShadcnItemDescription,
  ItemGroup as ShadcnItemGroup,
  ItemTitle as ShadcnItemTitle,
} from "@/components/ui/item";
import {
  NativeSelectOption,
  NativeSelect as ShadcnNativeSelect,
} from "@/components/ui/native-select";
import { Switch as ShadcnSwitch } from "@/components/ui/switch";
import {
  Table as ShadcnTable,
  TableBody as ShadcnTableBody,
  TableCell as ShadcnTableCell,
  TableHead as ShadcnTableHead,
  TableHeader as ShadcnTableHeader,
  TableRow as ShadcnTableRow,
} from "@/components/ui/table";
import { TooltipContent, TooltipTrigger, Tooltip as UiTooltip } from "@/components/ui/tooltip";
import { WorkspaceHeaderControls } from "@/components/workspace-header-controls";
import { filteredPage, repeatedValues } from "@/lib/filtered-page";
import { api } from "../../api.js";
import { InlineError, QueryFeedback } from "../../components/async-state.js";
import { FeedbackForm } from "../../components/feedback-form.js";
import { MutationFeedback } from "../../components/mutation-feedback.js";
import { WorkspaceSkeleton } from "../../components/workspace-skeleton.js";
import { classifyMutationError } from "../../lib/feedback.js";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation.js";
import { usePreferenceSession } from "../workspace-settings/account-save-session";
import {
  useSaveWorkspacePreferences,
  useWorkspacePreferences,
} from "../workspace-settings/preferences";
import {
  preferenceValueLabel,
  WorkspacePreferenceRecovery,
} from "../workspace-settings/save-recovery";
import { financeAccountPreferenceKeys, selectedFinanceAccounts } from "./account-preferences";
import { AccountScopeDialog } from "./account-scope-dialog";
import { FinanceBudgetBucketManager } from "./bucket-manager.js";
import { FinanceBulkCategorization, useFinanceBulkSelection } from "./bulk-categorization";
import { FinanceCategoryDialog } from "./category-dialog";
import { AddTransactionContext } from "./contextual-question.js";
import { FinanceEntitySelector } from "./entity-selector";
import { useFinancePresentationParams } from "./presentation-preferences";
import { useRulePreview } from "./rule-preview.js";
import { FinanceTransactionChecks } from "./transaction-checks";
import { useTransactionConflict } from "./transaction-conflict";
import { groupTransactions } from "./transaction-groups";
import {
  TransactionContextEditor,
  TransactionContextMenu,
  TransactionDateEditor,
} from "./transaction-interactions";
import { FinanceTransactionItem, TransactionAmountValue } from "./transaction-item";
import { isTransferCategory, TransferDirection, useTransferFacts } from "./transfer-facts";

export { FinanceBudgetBucketManager } from "./bucket-manager.js";

import { financeAccountBalance } from "./account-type";
import { BudgetPaceGraph } from "./budget-pace-graph.js";
import { financeSetupTask } from "./finance-workspace-access";
import { formatAccountMoney, formatMoney, formatTransactionAmount } from "./format.js";
import { useManualCreation } from "./manual-creation";
import { financeSectionFromPath } from "./navigation.js";
import { PlaidConnectButton } from "./plaid-connect.js";
import { FinanceReimbursementList } from "./reimbursement-list.js";
import { FinanceAgentReviewQueue } from "./review-queue.js";
import { spendingRecoveryDestination } from "./spending-reference";
import { TransactionBreakdownDialog } from "./transaction-breakdown-dialog.js";
import {
  type FinanceCategoryReadState,
  financeTransactionCategoryLabel,
  groupFinanceTransactionsByCategory,
  legacyFinanceCategoryLabel as transactionCategoryLabel,
} from "./transaction-category";
import { FinanceLinkedTransaction, FinanceTransactionControls } from "./transaction-controls.js";
import { financeSpendingReferenceFilter, financeTransactionFilters } from "./transaction-query.js";
import { useFinanceWorkspaceReadiness } from "./use-finance-workspace-readiness";

export function FinancesPage() {
  const session = usePreferenceSession(useQueryClient());
  return <FinancePageContent key={session.epoch} />;
}

function FinancePageContent() {
  const location = useLocation();
  const workspace = useFinanceWorkspaceReadiness();
  const financeTask = financeSetupTask(location.pathname, location.search);
  const importTaskOnly = financeTask === "import";
  const canCreateManual =
    workspace.manualCreationVisible === true &&
    !workspace.isError &&
    !workspace.isPending &&
    workspace.readiness?.workspaceAccessible === true &&
    !financeTask;
  const canImport =
    workspace.manualCreationVisible === true &&
    !workspace.isError &&
    !workspace.isPending &&
    (workspace.readiness?.workspaceAccessible === true || importTaskOnly) &&
    (!financeTask || importTaskOnly);
  const navigate = useNavigate();
  const section =
    location.pathname === "/finances/budgets"
      ? "budgets"
      : financeSectionFromPath(location.pathname);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(
    () => new URLSearchParams(location.search).has("import") || importTaskOnly,
  );
  const transactionParams = new URLSearchParams(location.search);
  const transactionFilters = financeTransactionFilters(transactionParams);
  const accountIds = repeatedValues(transactionParams, "accountId");
  const categoryIds = repeatedValues(transactionParams, "categoryId");
  if (accountIds) delete transactionFilters.accountId;
  if (categoryIds) delete transactionFilters.categoryId;
  const multi = accountIds || categoryIds ? { accountIds, categoryIds } : null;
  const spendingReference = financeSpendingReferenceFilter(transactionParams);
  const exactSpending = spendingReference.status !== "absent";
  const spendingRecoveryHref =
    spendingReference.status === "valid"
      ? spendingRecoveryDestination(spendingReference.filter)
      : "/finances/spending";
  const linkedTransactionId = transactionParams.get("transactionId");
  const linkedReviewId = transactionParams.get("item") ?? undefined;
  const queryClient = useQueryClient();
  const currentMonth = new Date().toISOString().slice(0, 7);
  const [budgetMonth, setBudgetMonth] = useState(currentMonth);
  const [budgetPacePeriod, setBudgetPacePeriod] = useState<FinanceBudgetPacePeriod>("week");
  const accountPreferences = useWorkspacePreferences("finances");
  const saveAccountPreferences = useSaveWorkspacePreferences("finances");
  const recoveryScope = (
    Object.keys(financeAccountPreferenceKeys) as Array<keyof typeof financeAccountPreferenceKeys>
  ).find(
    (scope) =>
      saveAccountPreferences.recovery &&
      financeAccountPreferenceKeys[scope] in saveAccountPreferences.recovery.attempted,
  );
  const overview = useQuery({
    queryFn: () =>
      section === "budgets"
        ? api.getFinanceOverviewForMonth(budgetMonth)
        : api.getFinanceOverview(),
    queryKey: ["finance-overview", section === "budgets" ? budgetMonth : currentMonth],
  });
  const scopedSpendAccountIds = overview.data
    ? selectedFinanceAccounts(overview.data.accounts, "spend", accountPreferences.data?.preferences)
    : [];
  const hasCustomSpendScope =
    overview.data !== undefined && accountPreferences.data?.preferences.spendAccountIds != null;
  const scopedSpending = useQuery({
    enabled: section === "overview" && hasCustomSpendScope,
    queryFn: () => api.getFinanceOverviewForAccounts(currentMonth, scopedSpendAccountIds),
    queryKey: ["finance-spending-scope", currentMonth, scopedSpendAccountIds],
  });
  const wealth = useQuery({
    enabled: section === "overview" || section === "budgets",
    queryFn: api.getFinanceWealthSummary,
    queryKey: ["finance-wealth"],
  });
  const financeStatus = useQuery({
    enabled: section === "overview",
    queryFn: () => api.getFinanceStatus(),
    queryKey: ["finance-status"],
  });
  const playbook = useQuery({
    enabled: section === "overview",
    queryFn: api.getFinancePlaybook,
    queryKey: ["finance-playbook"],
  });
  const ledgerHealth = useQuery({
    enabled: section === "transactions" || section === "overview",
    queryFn: api.getFinanceLedgerHealth,
    queryKey: ["finance-ledger-health"],
  });
  const incomeStreams = useQuery({
    enabled: section === "cashflow" || section === "overview",
    queryFn: api.listFinanceIncomeStreams,
    queryKey: ["finance-income-streams"],
  });
  const recurring = useQuery({
    enabled: section === "cashflow" || section === "subscriptions" || section === "overview",
    queryFn: api.listFinanceRecurringObligations,
    queryKey: ["finance-recurring"],
  });
  const alerts = useQuery({
    enabled: section === "cashflow" || section === "overview",
    queryFn: api.listFinanceAlerts,
    queryKey: ["finance-alerts"],
  });
  const forecast = useQuery({
    enabled: section === "cashflow" || section === "overview",
    queryFn: api.getFinanceForecast,
    queryKey: ["finance-forecast"],
  });
  const budgetStatus = useQuery({
    enabled: section === "budgets",
    queryFn: () => api.getFinanceBudgetStatus(budgetMonth),
    queryKey: ["finance-budget-status", budgetMonth],
  });
  const budgetPace = useQuery({
    enabled: section === "overview",
    queryFn: () => api.getFinanceBudgetPace(budgetPacePeriod),
    queryKey: ["finance-budget-pace", budgetPacePeriod],
  });
  const merchants = useQuery({
    queryKey: ["finance-merchants"],
    queryFn: () => api.listFinanceMerchants(200),
    enabled: section === "transactions",
  });
  const categories = useQuery({
    queryFn: api.getFinanceCategories,
    queryKey: ["finance-categories"],
  });
  const reviewQueue = useQuery({
    enabled: section === "review",
    queryFn: () => api.getFinanceReviewQueue(50, linkedReviewId),
    queryKey: ["finance-review-queue", linkedReviewId],
  });
  const [reviewOnly, setReviewOnly] = useState(true);
  const [institution, setInstitution] = useState("");
  const [accountName, setAccountName] = useState("");
  const [balance, setBalance] = useState("");
  const [accountCurrency, setAccountCurrency] = useState("");
  const [accountProvider, setAccountProvider] = useState<"manual" | "paypal" | "venmo" | "zelle">(
    "manual",
  );
  const [accountKind, setAccountKind] = useState<"cash" | "investment" | "debt" | "other">("cash");
  const [accountId, setAccountId] = useState("");
  const [importAccountId, setImportAccountId] = useState("");
  const [importCsv, setImportCsv] = useState<string | null>(null);
  const [importFileName, setImportFileName] = useState("");
  const [importProvider, setImportProvider] = useState<"paypal" | "venmo" | "zelle">("paypal");
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [budgetCategory, setBudgetCategory] = useState("");
  const [budgetLimit, setBudgetLimit] = useState("");
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [showBudgetForm, setShowBudgetForm] = useState(false);
  const [budgetDetail, setBudgetDetail] = useState<{
    budgetId?: string;
    category?: string;
    kind: "category" | "overages" | "planned" | "spent";
  } | null>(null);
  const detailBudget =
    budgetDetail?.kind === "category"
      ? budgetStatus.data?.find((status) => status.budget.id === budgetDetail.budgetId)?.budget
      : undefined;
  const budgetActivity = useInfiniteQuery({
    enabled: !!detailBudget?.id,
    queryKey: ["finance-budget-activity", budgetMonth, detailBudget?.id],
    queryFn: ({ pageParam }) =>
      api.listFinanceTransactions({ budgetId: detailBudget?.id, cursor: pageParam, limit: 50 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const showTransactionForm =
    section === "transactions" && canCreateManual && location.hash === "#finance-add-transaction";
  const closeTransactionForm = () =>
    navigate({ pathname: location.pathname, search: location.search, hash: "" }, { replace: true });
  const [scopeDialog, setScopeDialog] = useState<"spend" | "cash" | "investments" | null>(null);
  const [learnMerchant, setLearnMerchant] = useState(false);
  const [categorizing, setCategorizing] = useState<{
    category: string;
    possibleTransfer?: boolean;
    reviewId?: string;
    transaction: FinanceTransaction;
  } | null>(null);
  const transferFacts = useTransferFacts(
    categorizing?.possibleTransfer ? categorizing.transaction : undefined,
  );
  const [breakdownTransaction, setBreakdownTransaction] = useState<FinanceTransaction | null>(null);
  const [transactionPageSize, setTransactionPageSize] = useState(50);
  const [transactionCursor, setTransactionCursor] = useState<string | null>(null);
  const [transactionCursorHistory, setTransactionCursorHistory] = useState<Array<string | null>>(
    [],
  );
  const transactionFilterKey = JSON.stringify([
    exactSpending ? spendingReference : [transactionFilters, multi],
    transactionPageSize,
  ]);
  const [cursorFilterKey, setCursorFilterKey] = useState(transactionFilterKey);
  const currentTransactionCursor =
    cursorFilterKey === transactionFilterKey ? transactionCursor : null;
  useEffect(() => {
    if (cursorFilterKey === transactionFilterKey) return;
    setTransactionCursor(null);
    setTransactionCursorHistory([]);
    setCursorFilterKey(transactionFilterKey);
  }, [cursorFilterKey, transactionFilterKey]);
  const [transactionSort, setTransactionSort] = useState<{
    sortBy: FinanceTransactionQuery["sortBy"];
    sortDirection: FinanceTransactionQuery["sortDirection"];
  }>({ sortBy: "date", sortDirection: "desc" });
  const refresh = () =>
    queryClient.invalidateQueries({
      predicate: (query) =>
        String(query.queryKey[0]).startsWith("finance-") ||
        query.queryKey[0] === "agent-access-work-items",
    });
  const ordinaryTransactionList = useQuery({
    enabled: section === "transactions" && !exactSpending && !importTaskOnly,
    queryFn: ({ signal }) =>
      filteredPage(
        currentTransactionCursor,
        (cursor) =>
          api.listFinanceTransactions({
            ...transactionFilters,
            cursor: cursor ?? undefined,
            limit: transactionPageSize,
            sortBy: transactionSort.sortBy,
            sortDirection: transactionSort.sortDirection,
          }),
        multi
          ? (item) =>
              (!accountIds || accountIds.includes(item.accountId)) &&
              (!categoryIds || categoryIds.includes(item.categoryId ?? ""))
          : null,
        signal,
      ),
    queryKey: [
      "finance-transactions",
      currentTransactionCursor,
      transactionSort,
      transactionFilters,
      transactionPageSize,
      ...(multi ? [multi] : []),
    ],
  });
  const spendingTransactionQueryKey = [
    "finance-spending-transactions",
    spendingReference,
    transactionPageSize,
    currentTransactionCursor,
  ];
  const spendingTransactionList = useQuery({
    enabled: section === "transactions" && !importTaskOnly && spendingReference.status === "valid",
    queryKey: spendingTransactionQueryKey,
    queryFn: () => {
      if (spendingReference.status !== "valid") throw new Error("Invalid Spending reference");
      return api.listFinanceSpendingTransactions(
        spendingReference.filter,
        currentTransactionCursor ?? undefined,
        transactionPageSize,
      );
    },
    retry: false,
  });
  const transactionList = exactSpending ? spendingTransactionList : ordinaryTransactionList;
  const syncAccount = useFeedbackMutation({
    feedback: { action: "sync this bank account", safeToRetry: true },
    mutationFn: (id: string) => api.syncFinanceAccount(id),
    onSuccess: refresh,
  });
  const addAccount = useManualCreation(
    {
      kind: "account",
      input: {
        balance: balance ? Number(balance) : null,
        institution: institution.trim(),
        kind: accountKind,
        name: accountName.trim(),
        provider: accountProvider,
        currencyCode: accountCurrency || null,
      },
    },
    () => {
      setInstitution("");
      setAccountName("");
      setBalance("");
      setAccountProvider("manual");
      setAccountCurrency("");
      setAccountKind("cash");
      setShowAccountForm(false);
    },
    refresh,
  );
  const updateRecurring = useFeedbackMutation({
    feedback: { action: "update this recurring payment", safeToRetry: false, form: false },
    mutationFn: ({ id, ...input }: UpdateFinanceRecurringObligationInput & { id: string }) =>
      api.updateFinanceRecurringObligation(id, input),
    onSuccess: refresh,
    onError: refresh,
  });
  const updateIncomeStream = useFeedbackMutation({
    feedback: { action: "update this income stream", safeToRetry: false, form: false },
    mutationFn: ({ id, ...input }: UpdateFinanceIncomeStreamInput & { id: string }) =>
      api.updateFinanceIncomeStream(id, input),
    onSuccess: refresh,
    onError: refresh,
  });
  const resolveAlert = useFeedbackMutation({
    feedback: { action: "update this financial alert", safeToRetry: true, form: false },
    mutationFn: ({ id, action }: { action: "dismiss" | "resolve"; id: string }) =>
      api.resolveFinanceAlert(id, { action, rationale: null }),
    onSuccess: refresh,
  });
  const refreshInsights = useFeedbackMutation({
    feedback: { action: "refresh financial insights", safeToRetry: true, form: false },
    mutationFn: api.refreshFinanceInsights,
    onSuccess: refresh,
  });
  const addTransaction = useManualCreation(
    {
      kind: "transaction",
      input: {
        accountId,
        amount: Number(amount),
        category: category.trim() || null,
        categoryConfidence: null,
        direction: "expense",
        merchant: merchant.trim(),
        notes: null,
      },
    },
    () => {
      setMerchant("");
      setAmount("");
      setCategory("");
      closeTransactionForm();
    },
    refresh,
  );
  const addBudget = useMutation({
    retry: false,
    onMutate: () => toast.loading("Submitting budget change…"),
    mutationFn: () =>
      api.createFinanceBudget({
        category: budgetCategory.trim(),
        limit: Number(budgetLimit),
        month: budgetMonth,
      }),
    onError: (error, _variables, id) => {
      toast.error(
        classifyMutationError(error, { action: "save this budget", form: true, safeToRetry: false })
          .message,
        { ...(id === undefined ? {} : { id }), duration: Number.POSITIVE_INFINITY },
      );
    },
    onSuccess: async (result, _variables, id) => {
      if ("status" in result && result.status === "pending_review") {
        toast.message("Budget change needs approval", {
          id,
          description: "Your active budget has not changed.",
          duration: Number.POSITIVE_INFINITY,
          action: {
            label: "Review change",
            onClick: () =>
              navigate(`/finances/review?approval=${encodeURIComponent(result.review.id)}`),
          },
        });
        return;
      }
      if ("status" in result && result.status === "needs_input") {
        toast.message("Budget change needs more information", {
          id,
          duration: Number.POSITIVE_INFINITY,
          action: {
            label: "Answer question",
            onClick: () =>
              navigate(`/finances/review?question=${encodeURIComponent(result.question.id)}`),
          },
        });
        return;
      }
      setBudgetCategory("");
      setBudgetLimit("");
      setShowBudgetForm(false);
      toast.success("Budget saved", { id });
      try {
        await refresh();
      } catch {
        toast.error(
          "Budget saved, but the view could not refresh. Reload to see the latest budget.",
          { id },
        );
      }
    },
  });
  const budgetFeedback = useMemo(
    () =>
      addBudget.isError
        ? {
            ...classifyMutationError(addBudget.error, {
              action: "save this budget",
              form: true,
              safeToRetry: false,
            }),
            // Keep field corrections while the discrete result is announced only by Sonner.
            persistent: false,
          }
        : null,
    [addBudget.error, addBudget.isError],
  );
  const selection = useRef(0);
  const [previewFile, setPreviewFile] = useState(0);
  const importPreview = useQuery({
    gcTime: 0,
    queryKey: ["finance-import-preview", importAccountId, importProvider, previewFile],
    enabled: !!importAccountId && !!importCsv && importOpen,
    retry: false,
    queryFn: () =>
      api.previewFinanceImport({
        accountId: importAccountId,
        provider: importProvider,
        csv: importCsv ?? "",
      }),
  });
  const importHistory = useMutation({
    onMutate: () => toast.loading("Importing transactions…"),
    retry: false,
    onError: (_error, _variables, id) => {
      toast.error(
        "Couldn’t confirm the import. Check the account and preview the file again.",
        id === undefined ? {} : { id },
      );
      setPreviewFile((current) => current + 1);
    },
    mutationFn: () =>
      api.importFinanceCsv({
        accountId: importAccountId,
        csv: importCsv as string,
        previewRevision: importPreview.data?.revision,
        provider: importProvider,
      }),
    onSuccess: async (data, _variables, id) => {
      toast.success(
        `Imported ${data.imported} ${data.imported === 1 ? "transaction" : "transactions"}. Skipped ${data.skipped}.${importPreview.data?.directionRepairs ? " Restored transfer directions." : ""}`,
        { id },
      );
      setImportCsv(null);
      setImportFileName("");
      await refresh();
    },
  });
  const categorize = useFeedbackMutation({
    feedback: {
      action: "save this category",
      pending: "Saving category…",
      form: true,
      safeToRetry: true,
    },
    retry: false,
    resultFeedback: (outcome) =>
      "status" in outcome && outcome.status !== "applied"
        ? {
            resolved: false,
            message:
              outcome.status === "pending_review"
                ? "Category submitted for review"
                : "More information is needed to change this category.",
          }
        : { resolved: true, message: "Category updated" },
    mutationFn: ({ transaction, value }: { transaction: FinanceTransaction; value: string }) =>
      api.updateFinanceTransaction(transaction.id, {
        category: value,
        expectedEditRevision: transaction.editRevision,
        expectedTransactionUpdatedAt: transaction.updatedAt,
      }),
    onSuccess: refresh,
  });
  const rulePreview = useRulePreview(
    learnMerchant && !!categorizing?.reviewId,
    categorizing?.transaction,
    categories.data?.find(
      (item) => item.name.toLowerCase() === categorizing?.category.trim().toLowerCase(),
    )?.name,
  );
  const resolveReview = useFeedbackMutation({
    feedback: {
      action: "save this transaction review",
      pending: "Saving review…",
      form: true,
      safeToRetry: true,
    },
    retry: false,
    onError: rulePreview.onConflict,
    mutationFn: ({
      action,
      categoryId,
      expectedEditRevision,
      expectedTransactionUpdatedAt,
      id,
      learnMerchant,
      rulePreviewRevision,
      nonTransferDirection,
      rationale,
    }: {
      action: "approve" | "confirm_transfer" | "defer" | "recategorize";
      categoryId?: string;
      expectedEditRevision?: string | undefined;
      expectedTransactionUpdatedAt?: string;
      id: string;
      learnMerchant?: "always" | "never" | "suggest";
      rulePreviewRevision?: string | undefined;
      nonTransferDirection?: "expense" | "income";
      rationale?: string;
    }) =>
      api.resolveFinanceReview(id, {
        action,
        categoryId,
        expectedEditRevision,
        expectedTransactionUpdatedAt,
        learnMerchant: learnMerchant ?? "suggest",
        rulePreviewRevision,
        ...(nonTransferDirection ? { nonTransferDirection } : {}),
        rationale: rationale ?? null,
      }),
    onSuccess: refresh,
  });
  const categoryConflict = useTransactionConflict(
    categorizing?.transaction,
    categorizing?.reviewId ? resolveReview : categorize,
    categories.data ?? [],
    categorizing?.category ?? "",
    (latest, keepDraft) => {
      setCategorizing((current) =>
        current && current.transaction.id === latest.id
          ? {
              ...current,
              category: keepDraft ? current.category : (latest.category ?? ""),
              transaction: latest,
            }
          : current,
      );
      if (!keepDraft) setLearnMerchant(false);
    },
  );
  const resetCategory = categorize.reset;
  const openCategorize = useCallback(
    (item: FinanceTransaction) => {
      resetCategory();
      setLearnMerchant(false);
      setCategorizing({
        category: item.category ?? "",
        transaction: item,
      });
    },
    [resetCategory],
  );
  const sortTransactions = useCallback((sortBy: FinanceTransactionQuery["sortBy"]) => {
    setTransactionSort((current) => ({
      sortBy,
      sortDirection: current.sortBy === sortBy && current.sortDirection === "desc" ? "asc" : "desc",
    }));
    setTransactionCursor(null);
    setTransactionCursorHistory([]);
  }, []);
  const nextTransactionPage = useCallback(() => {
    const nextCursor = transactionList.data?.nextCursor;
    if (!nextCursor) return;
    setTransactionCursorHistory((current) => [...current, transactionCursor]);
    setTransactionCursor(nextCursor);
  }, [transactionCursor, transactionList.data?.nextCursor]);
  const previousTransactionPage = useCallback(() => {
    const previousCursor = transactionCursorHistory.at(-1) ?? null;
    setTransactionCursorHistory((current) => current.slice(0, -1));
    setTransactionCursor(previousCursor);
  }, [transactionCursorHistory]);
  if (overview.isPending) return <FinancePageSkeleton />;
  if (overview.isError && !overview.data)
    return (
      <InlineError
        error={overview.error}
        title="Couldn’t load your finances."
        retry={() => overview.refetch()}
      />
    );
  if (!overview.data) return <FinancePageSkeleton />;
  const finance = overview.data;
  const accountChoices = byDisplayName(finance.accounts, (account) => account.name);
  const limits = budgetStatus.data?.length
    ? budgetStatus.data.map((status) => status.budget)
    : finance.budgets;
  const budgetHasPlan = limits.length > 0;
  const selectedAccounts = (scope: "spend" | "cash" | "investments") =>
    selectedFinanceAccounts(finance.accounts, scope, accountPreferences.data?.preferences);
  const spentThisMonth = hasCustomSpendScope
    ? (scopedSpending.data?.spendingThisMonth ?? 0)
    : finance.spendingThisMonth;
  const scopedBalance = (scope: "cash" | "investments") =>
    finance.accounts
      .filter((account) => selectedAccounts(scope).includes(account.id))
      .reduce((sum, account) => sum + (account.balance ?? 0), 0);
  const visibleTransactions =
    section === "transactions"
      ? finance.transactions
      : reviewOnly
        ? finance.transactions.filter((item) => item.needsReview)
        : finance.transactions;
  const importDialog = (
    <ImportDialog
      open={canImport && importOpen}
      onOpenChange={(open) => {
        if (importHistory.isPending) return;
        setImportOpen(open);
        if (!open && transactionParams.has("import")) {
          const next = new URLSearchParams(location.search);
          next.delete("import");
          navigate({ pathname: location.pathname, search: next.toString() }, { replace: true });
        }
      }}
    >
      <ImportContent>
        <ImportHeader>
          <ImportTitle>Import transactions</ImportTitle>
          <ImportDescription>
            Upload a CSV exported from PayPal, Venmo, or Zelle. Duplicate rows are skipped.
          </ImportDescription>
        </ImportHeader>
        <ImportBody>
          <ShadcnFieldGroup>
            <ShadcnField>
              <ShadcnFieldLabel htmlFor="finance-import-account">
                Destination account
              </ShadcnFieldLabel>
              <ShadcnNativeSelect
                id="finance-import-account"
                onChange={(event) => setImportAccountId(event.target.value)}
                value={importAccountId}
              >
                <NativeSelectOption value="">Select account</NativeSelectOption>
                {accountChoices
                  .filter((item) => item.provider === importProvider)
                  .map((item) => (
                    <NativeSelectOption key={item.id} value={item.id}>
                      {item.name}
                    </NativeSelectOption>
                  ))}
              </ShadcnNativeSelect>
            </ShadcnField>
            <ShadcnField>
              <ShadcnFieldLabel htmlFor="finance-import-provider">Export provider</ShadcnFieldLabel>
              <ShadcnNativeSelect
                id="finance-import-provider"
                onChange={(event) => {
                  setImportProvider(event.target.value as "paypal" | "venmo" | "zelle");
                  setImportAccountId("");
                }}
                value={importProvider}
              >
                <NativeSelectOption value="paypal">PayPal</NativeSelectOption>
                <NativeSelectOption value="venmo">Venmo</NativeSelectOption>
                <NativeSelectOption value="zelle">Zelle</NativeSelectOption>
              </ShadcnNativeSelect>
            </ShadcnField>
            <ShadcnField>
              <ShadcnFieldLabel htmlFor="finance-import-file">CSV export</ShadcnFieldLabel>
              <ShadcnInput
                accept="text/csv,.csv"
                id="finance-import-file"
                disabled={importHistory.isPending}
                onChange={async (event) => {
                  const request = ++selection.current;
                  setImportCsv(null);
                  setImportFileName("");
                  const file = event.currentTarget.files?.[0];
                  if (!file) return;
                  let contents: string;
                  try {
                    contents = await file.text();
                  } catch {
                    if (request === selection.current)
                      toast.error("Couldn’t read that file. Choose it again.");
                    return;
                  }
                  if (request !== selection.current) return;
                  setImportCsv(contents);
                  setPreviewFile((current) => current + 1);
                  setImportFileName(file.name);
                }}
                type="file"
              />
              {importFileName ? (
                <ShadcnFieldDescription>{importFileName}</ShadcnFieldDescription>
              ) : null}
            </ShadcnField>
            {importCsv && importAccountId && importPreview.data && (
              <ShadcnFieldDescription>
                {importPreview.data.importable} new · {importPreview.data.duplicates} duplicates ·{" "}
                {importPreview.data.unsupported} unsupported · {importPreview.data.ambiguous}{" "}
                possible overlaps skipped
                {!!importPreview.data.directionRepairs &&
                  ` · Restore the signed direction of ${importPreview.data.directionRepairs} existing transfers from this export`}
              </ShadcnFieldDescription>
            )}
            {importCsv && importAccountId && importPreview.isError && (
              <ShadcnFieldDescription>
                Choose a readable export from the selected provider.
              </ShadcnFieldDescription>
            )}
            <ShadcnButton
              disabled={
                importHistory.isPending ||
                !importAccountId ||
                !importCsv ||
                (!importPreview.data?.importable && !importPreview.data?.directionRepairs) ||
                importPreview.isFetching ||
                importPreview.isError
              }
              onClick={() => importHistory.mutate()}
            >
              {importHistory.isPending ? "Importing" : "Import CSV"}
            </ShadcnButton>

            {!importAccountId || !importCsv ? (
              <p className="text-sm text-muted-foreground">
                Choose an account and a CSV file to import.
              </p>
            ) : null}
          </ShadcnFieldGroup>
        </ImportBody>
      </ImportContent>
    </ImportDialog>
  );
  if (importTaskOnly) {
    if (workspace.isPending)
      return <ContentSkeleton label="Loading manual import availability…" rows={3} />;
    if (workspace.isError)
      return (
        <InlineError
          error={workspace.error}
          title="Couldn’t check manual import availability."
          retry={() => workspace.reload()}
        />
      );
    if (workspace.manualCreationVisible === undefined)
      return <p>Manual import availability has not been confirmed.</p>;
    if (!canImport)
      return (
        <p>
          Manual import is hidden.{" "}
          <Link to="/settings?section=finances">Review manual tools in Finance settings</Link>.
        </p>
      );
    return (
      <>
        {importDialog}
        {!importOpen ? (
          <ShadcnButton onClick={() => setImportOpen(true)}>Import transactions</ShadcnButton>
        ) : null}
      </>
    );
  }
  return (
    <div
      className={`wide-page flex w-full max-w-6xl flex-col gap-5 pb-8${section === "budgets" ? " wide-page--compact" : ""}`}
    >
      {overview.isError ? (
        <InlineError
          error={overview.error}
          title="Couldn’t refresh your finances."
          stale
          retry={() => overview.refetch()}
        />
      ) : null}
      {incomeStreams.isError && ["cashflow", "profile", "overview"].includes(section) ? (
        <InlineError
          error={incomeStreams.error}
          title="Couldn’t load income streams."
          stale={Boolean(incomeStreams.data)}
          retry={() => incomeStreams.refetch()}
        />
      ) : null}
      {recurring.isError && ["cashflow", "subscriptions", "overview"].includes(section) ? (
        <InlineError
          error={recurring.error}
          title="Couldn’t load recurring payments."
          stale={Boolean(recurring.data)}
          retry={() => recurring.refetch()}
        />
      ) : null}
      {alerts.isError && ["cashflow", "overview"].includes(section) ? (
        <InlineError
          error={alerts.error}
          title="Couldn’t load financial alerts."
          stale={Boolean(alerts.data)}
          retry={() => alerts.refetch()}
        />
      ) : null}
      {forecast.isError && ["cashflow", "overview"].includes(section) ? (
        <InlineError
          error={forecast.error}
          title="Couldn’t load cash-flow forecast."
          stale={Boolean(forecast.data)}
          retry={() => forecast.refetch()}
        />
      ) : null}
      {budgetStatus.isError && section === "budgets" ? (
        <InlineError
          error={budgetStatus.error}
          title="Couldn’t load budget status."
          stale={Boolean(budgetStatus.data)}
          retry={() => budgetStatus.refetch()}
        />
      ) : null}
      {budgetPace.isError && ["overview"].includes(section) ? (
        <InlineError
          error={budgetPace.error}
          title="Couldn’t load budget pace."
          stale={Boolean(budgetPace.data)}
          retry={() => budgetPace.refetch()}
        />
      ) : null}
      {categories.isError ? (
        <InlineError
          error={categories.error}
          title="Couldn’t load categories."
          stale={Boolean(categories.data)}
          retry={() => categories.refetch()}
        />
      ) : null}
      {reviewQueue.isError && section === "review" ? (
        <InlineError
          error={reviewQueue.error}
          title="Couldn’t load transaction review queue."
          stale={Boolean(reviewQueue.data)}
          retry={() => reviewQueue.refetch()}
        />
      ) : null}
      {transactionList.isError && section === "transactions" ? (
        <InlineError
          error={transactionList.error}
          title="Couldn’t load transactions."
          stale={Boolean(transactionList.data)}
          retry={() => transactionList.refetch()}
        />
      ) : null}
      {wealth.isError && ["overview", "budgets"].includes(section) ? (
        <InlineError
          error={wealth.error}
          title="Couldn’t load wealth summary."
          stale={Boolean(wealth.data)}
          retry={() => wealth.refetch()}
        />
      ) : null}
      {scopedSpending.isError && section === "overview" ? (
        <InlineError
          error={scopedSpending.error}
          title="Couldn’t load account spending."
          stale={Boolean(scopedSpending.data)}
          retry={() => scopedSpending.refetch()}
        />
      ) : null}
      {section === "accounts" ? <MutationFeedback feedback={syncAccount.feedback} /> : null}
      {section === "cashflow" || section === "subscriptions" ? (
        <MutationFeedback feedback={updateRecurring.feedback} />
      ) : null}
      {section === "cashflow" ? <MutationFeedback feedback={updateIncomeStream.feedback} /> : null}
      {section === "cashflow" ? <MutationFeedback feedback={resolveAlert.feedback} /> : null}
      {section === "cashflow" ? <MutationFeedback feedback={refreshInsights.feedback} /> : null}
      {section === "review" && !categorizing ? (
        <MutationFeedback feedback={resolveReview.feedback} />
      ) : null}
      {section === "imports" ? (
        <WorkspaceHeaderControls label="Import controls">
          <ShadcnButton asChild size="icon" variant="ghost" title="Transactions">
            <Link to="/finances/transactions" aria-label="Transactions">
              <ReceiptIcon />
            </Link>
          </ShadcnButton>
        </WorkspaceHeaderControls>
      ) : null}
      {section === "transactions" && !exactSpending ? (
        <FinanceTransactionControls
          onImport={() => {
            if (canImport) setImportOpen(true);
          }}
          onAddCategory={() => setCategoryOpen(true)}
          accounts={finance.accounts}
          sort={`${transactionSort.sortBy}:${transactionSort.sortDirection}`}
          onSort={(value) => {
            const [sortBy, sortDirection] = value.split(":");
            setTransactionSort({
              sortBy: sortBy as FinanceTransactionQuery["sortBy"],
              sortDirection: sortDirection as FinanceTransactionQuery["sortDirection"],
            });
            setTransactionCursor(null);
            setTransactionCursorHistory([]);
          }}
          categories={categories.data ?? []}
        />
      ) : null}
      {section === "transactions" && exactSpending ? (
        <section
          aria-label="Spending source view"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <h2 className="font-medium">Spending source transactions</h2>
            {spendingReference.status === "invalid" ? (
              <p>This Spending link is invalid. Open Spending to choose the source again.</p>
            ) : transactionList.isError ? (
              <p>This Spending view could not be confirmed. Open Spending to refresh its source.</p>
            ) : spendingTransactionList.data ? (
              <p>
                {formatMoney(spendingTransactionList.data.netCents / 100)} Spending contribution ·{" "}
                {spendingTransactionList.data.totalTransactions} source transactions. Transaction
                amounts show the full native records.
              </p>
            ) : null}
          </div>
          <div className="flex gap-2">
            {spendingRecoveryHref ? (
              <ShadcnButton asChild variant="outline" size="sm">
                <Link to={spendingRecoveryHref}>Open Spending</Link>
              </ShadcnButton>
            ) : (
              <p>
                This selection cannot safely return to Spending. View the ledger to choose another
                source.
              </p>
            )}
            <ShadcnButton
              variant="ghost"
              size="sm"
              onClick={() => {
                const next = new URLSearchParams(location.search);
                next.delete("spending");
                navigate({ pathname: location.pathname, search: next.toString() });
              }}
            >
              View ledger
            </ShadcnButton>
          </div>
        </section>
      ) : null}
      {canCreateManual && categoryOpen ? (
        <FinanceCategoryDialog onClose={() => setCategoryOpen(false)} />
      ) : null}
      {section === "transactions" && !exactSpending && linkedTransactionId ? (
        <FinanceLinkedTransaction
          id={linkedTransactionId}
          categories={categories.data ?? []}
          categoryReadState={
            categories.isPending ? "loading" : categories.isError ? "unavailable" : "ready"
          }
          onBreakdown={setBreakdownTransaction}
          onCategorize={openCategorize}
        />
      ) : null}
      {section === "budgets" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FinanceMonthNavigator
            month={budgetMonth}
            onNext={() => setBudgetMonth((value) => addMonths(value, 1))}
            onPrevious={() => setBudgetMonth((value) => addMonths(value, -1))}
          />
          <div className="flex items-center gap-2">
            <FinanceExportMenu />
            <ShadcnButton
              onClick={() => setShowBudgetForm(true)}
              size="sm"
              variant={budgetHasPlan ? "outline" : "default"}
            >
              {budgetHasPlan ? "Edit budget" : "Set a budget"}
            </ShadcnButton>
          </div>
        </div>
      ) : null}
      {section === "cashflow" &&
      ![alerts, forecast, recurring, incomeStreams].some(
        (query) => query.isError && query.data === undefined,
      ) ? (
        <div className="grid gap-6">
          <CashflowPanel
            alerts={alerts.data ?? []}
            forecast={forecast.data}
            incomeStreams={incomeStreams.data ?? []}
            onRefresh={() => refreshInsights.mutate()}
            onResolveAlert={(id, action) => resolveAlert.mutate({ action, id })}
            onUpdateIncome={(id, status, expectedRevision) =>
              updateIncomeStream.mutate({ id, status, expectedRevision })
            }
            onUpdateRecurring={(id, status, expectedRevision) =>
              updateRecurring.mutate({ id, status, expectedRevision })
            }
            recurring={recurring.data ?? []}
          />
          <FinanceReimbursementList />
        </div>
      ) : null}
      {section === "subscriptions" && !(recurring.isError && !recurring.data) ? (
        <SubscriptionsPanel
          items={(recurring.data ?? []).filter((item) => item.kind === "subscription")}
          onUpdate={(id, status, expectedRevision) =>
            updateRecurring.mutate({ id, status, expectedRevision })
          }
        />
      ) : null}
      {section === "overview" && wealth.data ? (
        <FinanceCurrentPosition
          cash={
            finance.accounts.some((account) => account.kind === "cash")
              ? scopedBalance("cash")
              : wealth.data.cash
          }
          onConfigureCash={() => setScopeDialog("cash")}
          onConfigureSpend={() => setScopeDialog("spend")}
          reviewCount={finance.reviewCount}
          spentThisMonth={spentThisMonth}
          wealth={wealth.data}
        />
      ) : null}
      {section === "overview" && financeStatus.data ? (
        <FinanceAtAGlance status={financeStatus.data} />
      ) : null}
      {section === "overview" && playbook.isError ? (
        <InlineError
          error={playbook.error}
          retry={() => playbook.refetch()}
          stale={playbook.data !== undefined}
        />
      ) : null}
      {section === "overview" ? <FinancePlaybookCard data={playbook.data} /> : null}
      {section === "overview" ? (
        <BudgetPaceGraph
          data={budgetPace.data}
          onPeriodChange={setBudgetPacePeriod}
          period={budgetPacePeriod}
        />
      ) : null}
      {section === "overview" && ledgerHealth.isError ? (
        <InlineError
          error={ledgerHealth.error}
          title="Couldn’t load account health."
          retry={() => ledgerHealth.refetch()}
          stale={Boolean(ledgerHealth.data)}
        />
      ) : null}
      {section === "overview" && ledgerHealth.data ? (
        <FinanceLedgerHealthDisclosure health={ledgerHealth.data} />
      ) : null}
      {section === "transactions" ? (
        <FinanceTransactionChecks
          health={ledgerHealth.data}
          error={ledgerHealth.isError}
          retry={() => void ledgerHealth.refetch()}
        />
      ) : null}
      {section === "review" && !location.pathname.endsWith("/legacy") ? (
        <FinanceAgentReviewQueue />
      ) : null}
      <section
        className={
          section === "budgets" ||
          section === "transactions" ||
          section === "health" ||
          section === "imports"
            ? "grid gap-6"
            : "grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]"
        }
        hidden={section === "overview" || section === "cashflow" || section === "subscriptions"}
      >
        <div className="flex min-w-0 flex-col gap-6">
          <TransactionSurface section={section}>
            {section === "review" ? (
              <ShadcnCardHeader>
                <ShadcnCardTitle>Review queue</ShadcnCardTitle>
                <ShadcnCardDescription>
                  Review only the categories the system cannot safely infer.
                </ShadcnCardDescription>
                <ShadcnCardAction>
                  <ShadcnButton
                    onClick={() => setReviewOnly((value) => !value)}
                    size="sm"
                    variant="outline"
                  >
                    {reviewOnly ? "View all" : "Review queue"}
                  </ShadcnButton>
                </ShadcnCardAction>
              </ShadcnCardHeader>
            ) : null}
            <div className={section === "review" ? "px-4 pb-4" : "min-w-0"}>
              {section === "transactions" &&
              exactSpending &&
              (spendingReference.status === "invalid" ||
                transactionList.isError) ? null : section === "transactions" &&
                exactSpending &&
                spendingTransactionList.data?.items.length === 0 ? (
                <MaterialEmpty
                  icon={<CircleCheckIcon />}
                  title="No source transactions in this Spending view"
                >
                  Open Spending to choose another period or group.
                </MaterialEmpty>
              ) : section === "transactions" ? (
                <FinanceTransactionsTable
                  key={JSON.stringify([
                    transactionFilterKey,
                    currentTransactionCursor,
                    transactionSort,
                  ])}
                  accounts={finance.accounts}
                  categories={categories.data ?? []}
                  categoryReadState={
                    categories.isPending ? "loading" : categories.isError ? "unavailable" : "ready"
                  }
                  selectionDisabled={
                    transactionList.isFetching || transactionList.isError || categories.isError
                  }
                  pageIndex={transactionCursorHistory.length}
                  pageSize={transactionPageSize}
                  onPageSizeChange={setTransactionPageSize}
                  hasSearch={!exactSpending && !!(transactionFilters.search || multi)}
                  hasPreviousPage={transactionCursorHistory.length > 0}
                  isCategorizing={categorize.isPending}
                  isLoading={transactionList.isPending}
                  nextCursor={transactionList.data?.nextCursor ?? null}
                  onBreakdown={setBreakdownTransaction}
                  onCategorize={openCategorize}
                  onNextPage={nextTransactionPage}
                  onPreviousPage={previousTransactionPage}
                  reloadQueryKey={exactSpending ? spendingTransactionQueryKey : undefined}
                  onSort={exactSpending ? undefined : sortTransactions}
                  sort={transactionSort}
                  transactions={transactionList.data?.items ?? []}
                />
              ) : section === "review" && reviewQueue.data && reviewQueue.data.length > 0 ? (
                <FinanceReviewItems
                  cases={reviewQueue.data}
                  isPending={resolveReview.isPending}
                  onApprove={(review) =>
                    resolveReview.mutate({
                      action: "approve",
                      expectedEditRevision: review.transaction.editRevision,
                      expectedTransactionUpdatedAt: review.transaction.updatedAt,
                      id: review.id,
                    })
                  }
                  onCategorize={(review) => {
                    resolveReview.reset();
                    setLearnMerchant(false);
                    setCategorizing({
                      category:
                        review.reason === "possible_transfer"
                          ? ""
                          : (review.transaction.category ?? ""),
                      possibleTransfer: review.reason === "possible_transfer",
                      reviewId: review.id,
                      transaction: review.transaction,
                    });
                  }}
                  onConfirmTransfer={(review) =>
                    resolveReview.mutate({
                      action: "confirm_transfer",
                      expectedEditRevision: review.transaction.editRevision,
                      expectedTransactionUpdatedAt: review.transaction.updatedAt,
                      id: review.id,
                    })
                  }
                  onDefer={(id) => resolveReview.mutate({ action: "defer", id })}
                />
              ) : section === "review" && linkedReviewId !== undefined ? (
                reviewQueue.isPending ? (
                  <ContentSkeleton label="Loading requested review…" rows={3} />
                ) : reviewQueue.error ? null : (
                  <MaterialEmpty icon={<CircleCheckIcon />} title="Requested review unavailable">
                    This item may have been resolved or may not belong to this account.
                  </MaterialEmpty>
                )
              ) : visibleTransactions.length === 0 ? (
                <MaterialEmpty
                  icon={<CircleCheckIcon />}
                  title={reviewOnly ? "Everything is categorized" : "No transactions yet"}
                >
                  Add one manually now; connected providers will populate this list after sync.
                </MaterialEmpty>
              ) : (
                <ShadcnItemGroup>
                  {visibleTransactions.map((item) => (
                    <ShadcnItem key={item.id} variant="outline">
                      <ShadcnItemContent>
                        <ShadcnItemTitle>{item.merchant}</ShadcnItemTitle>
                        <ShadcnItemDescription>
                          {item.rawMerchant && item.rawMerchant !== item.merchant
                            ? `${item.rawMerchant} · `
                            : ""}
                          {item.date} · {item.category ?? "Uncategorized"}
                          {item.categoryConfidence !== null
                            ? ` · ${Math.round(item.categoryConfidence * 100)}% confidence`
                            : ""}
                        </ShadcnItemDescription>
                      </ShadcnItemContent>
                      <ShadcnItemActions>
                        <span className="text-sm font-medium">
                          {formatAccountMoney(item.amount, item.currencyCode)}
                        </span>
                        {item.needsReview ? (
                          <ShadcnButton
                            disabled={categorize.isPending}
                            onClick={() => openCategorize(item)}
                            size="sm"
                            variant="outline"
                          >
                            Categorize
                          </ShadcnButton>
                        ) : null}
                      </ShadcnItemActions>
                    </ShadcnItem>
                  ))}
                </ShadcnItemGroup>
              )}
            </div>
          </TransactionSurface>
          <section aria-label={`${formatMonth(budgetMonth)} budget`} hidden={section !== "budgets"}>
            <FinanceBudgetBucketManager categories={categories.data ?? []} month={budgetMonth} />
            <FinanceBudgetSummary
              budgets={limits}
              month={budgetMonth}
              onOpenDetail={setBudgetDetail}
              statuses={budgetStatus.data}
            />
            {wealth.data && budgetMonth === currentMonth ? (
              <FinanceBudgetContext wealth={wealth.data} />
            ) : null}
            {limits.length === 0 ? (
              <MaterialEmpty
                icon={<CircleHelpIcon />}
                title={`No budget for ${formatMonth(budgetMonth)}`}
              >
                {budgetMonth > currentMonth
                  ? "This future month has not been planned yet. Set a budget now or come back when you are ready."
                  : "No category limits were set for this month. You can still inspect raw transactions or create a plan."}
                <div className="mt-4">
                  <ShadcnButton onClick={() => setShowBudgetForm(true)}>
                    Set a budget for {formatMonth(budgetMonth)}
                  </ShadcnButton>
                </div>
              </MaterialEmpty>
            ) : (
              <ShadcnItemGroup className="gap-3">
                {limits.map((item) => (
                  <ShadcnItem key={item.id} variant="outline">
                    <ShadcnItemContent>
                      <ShadcnButton
                        className="h-auto justify-start p-0 text-left text-base font-medium"
                        onClick={() =>
                          setBudgetDetail({
                            budgetId: item.id,
                            category: item.category,
                            kind: "category",
                          })
                        }
                        variant="ghost"
                      >
                        {transactionCategoryLabel(
                          budgetStatus.data?.find((status) => status.budget.id === item.id)
                            ?.evidence?.categoryLabel ?? item.category,
                        )}
                      </ShadcnButton>
                      <ShadcnItemDescription>
                        <BudgetProgress
                          budget={item}
                          status={budgetStatus.data?.find((status) => status.budget.id === item.id)}
                        />
                      </ShadcnItemDescription>
                    </ShadcnItemContent>
                    <ShadcnItemActions className="shrink-0 text-right text-sm">
                      <span className="block font-medium">{formatMoney(item.limit)}</span>
                      <span className="text-muted-foreground">monthly limit</span>
                    </ShadcnItemActions>
                  </ShadcnItem>
                ))}
              </ShadcnItemGroup>
            )}
          </section>
          {importDialog}
        </div>
        <div className="flex flex-col gap-6">
          <ShadcnCard hidden={section !== "accounts"}>
            <ShadcnCardHeader>
              <ShadcnCardTitle>Accounts</ShadcnCardTitle>
              <ShadcnCardDescription>
                Plaid securely links bank accounts. Venmo and Zelle do not provide a supported
                consumer-history API, so they are tracked by imports or manual entries.
              </ShadcnCardDescription>
              <ShadcnCardAction>
                <div className="flex items-center gap-2">
                  {canImport ? (
                    <ShadcnButton asChild size="sm" variant="ghost">
                      <Link to="/finances/imports">Import history</Link>
                    </ShadcnButton>
                  ) : null}
                  {canCreateManual ? (
                    <ShadcnButton
                      onClick={() => {
                        if (canCreateManual) setShowAccountForm(true);
                      }}
                      size="sm"
                      variant="outline"
                    >
                      Track account
                    </ShadcnButton>
                  ) : null}
                  <PlaidConnectButton onConnected={refresh} />
                </div>
              </ShadcnCardAction>
            </ShadcnCardHeader>
            <ShadcnCardContent>
              {finance.accounts.length === 0 ? (
                <p className="text-sm text-muted-foreground">No accounts added.</p>
              ) : (
                <ShadcnItemGroup>
                  {accountChoices.map((item) => (
                    <ShadcnItem id={`account-${item.id}`} key={item.id} variant="outline">
                      <ShadcnItemContent>
                        <ShadcnItemTitle>{item.name}</ShadcnItemTitle>
                        <ShadcnItemDescription>
                          {item.institution} · {accountKindLabel(item.kind)} · {item.provider}
                        </ShadcnItemDescription>
                      </ShadcnItemContent>
                      <ShadcnItemActions>
                        {financeAccountBalance(item)}
                        {item.provider === "plaid" ? (
                          <ShadcnButton
                            disabled={syncAccount.isPending}
                            onClick={() => syncAccount.mutate(item.id)}
                            size="sm"
                            variant="outline"
                          >
                            Sync
                          </ShadcnButton>
                        ) : null}
                      </ShadcnItemActions>
                    </ShadcnItem>
                  ))}
                </ShadcnItemGroup>
              )}
            </ShadcnCardContent>
          </ShadcnCard>
          <ShadcnCard hidden={section !== "accounts" || !showAccountForm || !canCreateManual}>
            <ShadcnCardHeader>
              <ShadcnCardTitle>Track an account</ShadcnCardTitle>
              <ShadcnCardDescription>
                Cash, Venmo, Zelle, PayPal exports, or an account before Plaid is configured.
              </ShadcnCardDescription>
            </ShadcnCardHeader>
            <ShadcnCardContent>
              <FeedbackForm
                feedback={addAccount.feedback}
                onSubmit={(event) => {
                  event.preventDefault();
                  addAccount.submit();
                }}
              >
                <fieldset disabled={addAccount.isPending} className="min-w-0">
                  <ShadcnFieldGroup>
                    <FinanceTextField
                      id="finance-institution"
                      label="Institution"
                      onChange={setInstitution}
                      value={institution}
                    />
                    <FinanceTextField
                      id="finance-account"
                      label="Account name"
                      onChange={setAccountName}
                      value={accountName}
                    />
                    <ShadcnField>
                      <ShadcnFieldLabel htmlFor="finance-provider">Source</ShadcnFieldLabel>
                      <ShadcnNativeSelect
                        id="finance-provider"
                        name="provider"
                        onChange={(event) =>
                          setAccountProvider(
                            event.target.value as "manual" | "paypal" | "venmo" | "zelle",
                          )
                        }
                        value={accountProvider}
                      >
                        <NativeSelectOption value="manual">Manual or cash</NativeSelectOption>
                        <NativeSelectOption value="paypal">PayPal manual</NativeSelectOption>
                        <NativeSelectOption value="venmo">Venmo manual</NativeSelectOption>
                        <NativeSelectOption value="zelle">Zelle manual</NativeSelectOption>
                      </ShadcnNativeSelect>
                    </ShadcnField>
                    <ShadcnField>
                      <ShadcnFieldLabel htmlFor="finance-account-kind">
                        Account type
                      </ShadcnFieldLabel>
                      <ShadcnNativeSelect
                        id="finance-account-kind"
                        name="kind"
                        onChange={(event) =>
                          setAccountKind(
                            event.target.value as "cash" | "investment" | "debt" | "other",
                          )
                        }
                        value={accountKind}
                      >
                        <NativeSelectOption value="cash">Cash or checking</NativeSelectOption>
                        <NativeSelectOption value="investment">Investment</NativeSelectOption>
                        <NativeSelectOption value="debt">Debt or credit</NativeSelectOption>
                        <NativeSelectOption value="other">Other asset</NativeSelectOption>
                      </ShadcnNativeSelect>
                    </ShadcnField>
                    <ShadcnField>
                      <ShadcnFieldLabel htmlFor="finance-account-currency">
                        Currency code
                      </ShadcnFieldLabel>
                      <ShadcnInput
                        id="finance-account-currency"
                        name="currencyCode"
                        value={accountCurrency}
                        maxLength={3}
                        pattern="[A-Z]{3}"
                        placeholder="Optional"
                        onChange={(event) => setAccountCurrency(event.target.value.toUpperCase())}
                      />
                    </ShadcnField>
                    <FinanceTextField
                      id="finance-balance"
                      currencyCode={accountCurrency || null}
                      inputMode="decimal"
                      label="Current balance"
                      onChange={setBalance}
                      value={balance}
                    />
                    {addAccount.previous}
                    <ShadcnButton disabled={addAccount.isPending} type="submit">
                      {addAccount.label}
                    </ShadcnButton>
                  </ShadcnFieldGroup>
                </fieldset>
              </FeedbackForm>
            </ShadcnCardContent>
          </ShadcnCard>
          <ResponsiveDialog
            open={showTransactionForm}
            onOpenChange={(open) => {
              if (!open && !addTransaction.isPending) closeTransactionForm();
            }}
          >
            <ResponsiveDialogContent
              data-finance-dialog
              data-finance-size="wide"
              aria-describedby={undefined}
            >
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>Add a transaction</ResponsiveDialogTitle>
              </ResponsiveDialogHeader>
              <ResponsiveDialogBody>
                <div className="min-w-0">
                  <FeedbackForm
                    feedback={addTransaction.feedback}
                    onSubmit={(event) => {
                      event.preventDefault();
                      addTransaction.submit();
                    }}
                  >
                    <fieldset disabled={addTransaction.isPending} className="min-w-0">
                      <ShadcnFieldGroup>
                        <ShadcnField>
                          <ShadcnFieldLabel htmlFor="finance-account-select">
                            Account
                          </ShadcnFieldLabel>
                          <ShadcnNativeSelect
                            id="finance-account-select"
                            name="accountId"
                            required
                            onChange={(event) => setAccountId(event.target.value)}
                            value={accountId}
                          >
                            <NativeSelectOption value="">Select account</NativeSelectOption>
                            {accountChoices
                              .filter((item) => item.provider === "manual")
                              .map((item) => (
                                <NativeSelectOption key={item.id} value={item.id}>
                                  {item.name}
                                </NativeSelectOption>
                              ))}
                          </ShadcnNativeSelect>
                        </ShadcnField>
                        <ShadcnField>
                          <ShadcnFieldLabel htmlFor="finance-merchant">Merchant</ShadcnFieldLabel>
                          <FinanceEntitySelector
                            id="finance-merchant"
                            label="Merchant"
                            value={merchant}
                            onValueChange={setMerchant}
                            options={(merchants.data ?? []).map((item) => item.displayName)}
                            required
                          />
                        </ShadcnField>
                        <FinanceTextField
                          id="finance-amount"
                          currencyCode={
                            finance.accounts.find((item) => item.id === accountId)?.currencyCode ??
                            null
                          }
                          inputMode="decimal"
                          label="Amount"
                          onChange={setAmount}
                          value={amount}
                        />
                        <ShadcnField>
                          <ShadcnFieldLabel htmlFor="finance-category">
                            Category (optional)
                          </ShadcnFieldLabel>
                          <FinanceEntitySelector
                            id="finance-category"
                            label="Category (optional)"
                            value={category}
                            onValueChange={setCategory}
                            options={(categories.data ?? []).map((item) => item.name)}
                          />
                        </ShadcnField>
                        {addTransaction.previous}
                        <ShadcnButton disabled={addTransaction.isPending} type="submit">
                          {addTransaction.label}
                        </ShadcnButton>
                      </ShadcnFieldGroup>
                    </fieldset>
                  </FeedbackForm>
                </div>
              </ResponsiveDialogBody>
            </ResponsiveDialogContent>
          </ResponsiveDialog>
          <ShadcnCard hidden={section !== "budgets" || !showBudgetForm}>
            <ShadcnCardHeader>
              <ShadcnCardTitle>Set a budget</ShadcnCardTitle>
            </ShadcnCardHeader>
            <ShadcnCardContent>
              <FeedbackForm
                feedback={budgetFeedback}
                onSubmit={(event) => {
                  event.preventDefault();
                  addBudget.mutate();
                }}
              >
                <ShadcnFieldGroup>
                  <FinanceTextField
                    id="finance-budget-category"
                    label="Category"
                    onChange={setBudgetCategory}
                    value={budgetCategory}
                  />
                  <FinanceTextField
                    id="finance-budget-limit"
                    inputMode="decimal"
                    label="Monthly limit"
                    onChange={setBudgetLimit}
                    value={budgetLimit}
                  />
                  <ShadcnButton disabled={addBudget.isPending} type="submit">
                    Save budget
                  </ShadcnButton>
                </ShadcnFieldGroup>
              </FeedbackForm>
            </ShadcnCardContent>
          </ShadcnCard>
        </div>
      </section>
      <ShadcnDialog
        open={categorizing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCategorizing(null);
            setLearnMerchant(false);
          }
        }}
      >
        <ShadcnDialogContent data-finance-dialog data-finance-size="wide">
          <ShadcnDialogHeader>
            <ShadcnDialogTitle>
              Categorize {categorizing?.transaction.merchant ?? "transaction"}
            </ShadcnDialogTitle>
            <ShadcnDialogDescription>
              Categorize this transaction. Future matching transactions stay in review unless you
              explicitly choose to make this a reusable merchant rule.
            </ShadcnDialogDescription>
          </ShadcnDialogHeader>
          <ResponsiveDialogBody>
            {categorizing ? (
              <ShadcnFieldGroup>
                <FinanceTextField
                  id="finance-review-category"
                  label="Category"
                  onChange={(value) => setCategorizing({ ...categorizing, category: value })}
                  value={categorizing.category}
                />
                {categorizing.reviewId ? (
                  <ShadcnField orientation="horizontal">
                    <ShadcnFieldLabel htmlFor="finance-review-merchant-rule">
                      Always use this category for {categorizing.transaction.merchant}
                    </ShadcnFieldLabel>
                    <ShadcnSwitch
                      checked={learnMerchant}
                      id="finance-review-merchant-rule"
                      onCheckedChange={setLearnMerchant}
                    />
                  </ShadcnField>
                ) : null}
                {categorizing.possibleTransfer && <TransferDirection facts={transferFacts} />}
                {rulePreview.summary}
                {categoryConflict.comparison}
                {categorizing.reviewId ? (
                  <ShadcnFieldDescription>
                    Leave this off for a one-time transaction. Turn it on only when this merchant
                    should reliably use the same category in the future.
                  </ShadcnFieldDescription>
                ) : null}
              </ShadcnFieldGroup>
            ) : null}
            <MutationFeedback
              feedback={categorizing?.reviewId ? resolveReview.feedback : categorize.feedback}
            />
          </ResponsiveDialogBody>
          <ShadcnDialogFooter>
            {categorizing ? (
              <ShadcnButton
                onClick={() => {
                  setBreakdownTransaction(categorizing.transaction);
                  setCategorizing(null);
                }}
                variant="ghost"
              >
                Split purchase
              </ShadcnButton>
            ) : null}
            <ShadcnButton onClick={() => setCategorizing(null)} variant="outline">
              Cancel
            </ShadcnButton>
            <ShadcnButton
              disabled={
                categorize.isPending ||
                resolveReview.isPending ||
                categoryConflict.blocked ||
                rulePreview.required ||
                !categorizing?.category.trim() ||
                (categorizing?.possibleTransfer === true &&
                  transferFacts.direction === undefined) ||
                (categorizing?.reviewId !== undefined &&
                  !categories.data?.some(
                    (item) =>
                      (!categorizing.possibleTransfer || !isTransferCategory(item)) &&
                      item.name.toLowerCase() === categorizing.category.trim().toLowerCase(),
                  ))
              }
              onClick={() => {
                if (!categorizing || categoryConflict.blocked || rulePreview.required) return;
                const categoryId = categories.data?.find(
                  (item) => item.name.toLowerCase() === categorizing.category.trim().toLowerCase(),
                )?.id;
                if (categorizing.reviewId && categoryId) {
                  resolveReview.mutate(
                    {
                      action: "recategorize",
                      categoryId,
                      expectedEditRevision: categorizing.transaction.editRevision,
                      expectedTransactionUpdatedAt: categorizing.transaction.updatedAt,
                      id: categorizing.reviewId,
                      learnMerchant: learnMerchant ? "always" : "suggest",
                      rulePreviewRevision: rulePreview.revision,
                      ...(transferFacts.direction
                        ? { nonTransferDirection: transferFacts.direction }
                        : {}),
                      rationale: "Reviewed and recategorized by the user.",
                    },
                    {
                      onSuccess: () => {
                        setCategorizing(null);
                        setLearnMerchant(false);
                      },
                    },
                  );
                } else
                  categorize.mutate(
                    { transaction: categorizing.transaction, value: categorizing.category.trim() },
                    {
                      onSuccess: () => {
                        setCategorizing(null);
                        setLearnMerchant(false);
                      },
                    },
                  );
              }}
            >
              Save category
            </ShadcnButton>
          </ShadcnDialogFooter>
        </ShadcnDialogContent>
      </ShadcnDialog>
      <TransactionBreakdownDialog
        categories={categories.data ?? []}
        onOpenChange={(open) => !open && setBreakdownTransaction(null)}
        open={breakdownTransaction !== null}
        transaction={breakdownTransaction}
      />
      {recoveryScope && !scopeDialog ? (
        <ShadcnButton
          type="button"
          variant="secondary"
          onClick={() => setScopeDialog(recoveryScope)}
        >
          Review unsaved account selections
        </ShadcnButton>
      ) : null}
      <AccountScopeDialog
        accounts={finance.accounts}
        disabled={
          !accountPreferences.isSuccess ||
          saveAccountPreferences.isPending ||
          !!saveAccountPreferences.recovery
        }
        feedback={
          <>
            <QueryFeedback
              query={accountPreferences}
              title="Couldn’t load saved account selections."
            />
            {!saveAccountPreferences.recovery ? (
              <MutationFeedback feedback={saveAccountPreferences.feedback} />
            ) : null}
            <WorkspacePreferenceRecovery
              workspace="finances"
              formatValue={(value, key) => {
                if (Array.isArray(value) && key.endsWith("AccountIds"))
                  return value.length
                    ? value
                        .map(
                          (id) =>
                            finance.accounts.find((account) => account.id === id)?.name ??
                            "Unavailable account",
                        )
                        .join(", ")
                    : "None selected";
                return preferenceValueLabel(value, key);
              }}
            />
          </>
        }
        onReset={(scope) =>
          saveAccountPreferences.mutate({ [financeAccountPreferenceKeys[scope]]: null })
        }
        onChange={(scope, id, checked) => {
          saveAccountPreferences.mutate((current) => {
            const selected = selectedFinanceAccounts(finance.accounts, scope, current);
            return {
              [financeAccountPreferenceKeys[scope]]: checked
                ? [...new Set([...selected, id])]
                : selected.filter((selectedId) => selectedId !== id),
            };
          });
        }}
        onOpenChange={(open) => !open && setScopeDialog(null)}
        scope={scopeDialog}
        savedIds={
          scopeDialog
            ? accountPreferences.data?.preferences[financeAccountPreferenceKeys[scopeDialog]]
            : undefined
        }
        selectedIds={scopeDialog ? selectedAccounts(scopeDialog) : []}
        transactions={finance.transactions}
      />
      <FinanceBudgetDetailDialog
        budgets={limits}
        detail={budgetDetail}
        month={budgetMonth}
        onOpenChange={(open) => !open && setBudgetDetail(null)}
        statuses={budgetStatus.data}
        transactions={finance.transactions}
        categoryRows={
          detailBudget?.id
            ? (budgetActivity.data?.pages.flatMap((page) => page.items) ?? [])
            : undefined
        }
        activityControls={
          detailBudget?.id ? (
            budgetActivity.isError ? (
              <InlineError
                error={budgetActivity.error}
                retry={() => budgetActivity.refetch()}
                stale={!!budgetActivity.data}
              />
            ) : budgetActivity.isPending ? (
              <ContentSkeleton label="Loading budget activity…" rows={2} />
            ) : budgetActivity.hasNextPage ? (
              <ShadcnButton
                variant="outline"
                disabled={budgetActivity.isFetchingNextPage}
                onClick={() => void budgetActivity.fetchNextPage()}
              >
                Show more activity
              </ShadcnButton>
            ) : null
          ) : null
        }
      />
    </div>
  );
}

function FinancePlaybookCard({ data }: { data: FinancePlaybookResponse | undefined }) {
  if (!data) return null;
  return (
    <ShadcnCard>
      <ShadcnCardHeader>
        <ShadcnCardTitle>Wealth-building priorities</ShadcnCardTitle>
        <ShadcnCardDescription>
          Approved nohmi Finance playbook {data.playbook.version} ·{" "}
          {data.assessment.readiness.replace("_", " ")}
        </ShadcnCardDescription>
      </ShadcnCardHeader>
      <ShadcnCardContent className="grid gap-3">
        <ol className="grid gap-2 text-sm">
          {data.playbook.steps.map((step) => (
            <li className="flex gap-3" key={step.id}>
              <span className="text-muted-foreground tabular-nums">{step.rank}.</span>
              <span>{step.title}</span>
            </li>
          ))}
        </ol>
        {data.assessment.blockers.length > 0 ? (
          <p className="text-muted-foreground text-sm">Next: {data.assessment.blockers[0]}</p>
        ) : null}
      </ShadcnCardContent>
    </ShadcnCard>
  );
}

function FinanceMetric({
  detail,
  label,
  onClick,
  value,
}: {
  detail?: string;
  label: string;
  onClick?: () => void;
  value: string;
}) {
  return (
    <ShadcnCard>
      <ShadcnCardHeader>
        <ShadcnCardDescription>{label}</ShadcnCardDescription>
        {onClick ? (
          <ShadcnButton
            aria-label={`${label}: configure included accounts`}
            className="h-auto justify-start p-0 text-2xl"
            onClick={onClick}
            variant="ghost"
          >
            {value}
          </ShadcnButton>
        ) : (
          <ShadcnCardTitle>{value}</ShadcnCardTitle>
        )}
        {detail ? <ShadcnCardDescription>{detail}</ShadcnCardDescription> : null}
      </ShadcnCardHeader>
    </ShadcnCard>
  );
}

function FinanceCurrentPosition({
  cash,
  onConfigureCash,
  onConfigureSpend,
  reviewCount,
  spentThisMonth,
  wealth,
}: {
  cash: number | null;
  onConfigureCash: () => void;
  onConfigureSpend: () => void;
  reviewCount: number;
  spentThisMonth: number;
  wealth: FinanceWealthSummary;
}) {
  const reviewLabel = `Review ${reviewCount} ${reviewCount === 1 ? "decision" : "decisions"}`;
  const metrics = [
    { label: "Cash tracked", onClick: onConfigureCash, value: cash },
    { label: "Spent this month", onClick: onConfigureSpend, value: spentThisMonth },
    { label: "Net worth", value: wealth.netWorth },
  ];

  return (
    <section aria-label="Current financial position">
      <ShadcnCard>
        <ShadcnCardHeader>
          <ShadcnCardTitle>Financial position</ShadcnCardTitle>
          <ShadcnCardDescription>
            Current balances and posted activity for this month.
          </ShadcnCardDescription>
          <ShadcnCardAction>
            <div className="flex items-center gap-2">
              <ShadcnButton asChild size="sm" variant="outline">
                <Link to="/finances/accounts">Open accounts</Link>
              </ShadcnButton>
              {reviewCount > 0 ? (
                <ShadcnButton asChild size="sm">
                  <Link to="/finances/review">{reviewLabel}</Link>
                </ShadcnButton>
              ) : (
                <ShadcnBadge variant="secondary">Nothing to review</ShadcnBadge>
              )}
            </div>
          </ShadcnCardAction>
        </ShadcnCardHeader>
        <ShadcnCardContent className="grid gap-5 sm:grid-cols-3">
          {metrics.map((metric) => (
            <div className="flex min-w-0 flex-col gap-1" key={metric.label}>
              <span className="text-xs font-medium text-muted-foreground">{metric.label}</span>
              {metric.onClick ? (
                <ShadcnButton
                  aria-label={`${metric.label}: configure included accounts`}
                  className="h-auto w-fit justify-start p-0 text-2xl font-semibold tabular-nums"
                  onClick={metric.onClick}
                  variant="ghost"
                >
                  {metric.value === null ? "Unavailable" : formatMoney(metric.value)}
                </ShadcnButton>
              ) : (
                <strong className="text-2xl font-semibold tabular-nums">
                  {metric.value === null ? "Unavailable" : formatMoney(metric.value)}
                </strong>
              )}
            </div>
          ))}
        </ShadcnCardContent>
      </ShadcnCard>
    </section>
  );
}

function FinanceAtAGlance({ status }: { status: FinanceStatus }) {
  const latestReview = status.details.latestReview;
  return (
    <section aria-label="Finance at a glance" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <FinanceMetric
        detail={
          status.details.evidence.current
            ? "Sources are current"
            : "Refresh sources before relying on totals"
        }
        label="Personal spending"
        value={formatMoney(status.details.month.spending ?? 0)}
      />
      <FinanceMetric
        detail={status.details.cashFlow.projectedLowestBalanceDate ?? "No projected low date"}
        label="Projected low balance"
        value={formatMoney(status.details.cashFlow.projectedLowestBalance ?? 0)}
      />
      <FinanceMetric
        detail={`${status.details.reimbursements.open} open`}
        label="Expected back"
        value={formatMoney(status.details.reimbursements.outstanding)}
      />
      <ShadcnCard>
        <ShadcnCardHeader>
          <ShadcnCardTitle>Latest review</ShadcnCardTitle>
          <ShadcnCardDescription>
            {latestReview
              ? `Completed ${formatDateOnly(latestReview.completedAt.slice(0, 10), { day: "numeric", month: "short" })}`
              : "No completed period review yet."}
          </ShadcnCardDescription>
        </ShadcnCardHeader>
        {latestReview ? (
          <ShadcnCardContent>
            <ShadcnButton asChild size="sm" variant="outline">
              <Link to={`/finances/reviews/${latestReview.id}`}>Open review</Link>
            </ShadcnButton>
          </ShadcnCardContent>
        ) : null}
      </ShadcnCard>
    </section>
  );
}

function FinanceBudgetContext({ wealth }: { wealth: FinanceWealthSummary }) {
  const { monthlyIncome, monthlyPlanRemaining } = wealth;
  return (
    <div className="mb-5 rounded-md border bg-muted/30 p-4 text-sm">
      <p className="font-medium">Plan from your real capacity</p>
      <p className="mt-1 text-muted-foreground">
        {monthlyIncome !== null && monthlyPlanRemaining !== null
          ? `${formatMoney(monthlyIncome)} monthly take-home · ${formatMoney(wealth.plannedThisMonth)} already allocated · ${formatMoney(monthlyPlanRemaining)} left to assign.`
          : "Confirm your monthly take-home to see how much is left to assign."}
      </p>
    </div>
  );
}

function FinanceBudgetSummary({
  budgets,
  month,
  onOpenDetail,
  statuses,
}: {
  budgets: Array<{ category: string; limit: number; month: string }>;
  month: string;
  onOpenDetail: (detail: { kind: "overages" | "planned" | "spent" }) => void;
  statuses?: FinanceBudgetStatus[] | undefined;
}) {
  const planned = budgets
    .filter((item) => item.month === month)
    .reduce((sum, item) => sum + item.limit, 0);
  const spent = statuses?.reduce((sum, item) => sum + item.spent, 0) ?? 0;
  const confirmed = statuses?.reduce((sum, item) => sum + (item.carry?.confirmed ?? 0), 0) ?? 0;
  const remaining = planned + confirmed - spent;
  const threshold = planned + confirmed;
  const spentPercentage = threshold > 0 ? Math.round((spent / threshold) * 100) : 0;
  const available =
    !!statuses?.length &&
    statuses.length === budgets.length &&
    statuses.every(hasFinanceBudgetRoom);
  const currentMonth = new Date().toISOString().slice(0, 7);
  const monthProgress =
    month === currentMonth
      ? new Date().getUTCDate() /
        new Date(
          Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 0),
        ).getUTCDate()
      : null;
  const paceLabel =
    monthProgress === null || planned === 0
      ? undefined
      : spentPercentage <= Math.round(monthProgress * 100) + 8
        ? "On pace"
        : "Over pace";

  return (
    <section
      aria-label={`${formatMonth(month)} budget plan`}
      className="mb-5 grid gap-3 sm:grid-cols-3"
    >
      <BudgetMetricCard
        aside={<ShadcnBadge variant="secondary">{budgets.length} categories</ShadcnBadge>}
        label="Planned"
        onClick={() => onOpenDetail({ kind: "planned" })}
        value={formatMoney(planned)}
      />
      <BudgetMetricCard
        aside={
          available ? (
            <ShadcnBadge variant={spentPercentage > 100 ? "destructive" : "secondary"}>
              {spentPercentage}% of plan
            </ShadcnBadge>
          ) : undefined
        }
        label="Spent"
        onClick={() => onOpenDetail({ kind: "spent" })}
        tone="destructive"
        value={available ? formatMoney(spent) : "Unavailable"}
      />
      <BudgetMetricCard
        aside={
          !available ? undefined : confirmed ? (
            <ShadcnBadge variant="secondary">{formatMoney(confirmed)} carried over</ShadcnBadge>
          ) : paceLabel ? (
            <ShadcnBadge variant={paceLabel === "On pace" ? "secondary" : "destructive"}>
              {paceLabel}
            </ShadcnBadge>
          ) : undefined
        }
        label={!available ? "Remaining" : remaining >= 0 ? "Left to spend" : "Over plan"}
        onClick={() => onOpenDetail({ kind: remaining < 0 ? "overages" : "spent" })}
        tone={remaining >= 0 ? "success" : "destructive"}
        value={available ? formatMoney(Math.abs(remaining)) : "Unavailable"}
      />
    </section>
  );
}

export function BudgetMetricCard({
  aside,
  label,
  onClick,
  tone,
  value,
}: {
  aside?: ReactNode;
  label: string;
  onClick?: (() => void) | undefined;
  tone?: "destructive" | "success" | undefined;
  value: string;
}) {
  return (
    <div className="rounded-md border bg-muted/30">
      {onClick ? (
        <ShadcnButton
          aria-label={`${label}: view contributing transactions`}
          className="h-auto w-full justify-start px-4 py-3 text-left"
          onClick={onClick}
          variant="ghost"
        >
          <BudgetMetricCardContent aside={aside} label={label} tone={tone} value={value} />
        </ShadcnButton>
      ) : (
        <div className="px-4 py-3">
          <BudgetMetricCardContent aside={aside} label={label} tone={tone} value={value} />
        </div>
      )}
    </div>
  );
}

function BudgetMetricCardContent({
  aside,
  label,
  tone,
  value,
}: {
  aside?: ReactNode;
  label: string;
  tone?: "destructive" | "success" | undefined;
  value: string;
}) {
  return (
    <span className="block">
      <span className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium tracking-wide text-muted-foreground">{label}</span>
        {aside ? <span className="shrink-0">{aside}</span> : null}
      </span>
      <span
        className={
          tone === "success"
            ? "mt-1 block text-xl font-semibold text-success"
            : tone === "destructive"
              ? "mt-1 block text-xl font-semibold text-destructive"
              : "mt-1 block text-xl font-semibold"
        }
      >
        {value}
      </span>
    </span>
  );
}

function FinanceMonthNavigator({
  month,
  onNext,
  onPrevious,
}: {
  month: string;
  onNext: () => void;
  onPrevious: () => void;
}) {
  return (
    <fieldset className="flex items-center rounded-md border bg-background">
      <legend className="sr-only">Budget month</legend>
      <ShadcnButton aria-label="Previous month" onClick={onPrevious} size="icon-sm" variant="ghost">
        <ChevronLeftIcon />
      </ShadcnButton>
      <span className="min-w-28 px-2 text-center text-sm font-medium tabular-nums">
        {formatMonth(month)}
      </span>
      <ShadcnButton aria-label="Next month" onClick={onNext} size="icon-sm" variant="ghost">
        <ChevronRightIcon />
      </ShadcnButton>
    </fieldset>
  );
}

function FinanceExportItems() {
  return (
    <>
      <ShadcnDropdownMenuLabel>Raw finance data (CSV)</ShadcnDropdownMenuLabel>
      <ShadcnDropdownMenuSeparator />
      <ShadcnDropdownMenuItem
        onSelect={() =>
          void api
            .exportFinanceData()
            .then((value) => downloadFinanceCsv("transactions", value.transactions))
        }
      >
        Transactions
      </ShadcnDropdownMenuItem>
      <ShadcnDropdownMenuItem
        onSelect={() =>
          void api
            .exportFinanceData()
            .then((value) => downloadFinanceCsv("accounts", value.accounts))
        }
      >
        Accounts
      </ShadcnDropdownMenuItem>
      <ShadcnDropdownMenuItem
        onSelect={() =>
          void api.exportFinanceData().then((value) => downloadFinanceCsv("budgets", value.budgets))
        }
      >
        Budget plan
      </ShadcnDropdownMenuItem>
      <ShadcnDropdownMenuItem
        onSelect={() =>
          void api
            .exportFinanceData()
            .then((value) => downloadFinanceCsv("categories", value.categories))
        }
      >
        Categories
      </ShadcnDropdownMenuItem>
    </>
  );
}

function FinanceExportMenu() {
  return (
    <ShadcnDropdownMenu>
      <ShadcnDropdownMenuTrigger asChild>
        <ShadcnButton size="sm" variant="outline">
          <DownloadIcon data-icon="inline-start" />
          Export
        </ShadcnButton>
      </ShadcnDropdownMenuTrigger>
      <ShadcnDropdownMenuContent align="end">
        <FinanceExportItems />{" "}
      </ShadcnDropdownMenuContent>
    </ShadcnDropdownMenu>
  );
}

export function FinanceBudgetAllocationChart({
  budgets,
}: {
  budgets: Array<{ category: string; limit: number }>;
}) {
  const colors = ["#2563eb", "#0891b2", "#7c3aed", "#db2777", "#d97706", "#16a34a"];
  const data = budgets.map((budget) => ({
    name: transactionCategoryLabel(budget.category),
    value: budget.limit,
  }));
  if (data.length === 0) {
    return (
      <MaterialEmpty icon={<CircleHelpIcon />} title="No planned categories">
        Set a category limit to see its allocation.
      </MaterialEmpty>
    );
  }
  return (
    <section aria-label="Planned allocation chart" className="pt-4">
      <div className="h-64">
        <ResponsiveContainer height="100%" width="100%">
          <PieChart>
            <Pie data={data} dataKey="value" innerRadius={54} outerRadius={88} paddingAngle={2}>
              {data.map((item, index) => (
                <Cell fill={colors[index % colors.length]} key={item.name} />
              ))}
            </Pie>
            <Tooltip formatter={(value: number) => formatMoney(value)} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ShadcnTable aria-label="Planned allocation by category" className="mt-2">
        <ShadcnTableHeader>
          <ShadcnTableRow>
            <ShadcnTableHead>Category</ShadcnTableHead>
            <ShadcnTableHead className="text-right">Planned</ShadcnTableHead>
          </ShadcnTableRow>
        </ShadcnTableHeader>
        <ShadcnTableBody>
          {data.map((item, index) => (
            <ShadcnTableRow key={item.name}>
              <ShadcnTableCell>
                <span
                  className="mr-2 inline-block size-2 rounded-full"
                  style={{ backgroundColor: colors[index % colors.length] }}
                />
                {item.name}
              </ShadcnTableCell>
              <ShadcnTableCell className="text-right font-medium">
                {formatMoney(item.value)}
              </ShadcnTableCell>
            </ShadcnTableRow>
          ))}
        </ShadcnTableBody>
      </ShadcnTable>
    </section>
  );
}

function BudgetProgress({
  budget,
  status,
}: {
  budget: { category: string; limit: number; month: string };
  status?: FinanceBudgetStatus | undefined;
}) {
  if (!status) return <span>Spending unavailable</span>;
  if (!hasFinanceBudgetRoom(status))
    return (
      <span className="mt-1 block">
        {formatMoney(status.spent)} observed · Room unavailable{" "}
        {financeBudgetStatusNotes(status, formatMoney).join(" ")}
      </span>
    );
  const { spent, remaining } = status;
  const carried = status.carry?.confirmed ?? 0;
  const limit = status.budget.limit + carried;
  const percentage = limit > 0 ? Math.max(0, Math.min(100, Math.round((spent / limit) * 100))) : 0;
  return (
    <span className="mt-1 block space-y-1.5">
      <span className="block">
        {formatMonth(budget.month)} · {formatMoney(spent)} spent ·{" "}
        {formatMoney(Math.abs(remaining))} {remaining >= 0 ? "left" : "over"}
      </span>
      {carried > 0 && <span className="block">Includes {formatMoney(carried)} carried over</span>}
      {financeBudgetStatusNotes(status, formatMoney).map((note) => (
        <span className="block" key={note}>
          {note}
        </span>
      ))}
      <span
        aria-label={`${transactionCategoryLabel(budget.category)} budget progress`}
        aria-valuemax={limit}
        aria-valuemin={0}
        aria-valuenow={Math.max(0, Math.min(spent, limit))}
        className="block h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
      >
        <span
          className={remaining < 0 ? "block h-full bg-destructive" : "block h-full bg-primary"}
          style={{ width: `${percentage}%` }}
        />
      </span>
    </span>
  );
}

export function FinanceBudgetDetailDialog({
  budgets,
  categoryRows,
  activityControls,
  detail,
  month,
  onOpenChange,
  statuses,
  transactions,
}: {
  categoryRows?: FinanceTransaction[] | undefined;
  activityControls?: ReactNode;
  budgets: Array<{ category: string; limit: number; month: string }>;
  detail: { category?: string; kind: "category" | "overages" | "planned" | "spent" } | null;
  month: string;
  onOpenChange: (open: boolean) => void;
  statuses?: FinanceBudgetStatus[] | undefined;
  transactions: FinanceTransaction[];
}) {
  if (!detail) return null;
  const monthlyBudgets = budgets.filter((item) => item.month === month);
  const budgetsByCategory = new Map(monthlyBudgets.map((item) => [item.category, item]));
  const expenses = transactions.filter(
    (item) =>
      item.date.startsWith(month) &&
      (item.direction === "expense" ||
        (item.direction === "income" &&
          item.category?.toUpperCase() !== "INCOME" &&
          item.category !== "OTHER")),
  );
  // This budget is USD-only. Keep other postings visible without converting their values.
  const usdContributionCents = (item: FinanceTransaction) => {
    if (item.currencyCode !== "USD") return 0;
    const cents = Math.round((item.matchingCategoryAmount ?? item.amount) * 100);
    return item.direction === "expense" ? cents : item.direction === "income" ? -cents : 0;
  };
  const spentCentsByCategory = new Map<string, number>();
  for (const item of expenses) {
    if (item.category) {
      spentCentsByCategory.set(
        item.category,
        (spentCentsByCategory.get(item.category) ?? 0) + usdContributionCents(item),
      );
    }
  }
  const byCategory = new Map((statuses ?? []).map((row) => [row.budget.category, row]));
  const spentForCategory = (category: string) =>
    byCategory.get(category)?.spent ?? (spentCentsByCategory.get(category) ?? 0) / 100;
  const overBudgetCategories = monthlyBudgets
    .filter(
      (item) =>
        spentForCategory(item.category) >
        item.limit + (byCategory.get(item.category)?.carry?.confirmed ?? 0),
    )
    .map((item) => item.category);
  const detailTransactions =
    detail.kind === "category"
      ? (categoryRows ?? expenses.filter((item) => item.category === detail.category))
      : detail.kind === "overages"
        ? expenses.filter((item) => item.category && overBudgetCategories.includes(item.category))
        : detail.kind === "planned"
          ? []
          : expenses;
  const selectedBudget = detail.category ? budgetsByCategory.get(detail.category) : undefined;
  const selectedStatus = detail.category ? byCategory.get(detail.category) : undefined;
  const selectedSpent =
    selectedStatus?.spent ??
    detailTransactions.reduce((sum, item) => sum + usdContributionCents(item), 0) / 100;
  const currencyNote = detailTransactions.some((item) => item.currencyCode !== "USD")
    ? " Only USD transactions count toward this budget."
    : "";
  const allocationSignals = expenses.filter(
    (item) => item.needsReview || !item.category || !budgetsByCategory.has(item.category),
  );
  const title =
    detail.kind === "category"
      ? `${transactionCategoryLabel(selectedStatus?.evidence?.categoryLabel ?? detail.category ?? null)} activity`
      : detail.kind === "overages"
        ? "Over-plan activity"
        : detail.kind === "planned"
          ? "Planned allocation"
          : "Spending this month";
  const description =
    detail.kind === "category" && selectedBudget
      ? `${formatMonth(month)} · ${formatMoney(selectedSpent)} spent against a ${formatMoney(selectedBudget.limit)} limit.${currencyNote}`
      : detail.kind === "overages"
        ? `${formatMonth(month)} · transactions in the categories currently over their monthly limits.`
        : detail.kind === "planned"
          ? `${formatMonth(month)} · how your monthly plan is divided across categories.`
          : `${formatMonth(month)} · all expense transactions included in this budget view.`;

  return (
    <ShadcnDialog onOpenChange={onOpenChange} open>
      <ShadcnDialogContent data-finance-dialog data-finance-size="wide" className="p-0">
        <ShadcnDialogHeader>
          <div className="p-4 pr-12">
            <ShadcnDialogTitle>{title}</ShadcnDialogTitle>
            <ShadcnDialogDescription className="mt-2">{description}</ShadcnDialogDescription>
          </div>
        </ShadcnDialogHeader>
        <ResponsiveDialogBody>
          <div className="app-scrollbar min-h-0 overflow-y-auto px-4 pb-4">
            {selectedStatus?.carry?.confirmed && hasFinanceBudgetRoom(selectedStatus) ? (
              <p>
                {formatMoney(selectedStatus.carry.confirmed)} carried over ·{" "}
                {formatMoney(selectedStatus.remaining)} remaining
              </p>
            ) : null}
            {selectedStatus &&
              financeBudgetStatusNotes(selectedStatus, formatMoney).map((note) => (
                <p key={note} className="text-sm text-muted-foreground">
                  {note}
                </p>
              ))}
            {detail.kind === "planned" ? (
              <FinanceBudgetAllocationChart budgets={monthlyBudgets} />
            ) : null}
            {detail.kind === "overages" ? (
              <details aria-label="Over-plan categories" className="rounded-md border" open>
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                  Over-plan categories ({overBudgetCategories.length})
                </summary>
                <div className="space-y-2 border-t p-3">
                  {overBudgetCategories.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No categories are over plan.</p>
                  ) : (
                    overBudgetCategories.map((category) => {
                      const budget = budgetsByCategory.get(category);
                      const overage =
                        spentForCategory(category) -
                        (budget?.limit ?? 0) -
                        (byCategory.get(category)?.carry?.confirmed ?? 0);
                      return (
                        <div
                          className="flex items-center justify-between gap-4 rounded-md border p-3"
                          key={category}
                        >
                          <span className="font-medium">{transactionCategoryLabel(category)}</span>
                          <span className="shrink-0 text-sm text-destructive">
                            {formatMoney(overage)} over
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </details>
            ) : null}
            {detail.kind !== "planned" ? (
              <details
                aria-label="Contributing transactions"
                className="mt-4 rounded-md border"
                open
              >
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                  Contributing transactions ({detailTransactions.length})
                </summary>
                <div className="border-t">
                  {detailTransactions.length === 0 ? (
                    activityControls ? null : (
                      <p className="p-3 text-sm text-muted-foreground">
                        No expense transactions match this view yet.
                      </p>
                    )
                  ) : (
                    <ShadcnTable aria-label="Contributing transactions" className="min-w-[34rem]">
                      <ShadcnTableHeader>
                        <ShadcnTableRow>
                          <ShadcnTableHead>Merchant</ShadcnTableHead>
                          <ShadcnTableHead>Date</ShadcnTableHead>
                          <ShadcnTableHead>Category</ShadcnTableHead>
                          <ShadcnTableHead className="text-right">Amount</ShadcnTableHead>
                        </ShadcnTableRow>
                      </ShadcnTableHeader>
                      <ShadcnTableBody>
                        {detailTransactions.map((item) => (
                          <ShadcnTableRow key={item.id}>
                            <ShadcnTableCell className="font-medium">
                              {item.merchant}
                            </ShadcnTableCell>
                            <ShadcnTableCell>
                              {formatDateOnly(item.date, {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })}
                            </ShadcnTableCell>
                            <ShadcnTableCell>
                              {transactionCategoryLabel(item.category)}
                            </ShadcnTableCell>
                            <ShadcnTableCell
                              className={
                                item.direction === "income"
                                  ? "text-right font-medium text-success"
                                  : "text-right font-medium text-destructive"
                              }
                            >
                              {item.direction === "income" ? "+" : "−"}
                              {formatAccountMoney(
                                item.matchingCategoryAmount ?? item.amount,
                                item.currencyCode,
                              )}
                            </ShadcnTableCell>
                          </ShadcnTableRow>
                        ))}
                      </ShadcnTableBody>
                    </ShadcnTable>
                  )}
                </div>
                {activityControls}
              </details>
            ) : null}
            {detail.kind !== "planned" ? (
              <details aria-label="Potential allocation issues" className="mt-4 rounded-md border">
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                  <span>Potential allocation issues</span>
                  <span className="ml-1 text-muted-foreground">({allocationSignals.length})</span>
                </summary>
                <div className="border-t p-3">
                  <p className="text-sm text-muted-foreground">
                    These are signals to review, not automatic corrections: uncategorized
                    transactions, transactions awaiting review, or spending without a matching
                    monthly budget.
                  </p>
                  {allocationSignals.length === 0 ? (
                    <p className="mt-2 text-sm text-success">Nothing needs allocation review.</p>
                  ) : (
                    <ShadcnItemGroup className="mt-3">
                      {allocationSignals.map((item) => (
                        <ShadcnItem key={item.id} variant="outline">
                          <ShadcnItemContent>
                            <ShadcnItemTitle>{item.merchant}</ShadcnItemTitle>
                            <ShadcnItemDescription>
                              {item.needsReview
                                ? "Needs category review"
                                : item.category
                                  ? "No monthly limit"
                                  : "Uncategorized"}
                            </ShadcnItemDescription>
                          </ShadcnItemContent>
                          <ShadcnItemActions>
                            {formatAccountMoney(item.amount, item.currencyCode)}
                          </ShadcnItemActions>
                        </ShadcnItem>
                      ))}
                    </ShadcnItemGroup>
                  )}
                </div>
              </details>
            ) : null}
          </div>
        </ResponsiveDialogBody>
      </ShadcnDialogContent>
    </ShadcnDialog>
  );
}

function CashflowPanel({
  alerts,
  forecast,
  incomeStreams,
  onRefresh,
  onResolveAlert,
  onUpdateIncome,
  onUpdateRecurring,
  recurring,
}: {
  alerts: Array<{ body: string; id: string; severity: "info" | "warning"; title: string }>;
  forecast: FinanceForecast | undefined;
  incomeStreams: FinanceIncomeStream[];
  onRefresh: () => void;
  onResolveAlert: (id: string, action: "dismiss" | "resolve") => void;
  onUpdateIncome: (id: string, status: "active" | "paused", expectedRevision: number) => void;
  onUpdateRecurring: (
    id: string,
    status: "active" | "cancelled" | "paused",
    expectedRevision: number,
  ) => void;
  recurring: FinanceRecurringObligation[];
}) {
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-5">
        <section className="grid gap-3 sm:grid-cols-3">
          <FinanceMetric
            label={
              forecast?.untilDate ? `Safe to spend through ${forecast.untilDate}` : "Safe to spend"
            }
            value={
              forecast?.safeToSpend == null ? "Unavailable" : formatMoney(forecast.safeToSpend)
            }
          />
          <FinanceMetric
            label="Expected income"
            value={
              forecast?.upcomingIncome == null
                ? "Unavailable"
                : formatMoney(forecast.upcomingIncome)
            }
          />
          <FinanceMetric
            label="Upcoming obligations"
            value={
              forecast?.upcomingObligations == null
                ? "Unavailable"
                : formatMoney(forecast.upcomingObligations)
            }
          />
        </section>
        <ShadcnCard>
          <ShadcnCardHeader>
            <ShadcnCardTitle>Expected income</ShadcnCardTitle>
            <ShadcnCardDescription>
              Confirm your current pay and upcoming dates to see a forecast.
            </ShadcnCardDescription>
            <ShadcnCardAction>
              <ShadcnButton onClick={onRefresh} size="sm" variant="outline">
                Refresh patterns
              </ShadcnButton>
            </ShadcnCardAction>
          </ShadcnCardHeader>
          <ShadcnCardContent>
            <ShadcnItemGroup>
              {incomeStreams.length ? (
                incomeStreams.map((stream) => (
                  <ShadcnItem key={stream.id} variant="outline">
                    <ShadcnItemContent>
                      <ShadcnItemTitle>{stream.displayName}</ShadcnItemTitle>
                      <ShadcnItemDescription>
                        {formatMoney(stream.expectedAmount)} · {Math.round(stream.confidence * 100)}
                        % confidence
                        {stream.nextExpectedDate
                          ? ` · next ${formatDateOnly(stream.nextExpectedDate, { day: "numeric", month: "short" })}`
                          : ""}
                      </ShadcnItemDescription>
                    </ShadcnItemContent>
                    <ShadcnItemActions>
                      {stream.status === "needs_review" ? (
                        <ShadcnButton
                          disabled={!stream.revision}
                          onClick={() =>
                            stream.revision && onUpdateIncome(stream.id, "active", stream.revision)
                          }
                          size="sm"
                          variant="outline"
                        >
                          Confirm
                        </ShadcnButton>
                      ) : (
                        <ShadcnBadge variant="secondary">{stream.status}</ShadcnBadge>
                      )}
                    </ShadcnItemActions>
                  </ShadcnItem>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  No stable income stream has enough evidence yet.
                </p>
              )}
            </ShadcnItemGroup>
          </ShadcnCardContent>
        </ShadcnCard>
        <ShadcnCard>
          <ShadcnCardHeader>
            <ShadcnCardTitle>Recurring payments</ShadcnCardTitle>
            <ShadcnCardDescription>
              Confirmed payments are in the forecast. Candidates remain outside it until you
              confirm.
            </ShadcnCardDescription>
          </ShadcnCardHeader>
          <ShadcnCardContent>
            <ShadcnItemGroup>
              {recurring.length ? (
                recurring.slice(0, 12).map((item) => (
                  <ShadcnItem key={item.id} variant="outline">
                    <ShadcnItemContent>
                      <ShadcnItemTitle>{item.displayName}</ShadcnItemTitle>
                      <ShadcnItemDescription>
                        {formatMoney(item.expectedAmount)} · {item.cadence}
                        {item.nextExpectedDate
                          ? ` · next ${formatDateOnly(item.nextExpectedDate, { day: "numeric", month: "short" })}`
                          : ""}
                      </ShadcnItemDescription>
                    </ShadcnItemContent>
                    <ShadcnItemActions>
                      {item.status === "needs_review" ? (
                        <ShadcnButton
                          disabled={!item.revision}
                          onClick={() =>
                            item.revision && onUpdateRecurring(item.id, "active", item.revision)
                          }
                          size="sm"
                          variant="outline"
                        >
                          Confirm
                        </ShadcnButton>
                      ) : (
                        <ShadcnBadge variant="secondary">{item.status}</ShadcnBadge>
                      )}
                    </ShadcnItemActions>
                  </ShadcnItem>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  No recurring payments have enough evidence yet.
                </p>
              )}
            </ShadcnItemGroup>
          </ShadcnCardContent>
        </ShadcnCard>
      </div>
      <ShadcnCard>
        <ShadcnCardHeader>
          <ShadcnCardTitle>Alerts</ShadcnCardTitle>
          <ShadcnCardDescription>
            Evidence-based checks, delivered only in this workspace.
          </ShadcnCardDescription>
        </ShadcnCardHeader>
        <ShadcnCardContent>
          <ShadcnItemGroup>
            {alerts.length ? (
              alerts.map((alert) => (
                <ShadcnItem key={alert.id} variant="outline">
                  <ShadcnItemContent>
                    <ShadcnItemTitle>{alert.title}</ShadcnItemTitle>
                    <ShadcnItemDescription>{alert.body}</ShadcnItemDescription>
                  </ShadcnItemContent>
                  <ShadcnItemActions>
                    <ShadcnButton
                      onClick={() => onResolveAlert(alert.id, "resolve")}
                      size="sm"
                      variant="outline"
                    >
                      Review
                    </ShadcnButton>
                  </ShadcnItemActions>
                </ShadcnItem>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No open financial alerts.</p>
            )}
          </ShadcnItemGroup>
        </ShadcnCardContent>
      </ShadcnCard>
    </div>
  );
}

export function SubscriptionsPanel({
  items,
  onUpdate,
}: {
  items: FinanceRecurringObligation[];
  onUpdate: (
    id: string,
    status: "active" | "cancelled" | "paused",
    expectedRevision: number,
  ) => void;
}) {
  return (
    <ShadcnCard>
      <ShadcnCardHeader>
        <ShadcnCardTitle>Subscriptions</ShadcnCardTitle>
        <ShadcnCardDescription>
          Detected recurring services. High-confidence matches are active; candidates wait for your
          confirmation.
        </ShadcnCardDescription>
      </ShadcnCardHeader>
      <ShadcnCardContent>
        <ShadcnItemGroup>
          {items.length ? (
            items.map((item) => (
              <ShadcnItem key={item.id} variant="outline">
                <ShadcnItemContent>
                  <ShadcnItemTitle>{item.displayName}</ShadcnItemTitle>
                  <ShadcnItemDescription>
                    {formatMoney(item.expectedAmount)} · {item.cadence} ·{" "}
                    {Math.round(item.confidence * 100)}% confidence
                    {item.nextExpectedDate
                      ? ` · next ${formatDateOnly(item.nextExpectedDate, { day: "numeric", month: "short" })}`
                      : ""}
                  </ShadcnItemDescription>
                </ShadcnItemContent>
                <ShadcnItemActions>
                  {item.status === "needs_review" ? (
                    <ShadcnButton
                      disabled={!item.revision}
                      onClick={() => item.revision && onUpdate(item.id, "active", item.revision)}
                      size="sm"
                      variant="outline"
                    >
                      Confirm
                    </ShadcnButton>
                  ) : (
                    <ShadcnButton
                      disabled={!item.revision}
                      onClick={() =>
                        item.revision &&
                        onUpdate(
                          item.id,
                          item.status === "paused" ? "active" : "paused",
                          item.revision,
                        )
                      }
                      size="sm"
                      variant="outline"
                    >
                      {item.status === "paused" ? "Resume" : "Pause"}
                    </ShadcnButton>
                  )}
                  <ShadcnButton
                    disabled={!item.revision}
                    onClick={() => item.revision && onUpdate(item.id, "cancelled", item.revision)}
                    size="sm"
                    variant="ghost"
                  >
                    Cancel
                  </ShadcnButton>
                </ShadcnItemActions>
              </ShadcnItem>
            ))
          ) : (
            <MaterialEmpty icon={<CircleHelpIcon />} title="No subscriptions detected">
              We need at least three consistent charges to suggest a subscription.
            </MaterialEmpty>
          )}
        </ShadcnItemGroup>
      </ShadcnCardContent>
    </ShadcnCard>
  );
}

function FinanceLedgerHealthDisclosure({ health }: { health: FinanceLedgerHealth }) {
  const affectedChecks = [
    health.unresolvedReviews,
    health.candidateTransfers,
    health.possibleDuplicates,
    health.pendingTransactions,
    health.staleAccounts,
    health.balanceOnlyAccounts,
    health.missingProvenance,
  ].filter((count) => count > 0).length;
  const checkLabel = `${affectedChecks} ledger ${affectedChecks === 1 ? "check" : "checks"}`;

  return (
    <ShadcnCollapsible asChild>
      <section aria-label="Ledger health" className="rounded-xl border px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-sm font-medium">Ledger health</h2>
            <ShadcnBadge variant={affectedChecks > 0 ? "destructive" : "secondary"}>
              {affectedChecks > 0 ? `${affectedChecks} need attention` : "All checks clear"}
            </ShadcnBadge>
          </div>
          <ShadcnCollapsibleTrigger asChild>
            <ShadcnButton size="sm" variant="outline">
              Review {checkLabel}
            </ShadcnButton>
          </ShadcnCollapsibleTrigger>
        </div>
        <ShadcnCollapsibleContent className="pt-4">
          <FinanceLedgerHealthCard health={health} />
        </ShadcnCollapsibleContent>
      </section>
    </ShadcnCollapsible>
  );
}

function FinanceLedgerHealthCard({ health }: { health: FinanceLedgerHealth }) {
  const checks = [
    ["Needs review", health.unresolvedReviews, "Open decisions the system will not guess."],
    [
      "Transfer candidates",
      health.candidateTransfers,
      "Movements without a proven internal counterpart.",
    ],
    [
      "Possible duplicates",
      health.possibleDuplicates,
      "Exact same-account matches; never removed automatically.",
    ],
    [
      "Pending activity",
      health.pendingTransactions,
      "Excluded from posted spend until it settles.",
    ],
    [
      "Stale connections",
      health.staleAccounts,
      "Connected accounts not refreshed in the past 24 hours.",
    ],
    [
      "Balance-only accounts",
      health.balanceOnlyAccounts,
      "Accounts whose balance is tracked without transaction history.",
    ],
    [
      "Missing provenance",
      health.missingProvenance,
      "Historic classifications without a recorded source.",
    ],
  ] as const;
  return (
    <ShadcnItemGroup aria-label="Ledger integrity checks" className="gap-3">
      {checks.map(([label, count, description]) => (
        <ShadcnItem key={label} variant="outline">
          <ShadcnItemContent>
            <ShadcnItemTitle>{label}</ShadcnItemTitle>
            <ShadcnItemDescription>{description}</ShadcnItemDescription>
          </ShadcnItemContent>
          <ShadcnItemActions>
            <ShadcnBadge variant={count > 0 ? "destructive" : "secondary"}>{count}</ShadcnBadge>
          </ShadcnItemActions>
        </ShadcnItem>
      ))}
    </ShadcnItemGroup>
  );
}

function FinanceTransactionsTable({
  accounts,
  pageIndex,
  pageSize,
  onPageSizeChange,
  categories,
  categoryReadState,
  selectionDisabled = false,
  reloadQueryKey,
  hasSearch,
  hasPreviousPage,
  isCategorizing,
  isLoading,
  nextCursor,
  onBreakdown,
  onCategorize,
  onNextPage,
  onPreviousPage,
  onSort,
  sort,
  transactions,
}: {
  accounts: FinanceAccount[];
  pageIndex: number;
  pageSize: number;
  onPageSizeChange: (size: number) => void;
  categories: FinanceCategory[];
  categoryReadState: FinanceCategoryReadState;
  selectionDisabled?: boolean;
  reloadQueryKey?: QueryKey | undefined;
  hasSearch: boolean;
  hasPreviousPage: boolean;
  isCategorizing: boolean;
  isLoading: boolean;
  nextCursor: string | null;
  onBreakdown: (transaction: FinanceTransaction) => void;
  onCategorize: (transaction: FinanceTransaction) => void;
  onNextPage: () => void;
  onPreviousPage: () => void;
  onSort?: ((sortBy: FinanceTransactionQuery["sortBy"]) => void) | undefined;
  sort: {
    sortBy: FinanceTransactionQuery["sortBy"];
    sortDirection: FinanceTransactionQuery["sortDirection"];
  };
  transactions: FinanceTransaction[];
}) {
  const session = usePreferenceSession(useQueryClient());
  const selection = useFinanceBulkSelection(transactions, selectionDisabled || isCategorizing);
  const presentation = useFinancePresentationParams();
  const view = presentation.get("view") === "cards" ? "cards" : "table";
  const group = view === "cards" ? presentation.get("group") : null;
  const groups = useMemo(
    () =>
      group === "category"
        ? groupFinanceTransactionsByCategory(transactions, categories, categoryReadState)
        : groupTransactions(transactions, group),
    [transactions, group, categories, categoryReadState],
  );
  const groupedTransactions = useMemo(() => groups.flatMap((entry) => entry.items), [groups]);
  const groupHeadings = new Map(
    groups
      .filter((entry) => entry.label)
      .map((entry) => [
        entry.items[0]?.id,
        `${group === "date" ? formatTransactionDate(entry.label) : entry.label} (${entry.items.length})`,
      ]),
  );
  const [selectedTransaction, setSelectedTransaction] = useState<FinanceTransaction | null>(null);
  const [contextTransaction, setContextTransaction] = useState<FinanceTransaction | null>(null);
  const columns = useMemo<Array<DataColumn<FinanceTransaction>>>(
    () => [
      {
        id: "date",
        label: "Date",
        mobileOrder: 1,
        width: 140,
        value: (item) => item.date,
        cell: (item) => <DateDisplay value={item.date} />,
        header: <TransactionSortButton label="Date" onSort={onSort} sort={sort} sortBy="date" />,
      },
      {
        id: "merchant",
        label: "Merchant",
        primary: true,
        width: 280,
        value: (item) => item.merchant,
        cell: (item) => {
          const isKnownMerchant = item.merchantId !== null && item.merchantId !== undefined;
          return (
            <div className="flex min-w-0 items-center gap-2">
              {isKnownMerchant ? (
                <UiTooltip>
                  <TooltipTrigger asChild>
                    <span aria-label="Merchant entity found" role="img">
                      <MerchantIcon
                        aria-hidden="true"
                        className="shrink-0 text-muted-foreground"
                        data-icon="inline-start"
                      />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    Matched to a merchant record. Categories can still need review.
                  </TooltipContent>
                </UiTooltip>
              ) : (
                <span
                  aria-label="Merchant entity needs review"
                  role="img"
                  title="Merchant entity needs review"
                >
                  <CircleHelpIcon
                    aria-hidden="true"
                    className="shrink-0 text-muted-foreground"
                    data-icon="inline-start"
                  />
                </span>
              )}
              <div className="flex min-w-0 items-center gap-2">
                <p
                  className="font-medium whitespace-normal break-words md:truncate"
                  title={item.merchant}
                >
                  {item.merchant}
                </p>
              </div>
            </div>
          );
        },
        header: (
          <TransactionSortButton label="Merchant" onSort={onSort} sort={sort} sortBy="merchant" />
        ),
      },
      {
        id: "category",
        label: "Category",
        mobileOrder: 3,
        mobileFullWidth: true,
        width: 140,
        value: (item) => financeTransactionCategoryLabel(item, categories, categoryReadState),
        cell: (item) => (
          <ShadcnBadge
            className="max-w-full truncate"
            title={financeTransactionCategoryLabel(item, categories, categoryReadState)}
            variant="outline"
          >
            {financeTransactionCategoryLabel(item, categories, categoryReadState)}
          </ShadcnBadge>
        ),
      },
      {
        id: "amount",
        label: "Amount",
        mobileOrder: 2,
        mobileLabelHidden: true,
        width: 130,
        align: "right",
        value: (item) => formatTransactionAmount(item),
        cell: (item) => (
          <span
            className={`block text-right font-medium tabular-nums whitespace-normal break-words max-[380px]:text-left ${transactionAmountTone(item.direction)}`}
          >
            <TransactionAmountValue transaction={item} />
          </span>
        ),
        header: (
          <TransactionSortButton
            align="right"
            label="Amount"
            onSort={onSort}
            sort={sort}
            sortBy="amount"
          />
        ),
      },
      {
        id: "status",
        label: "Status",
        mobileOrder: 4,
        width: 80,
        align: "center",
        value: (item) => (item.pending ? "Pending" : "Posted"),
        cell: (item) => (
          <UiTooltip>
            <TooltipTrigger asChild>
              <button type="button" aria-label={item.pending ? "Pending" : "Posted"}>
                {item.pending ? (
                  <ClockIcon aria-hidden="true" className="size-4" />
                ) : (
                  <CircleCheckIcon aria-hidden="true" className="size-4" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent>{item.pending ? "Pending — not yet posted" : "Posted"}</TooltipContent>
          </UiTooltip>
        ),
      },
    ],
    [onSort, sort, categories, categoryReadState],
  );

  if (isLoading) return <ContentSkeleton label="Loading transactions" rows={5} />;

  if (!transactions.length && (hasPreviousPage || nextCursor))
    return (
      <div className="flex flex-col items-center gap-2">
        <p>No matches on this page.</p>
        <div className="flex gap-2">
          {hasPreviousPage && (
            <ShadcnButton variant="ghost" onClick={onPreviousPage}>
              Previous page
            </ShadcnButton>
          )}
          {nextCursor && (
            <ShadcnButton variant="ghost" onClick={onNextPage}>
              Next page
            </ShadcnButton>
          )}
        </div>
      </div>
    );
  if (transactions.length === 0 && hasSearch)
    return (
      <MaterialEmpty icon={<SearchIcon />} title="No matching transactions">
        Try another search or adjust your filters.
      </MaterialEmpty>
    );

  if (transactions.length === 0)
    return (
      <MaterialEmpty icon={<CircleCheckIcon />} title="No transactions yet">
        Add one manually now; connected providers will populate this ledger after sync.
      </MaterialEmpty>
    );

  return (
    <div className="flex flex-col gap-3">
      {view === "cards" ? (
        <FinanceBulkCategorization
          selection={selection}
          categories={categories}
          reloadQueryKey={reloadQueryKey}
        />
      ) : null}
      {groupHeadings.size > 0 && (hasPreviousPage || nextCursor) ? (
        <p className="text-xs text-muted-foreground">Grouped within this page</p>
      ) : null}
      {view === "cards" ? (
        <ShadcnItemGroup className="gap-3">
          {groupedTransactions.map((transaction) => (
            <Fragment key={transaction.id}>
              {groupHeadings.has(transaction.id) ? (
                <h2 className="mt-3 text-sm font-medium">{groupHeadings.get(transaction.id)}</h2>
              ) : null}
              <TransactionContextMenu
                transaction={transaction}
                onSplit={() => onBreakdown(transaction)}
                onContext={() => setContextTransaction(transaction)}
                onCategorize={() => onCategorize(transaction)}
              >
                <li className="flex min-w-0 list-none items-center gap-3">
                  <div className="flex min-h-11 min-w-11 items-center justify-center">
                    {selection.control(transaction)}
                  </div>
                  <button
                    type="button"
                    className="w-full rounded-lg text-left outline-none focus-visible:[&_[data-slot=item]]:border-foreground/50"
                    aria-label={`Open ${transaction.merchant} transaction`}
                    onClick={() => setSelectedTransaction(transaction)}
                  >
                    <FinanceTransactionItem
                      presentation
                      title={transaction.merchant}
                      amount={transaction.amount}
                      currencyCode={transaction.currencyCode}
                      direction={transaction.direction}
                      description={
                        transaction.matchingCategoryAmount === undefined
                          ? formatTransactionDate(transaction.date)
                          : formatTransactionDate(transaction.date) +
                            " · Category share " +
                            formatTransactionAmount({
                              ...transaction,
                              amount: transaction.matchingCategoryAmount,
                            })
                      }
                      category={financeTransactionCategoryLabel(
                        transaction,
                        categories,
                        categoryReadState,
                      )}
                      status={transaction.pending ? "pending" : undefined}
                    />
                  </button>
                </li>
              </TransactionContextMenu>
            </Fragment>
          ))}
        </ShadcnItemGroup>
      ) : (
        <DataTable
          rows={groupedTransactions}
          columns={columns}
          rowId={(transaction) => transaction.id}
          rowLabel={(transaction) => `Open ${transaction.merchant} transaction`}
          onOpen={setSelectedTransaction}
          storageKey={`${session.owner ?? "anonymous"}:finance-transactions`}
          menuItems={<FinanceExportItems />}
          label="Transactions"
          fileName="transactions.csv"
          selectionControls={{
            header: selection.selectPage,
            cell: selection.control,
            selected: selection.selected,
            clear: selection.clear,
            selectPage: selection.selectAll,
            locked: selection.locked,
            actions: (
              <FinanceBulkCategorization
                contextual
                selection={selection}
                categories={categories}
                reloadQueryKey={reloadQueryKey}
              />
            ),
          }}
          renderRow={(transaction, children) => (
            <TransactionContextMenu
              key={transaction.id}
              transaction={transaction}
              onSplit={() => onBreakdown(transaction)}
              onContext={() => setContextTransaction(transaction)}
              onCategorize={() => onCategorize(transaction)}
            >
              {children}
            </TransactionContextMenu>
          )}
        />
      )}
      {selectedTransaction ? (
        <ResponsiveDialog open onOpenChange={(open) => !open && setSelectedTransaction(null)}>
          <ResponsiveDialogContent data-finance-dialog data-finance-size="wide">
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>{selectedTransaction.merchant}</ResponsiveDialogTitle>
            </ResponsiveDialogHeader>
            <ResponsiveDialogBody>
              <ImportBody>
                <p
                  className={`text-2xl font-semibold tabular-nums ${transactionAmountTone(selectedTransaction.direction)}`}
                >
                  <TransactionAmountValue transaction={selectedTransaction} />
                </p>
                <p className="text-sm text-muted-foreground">
                  <DateDisplay value={selectedTransaction.date} /> ·{" "}
                  {financeTransactionCategoryLabel(
                    selectedTransaction,
                    categories,
                    categoryReadState,
                  )}{" "}
                  · {selectedTransaction.pending ? "Pending" : "Posted"}
                </p>
                <TransactionDetails
                  transaction={selectedTransaction}
                  isCategorizing={isCategorizing}
                  onBreakdown={onBreakdown}
                  onCategorize={onCategorize}
                  hideActions
                />
                <TransactionDateEditor
                  categories={categories}
                  onReviewed={setSelectedTransaction}
                  key={selectedTransaction.id}
                  transaction={selectedTransaction}
                  manual={
                    selectedTransaction.manualEntry === true ||
                    accounts.find((account) => account.id === selectedTransaction.accountId)
                      ?.provider === "manual"
                  }
                  onSaved={() => setSelectedTransaction(null)}
                />
                <div className="flex flex-wrap gap-2">
                  <ShadcnButton
                    variant="outline"
                    onClick={() => {
                      onBreakdown(selectedTransaction);
                      setSelectedTransaction(null);
                    }}
                  >
                    Split purchase
                  </ShadcnButton>
                  <ShadcnButton
                    variant="outline"
                    onClick={() => {
                      setContextTransaction(selectedTransaction);
                      setSelectedTransaction(null);
                    }}
                  >
                    {selectedTransaction.notes ? "Edit context" : "Add context"}
                  </ShadcnButton>
                  <ShadcnButton
                    variant="outline"
                    onClick={() => {
                      onCategorize(selectedTransaction);
                      setSelectedTransaction(null);
                    }}
                  >
                    {selectedTransaction.category || selectedTransaction.categoryId
                      ? "Recategorize"
                      : "Categorize"}
                  </ShadcnButton>
                </div>
              </ImportBody>
            </ResponsiveDialogBody>
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      ) : null}
      {contextTransaction ? (
        <TransactionContextEditor
          key={contextTransaction.id}
          categories={categories}
          transaction={contextTransaction}
          onClose={() => setContextTransaction(null)}
        />
      ) : null}
      <TablePagination
        pageIndex={pageIndex}
        pageSize={pageSize}
        count={transactions.length}
        hasNext={nextCursor !== null}
        pending={selectionDisabled}
        onPrevious={onPreviousPage}
        onNext={onNextPage}
        onPageSizeChange={onPageSizeChange}
      />
    </div>
  );
}

function TransactionSortButton({
  align,
  label,
  onSort,
  sort,
  sortBy,
}: {
  align?: "right";
  label: string;
  onSort?: ((sortBy: FinanceTransactionQuery["sortBy"]) => void) | undefined;
  sort: {
    sortBy: FinanceTransactionQuery["sortBy"];
    sortDirection: FinanceTransactionQuery["sortDirection"];
  };
  sortBy: FinanceTransactionQuery["sortBy"];
}) {
  if (!onSort) return <span>{label}</span>;
  const isActive = sort.sortBy === sortBy;
  return (
    <SortTrigger
      aria-label={`Sort by ${label.toLowerCase()}`}
      className={align === "right" ? "ml-auto" : "-ml-2"}
      onClick={() => onSort(sortBy)}
      label={label}
      direction={isActive ? sort.sortDirection : undefined}
    />
  );
}

export function TransactionDetails({
  canAddContext = false,
  hideActions = false,
  isCategorizing,
  onBreakdown,
  onCategorize,
  transaction,
}: {
  canAddContext?: boolean;
  hideActions?: boolean;
  isCategorizing: boolean;
  onBreakdown: (transaction: FinanceTransaction) => void;
  onCategorize: (transaction: FinanceTransaction) => void;
  transaction: FinanceTransaction;
}) {
  return (
    <dl className="grid min-w-0 gap-x-6 gap-y-3 py-2 text-sm [grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr))]">
      <TransactionDetail label="Direction" value={directionLabel(transaction.direction)} />
      <TransactionDetail
        label="Confidence"
        value={formatConfidence(transaction.categoryConfidence)}
      />
      <TransactionDetail label="Source" value={transaction.categorySource ?? "Not categorized"} />
      <TransactionDetail
        label="Raw description"
        value={transaction.rawMerchant ?? transaction.merchant}
      />
      {transaction.notes ? <TransactionDetail label="Notes" value={transaction.notes} /> : null}
      {!hideActions ? (
        <div className="col-span-full flex min-w-0 flex-wrap items-end gap-2">
          <ShadcnButton onClick={() => onBreakdown(transaction)} size="sm" variant="outline">
            Split purchase
          </ShadcnButton>
          {canAddContext &&
          transaction.needsReview &&
          !transaction.pending &&
          !transaction.categoryId &&
          !transaction.category &&
          (transaction.direction === "expense" || transaction.direction === "income") ? (
            <AddTransactionContext key={transaction.id} transactionId={transaction.id} />
          ) : null}
          {transaction.needsReview ? (
            <ShadcnButton
              disabled={isCategorizing}
              onClick={() => onCategorize(transaction)}
              size="sm"
            >
              Categorize
            </ShadcnButton>
          ) : null}
        </div>
      ) : null}
    </dl>
  );
}

function TransactionDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="font-mono text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words" title={value}>
        {value}
      </dd>
    </div>
  );
}

export function FinanceReviewItems({
  cases,
  isPending,
  onApprove,
  onCategorize,
  onConfirmTransfer,
  onDefer,
}: {
  cases: FinanceReviewCase[];
  isPending: boolean;
  onApprove: (review: FinanceReviewCase) => void;
  onCategorize: (review: FinanceReviewCase) => void;
  onConfirmTransfer: (review: FinanceReviewCase) => void;
  onDefer: (id: string) => void;
}) {
  if (cases.length === 0)
    return (
      <MaterialEmpty icon={<CircleCheckIcon />} title="Nothing needs your judgment">
        New uncertain transactions will appear here with the evidence behind each suggestion.
      </MaterialEmpty>
    );
  return (
    <ShadcnItemGroup>
      {cases.map((review) => {
        const item = review.transaction;
        const isPossibleTransfer = review.reason === "possible_transfer";
        const canApprove =
          !isPossibleTransfer && item.categoryId !== null && item.category !== null;
        return (
          <ShadcnItem key={review.id} variant="outline">
            <ShadcnItemContent>
              <ShadcnItemTitle>{item.merchant}</ShadcnItemTitle>
              <ShadcnItemDescription>
                {item.rawMerchant && item.rawMerchant !== item.merchant
                  ? `${item.rawMerchant} · `
                  : ""}
                {review.reason.replaceAll("_", " ")}
                {review.rationale ? ` · ${review.rationale}` : ""}
              </ShadcnItemDescription>
            </ShadcnItemContent>
            <ShadcnItemActions>
              <span className="text-sm font-medium">
                {formatAccountMoney(item.amount, item.currencyCode)}
              </span>
              {canApprove ? (
                <ShadcnButton disabled={isPending} onClick={() => onApprove(review)} size="sm">
                  Approve
                </ShadcnButton>
              ) : null}
              {isPossibleTransfer ? (
                <ShadcnButton
                  disabled={isPending}
                  onClick={() => onConfirmTransfer(review)}
                  size="sm"
                >
                  Confirm transfer
                </ShadcnButton>
              ) : null}
              <ShadcnButton
                disabled={isPending}
                onClick={() => onCategorize(review)}
                size="sm"
                variant="outline"
              >
                Change
              </ShadcnButton>
              <ShadcnButton
                disabled={isPending}
                onClick={() => onDefer(review.id)}
                size="sm"
                variant="ghost"
              >
                Set aside
              </ShadcnButton>
            </ShadcnItemActions>
          </ShadcnItem>
        );
      })}
    </ShadcnItemGroup>
  );
}

function FinanceTextField({
  currencyCode = "USD",
  id,
  inputMode,
  label,
  onChange,
  value,
}: {
  currencyCode?: string | null;
  id: string;
  inputMode?: "decimal";
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  const name =
    (
      {
        "finance-institution": "institution",
        "finance-account": "name",
        "finance-balance": "balance",
        "finance-merchant": "merchant",
        "finance-amount": "amount",
        "finance-category": "category",
        "finance-budget-category": "category",
        "finance-budget-limit": "limit",
      } as Record<string, string>
    )[id] ?? id;
  const required = [
    "finance-institution",
    "finance-account",
    "finance-merchant",
    "finance-amount",
    "finance-budget-category",
    "finance-budget-limit",
  ].includes(id);
  return (
    <ShadcnField>
      <ShadcnFieldLabel htmlFor={id}>{label}</ShadcnFieldLabel>
      {inputMode === "decimal" ? (
        <CurrencyInput
          currencyCode={currencyCode}
          id={id}
          name={name}
          required={required}
          value={value}
          min={id === "finance-balance" ? Number.NEGATIVE_INFINITY : 0.01}
          onValueChange={onChange}
        />
      ) : (
        <ShadcnInput
          id={id}
          name={name}
          required={required}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </ShadcnField>
  );
}

function downloadFinanceCsv(name: string, rows: Array<Record<string, unknown>>) {
  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const csvCell = (value: unknown) => {
    const raw = value === null || value === undefined ? "" : String(value);
    return /[",\n]/.test(raw) ? `"${raw.replaceAll('"', '""')}"` : raw;
  };
  const csv = [
    columns.join(","),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(",")),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = `nohmi-finances-${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(href);
}

function accountKindLabel(kind: "cash" | "investment" | "debt" | "other") {
  return { cash: "Cash", debt: "Debt", investment: "Investment", other: "Other asset" }[kind];
}

function formatTransactionDate(value: string) {
  return formatDateOnly(value, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function directionLabel(direction: FinanceTransaction["direction"]) {
  return { expense: "Expense", income: "Income", transfer: "Transfer" }[direction];
}

function formatConfidence(confidence: number | null) {
  return confidence === null ? "—" : `${Math.round(confidence * 100)}%`;
}

function transactionAmountTone(direction: FinanceTransaction["direction"]) {
  return direction === "income"
    ? "text-success"
    : direction === "expense"
      ? "text-destructive"
      : "text-muted-foreground";
}

function FinancePageSkeleton() {
  return <WorkspaceSkeleton kind="finances" />;
}

function TransactionSurface({ section, children }: { section: string; children: ReactNode }) {
  if (section === "transactions") return <div className="min-w-0">{children}</div>;
  return (
    <ShadcnCard hidden={section !== "review"} className="min-w-0">
      {children}
    </ShadcnCard>
  );
}
