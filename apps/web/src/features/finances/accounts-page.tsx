import type {
  FinanceAccount,
  FinanceAccountKind,
  FinanceAccountOwnershipType,
  FinanceAccountRole,
  UpdateFinanceAccountInput,
} from "@personal-os/domain";
import {
  financeAccountRepairAvailable,
  financeAccountRoleEdit,
  financeAccountRoleOptions,
  isFinanceExportProvider,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ActionButton as Button } from "@/components/action-button";
import { CurrencyInput } from "@/components/currency-input";
import { FloatingActionRegion, FloatingActions } from "@/components/floating-actions";
import { HistoryIcon, RefreshIcon } from "@/components/icons";
import { MutationFeedback } from "@/components/mutation-feedback";
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet,
} from "@/components/settings-field";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { WorkspaceHeaderControls } from "@/components/workspace-header-controls";
import { api } from "../../api.js";
import { FeedbackForm } from "../../components/feedback-form.js";
import { SettingsFeedbackContext } from "../../lib/settings-feedback.js";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation.js";
import { usePreferenceSession } from "../workspace-settings/account-save-session";
import { AccountDuplicateDialog } from "./account-duplicate-dialog";
import { AccountRepairs } from "./account-repairs";
import { FinanceAccountsView } from "./accounts-view";
import { financeAccountNeedsConnectionAttention } from "./attention";
import { BankAccount } from "./bank-account";
import { useManualCreation } from "./manual-creation";
import {
  isConfirmedFinanceMutationFailure,
  requireFinanceMutationResult,
} from "./mutation-retry.js";
import { PlaidConnectButton } from "./plaid-connect";
import { FinanceSourceState, refreshFinancePosition } from "./position-material.js";
import { useFinanceWorkspaceReadiness } from "./use-finance-workspace-readiness";
import { FinanceCreateButton } from "./workspace-header";

export function FinanceAccountsPage() {
  const client = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.getMe });
  const workspace = useFinanceWorkspaceReadiness();
  const [params, setParams] = useSearchParams();
  const task = params.get("financeTask");
  const requestedAccountId = params.get("accountId");
  const canImport =
    workspace.manualCreationVisible === true &&
    !workspace.isError &&
    !workspace.isPending &&
    workspace.readiness?.workspaceAccessible === true &&
    !task;
  const sync = useFeedbackMutation({
    feedback: { action: "sync this account", safeToRetry: true },
    mutationFn: (id: string) => api.syncFinanceAccount(id),
    onSuccess: () => refreshFinancePosition(client),
  });
  // Starts a background bank re-read; its preview is applied from Account repairs below.
  const repair = useFeedbackMutation({
    feedback: { action: "start a repair for this account", safeToRetry: true },
    mutationFn: (id: string) => api.requestFinanceAccountRepair(id),
    resultFeedback: () => ({
      resolved: true,
      message:
        "Repair started. nohmi is reading the bank’s history; Account repairs on this page shows what it finds.",
    }),
    onSuccess: () => refreshFinancePosition(client),
  });
  const accounts = useQuery({
    queryKey: ["finance-accounts"],
    queryFn: () => api.listFinanceAccounts(),
  });
  const [manualDialog, setManualDialog] = useState<{
    kind: "edit" | "compare";
    account: FinanceAccount;
  } | null>(null);
  const [linkedSnapshot, setLinkedSnapshot] = useState<FinanceAccount | null>(null);
  const reloadGeneration = useRef(0);
  const requestedAccount = !accounts.isError
    ? accounts.data?.accounts.find((account) => account.id === requestedAccountId)
    : undefined;
  const requestedDuplicates =
    requestedAccount &&
    accounts.data?.accountSemantics.possibleDuplicateGroups.some((group) =>
      group.accountIds.includes(requestedAccount.id),
    );
  const linkedEditor = linkedSnapshot?.id === requestedAccountId ? linkedSnapshot : null;
  const manual = requestedAccountId === null ? manualDialog : null;
  const comparing =
    manual?.kind === "compare"
      ? manual.account
      : !linkedEditor && requestedDuplicates
        ? requestedAccount
        : null;
  const editing =
    manual?.kind === "edit"
      ? manual.account
      : (linkedEditor ?? (requestedDuplicates ? null : requestedAccount));
  const dialogScope = useRef({ editing, comparing, requestedAccountId });
  dialogScope.current = { editing, comparing, requestedAccountId };
  useEffect(() => {
    if (requestedAccountId !== null) setManualDialog(null);
  }, [requestedAccountId]);
  useEffect(() => {
    setLinkedSnapshot((snapshot) => {
      if (snapshot?.id === requestedAccountId) return snapshot;
      return requestedAccount && !requestedDuplicates ? requestedAccount : null;
    });
  }, [requestedAccount, requestedAccountId, requestedDuplicates]);
  function clearRequestedAccount() {
    if (requestedAccountId === null) return;
    const next = new URLSearchParams(params);
    next.delete("accountId");
    setParams(next, { replace: true });
  }
  function openManual(kind: "edit" | "compare", account: FinanceAccount) {
    clearRequestedAccount();
    setManualDialog({ kind, account });
  }
  return (
    <div className="flex flex-col gap-5">
      <FloatingActionRegion align="end">
        <FloatingActions aria-label="Account actions">
          <FinanceCreateButton kind="account" />
        </FloatingActions>
      </FloatingActionRegion>
      <WorkspaceHeaderControls label="Account controls">
        {canImport ? (
          <Button
            asChild
            size="icon"
            variant="ghost"
            aria-label="Import records"
            title="Import records"
          >
            <Link to="/finances/imports">
              <HistoryIcon />
            </Link>
          </Button>
        ) : null}
      </WorkspaceHeaderControls>
      <section aria-label="Accounts" className="flex min-w-0 flex-col gap-3 px-1">
        <div className="flex min-w-0 flex-col gap-4">
          <FinanceSourceState label="Accounts" query={accounts} />
          {accounts.data ? (
            <>
              <MutationFeedback feedback={sync.feedback} />
              <MutationFeedback feedback={repair.feedback} />
              <AccountRepairs accounts={accounts.data.accounts} />
              {accounts.data.accounts.length ? (
                <FinanceAccountsView
                  accounts={accounts.data.accounts}
                  {...(me.data?.id ? { ownerId: me.data.id } : {})}
                  duplicateGroups={accounts.data.accountSemantics.possibleDuplicateGroups}
                  onEdit={(account) => openManual("edit", account)}
                  onCompareDuplicates={(account) => openManual("compare", account)}
                  attentionAction={(account, iconOnly = false) => (
                    <>
                      {financeAccountNeedsConnectionAttention(account) ? (
                        account.status === "needs_reauth" ? (
                          <PlaidConnectButton
                            {...([
                              "finance_account_disconnected",
                              "finance_account_legacy_disconnected",
                            ].includes(account.synchronization.failureCode ?? "")
                              ? {}
                              : { accountId: account.id })}
                            label={`Reconnect ${account.name}`}
                            iconOnly={iconOnly}
                            onConnected={() => refreshFinancePosition(client)}
                          />
                        ) : (
                          <>
                            {account.synchronization.failureCode === "plaid_account_history_gap" &&
                            account.currencyCode === "USD" ? (
                              <Button
                                asChild
                                size={iconOnly ? "icon-sm" : "sm"}
                                variant={iconOnly ? "ghost" : "outline"}
                              >
                                <Link
                                  to="/finances/spending"
                                  aria-label={`Check statements for ${account.name}`}
                                >
                                  {iconOnly ? (
                                    <HistoryIcon aria-hidden="true" />
                                  ) : (
                                    "Check statements"
                                  )}
                                </Link>
                              </Button>
                            ) : null}
                            <Button
                              size={iconOnly ? "icon-sm" : "sm"}
                              variant={iconOnly ? "ghost" : "outline"}
                              aria-label={iconOnly ? `Sync ${account.name}` : undefined}
                              disabled={sync.isPending}
                              onClick={() => sync.mutate(account.id)}
                            >
                              {iconOnly ? <RefreshIcon aria-hidden="true" /> : "Sync account"}
                            </Button>
                          </>
                        )
                      ) : null}
                      {financeAccountRepairAvailable(account) ? (
                        <Button
                          size={iconOnly ? "icon-sm" : "sm"}
                          variant={iconOnly ? "ghost" : "outline"}
                          aria-label={iconOnly ? `Repair ${account.name}` : undefined}
                          disabled={repair.isPending}
                          onClick={() => repair.mutate(account.id)}
                        >
                          {iconOnly ? <HistoryIcon aria-hidden="true" /> : "Repair account"}
                        </Button>
                      ) : null}
                    </>
                  )}
                />
              ) : (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>No accounts tracked</EmptyTitle>
                    <EmptyDescription>
                      Connect a bank, import records, or track an account manually.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </>
          ) : null}
        </div>
      </section>
      {comparing && accounts.data ? (
        <AccountDuplicateDialog
          account={comparing}
          key={comparing.id}
          candidates={accounts.data.accounts.filter((candidate) =>
            accounts.data.accountSemantics.possibleDuplicateGroups.some(
              (group) =>
                group.accountIds.includes(comparing.id) && group.accountIds.includes(candidate.id),
            ),
          )}
          onClose={() => {
            if (
              dialogScope.current.comparing?.id !== comparing.id ||
              dialogScope.current.requestedAccountId !== requestedAccountId
            )
              return;
            setManualDialog(null);
            clearRequestedAccount();
          }}
        />
      ) : null}
      {editing ? (
        <AccountEditor
          account={editing}
          accounts={accounts.data?.accounts ?? []}
          key={`${editing.id}:${editing.updatedAt}`}
          onClose={() => {
            if (
              dialogScope.current.editing !== editing ||
              dialogScope.current.requestedAccountId !== requestedAccountId
            )
              return;
            reloadGeneration.current += 1;
            setManualDialog(null);
            setLinkedSnapshot(null);
            clearRequestedAccount();
          }}
          onReload={async () => {
            const generation = ++reloadGeneration.current;
            const result = await accounts.refetch();
            if (
              reloadGeneration.current !== generation ||
              dialogScope.current.editing !== editing ||
              dialogScope.current.requestedAccountId !== requestedAccountId
            )
              return;
            const latest = result.data?.accounts.find((item) => item.id === editing.id);
            if (!result.isError && latest) {
              if (manual?.kind === "edit") setManualDialog({ kind: "edit", account: latest });
              else setLinkedSnapshot(latest);
            }
          }}
        />
      ) : null}
    </div>
  );
}

function AccountKindField({
  value,
  onChange,
}: {
  value: FinanceAccountKind;
  onChange: (kind: FinanceAccountKind) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor="account-kind">Account kind</FieldLabel>
      <NativeSelect
        name="kind"
        id="account-kind"
        onChange={(event) => onChange(event.target.value as FinanceAccountKind)}
        value={value}
      >
        <NativeSelectOption value="cash">Cash</NativeSelectOption>
        <NativeSelectOption value="investment">Investments</NativeSelectOption>
        <NativeSelectOption value="debt">Debt</NativeSelectOption>
        <NativeSelectOption value="other">Other assets</NativeSelectOption>
      </NativeSelect>
    </Field>
  );
}

function AccountEditor({
  account,
  accounts,
  onClose,
  onReload,
}: {
  account: FinanceAccount;
  accounts: readonly FinanceAccount[];
  onClose: () => void;
  onReload: () => Promise<void>;
}) {
  const client = useQueryClient();
  const [name, setName] = useState(account.name);
  const [institution, setInstitution] = useState(account.institution);
  const [kind, setKind] = useState(account.kind);
  const [role, setRole] = useState<FinanceAccountRole | null>(account.confirmedRole ?? null);
  const [parentAccountId, setParentAccountId] = useState(account.parentAccountId ?? null);
  const structure = financeAccountRoleEdit(account, accounts, { role, kind, parentAccountId });
  const [ownership, setOwnership] = useState(account.ownershipType);
  const [share, setShare] = useState(
    account.ownershipShare === null ? "" : String(account.ownershipShare * 100),
  );
  const [currencyCode, setCurrencyCode] = useState("");
  const canSetCurrency = isFinanceExportProvider(account.provider) && account.currencyCode === null;
  const [included, setIncluded] = useState(account.includeInPlanning);
  const [balance, setBalance] = useState(account.balance === null ? "" : String(account.balance));
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const lastAttempt = useRef<{ payload: string; key: string } | null>(null);
  const disconnectKey = useRef<string | null>(null);
  const ownershipShare =
    ownership === "individual" ? 1 : ownership === "unknown" ? null : Number(share) / 100;
  const manualBalance = balance.trim() === "" ? null : Number(balance);
  const changes = {
    expectedUpdatedAt: account.updatedAt,
    ...(canSetCurrency && currencyCode ? { currencyCode } : {}),
    ...(included !== account.includeInPlanning ? { includeInPlanning: included } : {}),
    ...(institution.trim() !== account.institution ? { institution: institution.trim() } : {}),
    ...structure.changes,
    ...(name.trim() !== account.name ? { name: name.trim() } : {}),
    ...(ownership !== account.ownershipType || ownershipShare !== account.ownershipShare
      ? { ownershipType: ownership, ownershipShare }
      : {}),
    ...(account.provider === "manual" && manualBalance !== account.balance
      ? { balance: manualBalance }
      : {}),
  };
  const hasChanges = Object.keys(changes).length > 1;
  const save = useFeedbackMutation({
    feedback: { action: "save this account", safeToRetry: false, form: true },
    mutationFn: async () => {
      const payload = JSON.stringify(changes);
      if (lastAttempt.current?.payload !== payload)
        lastAttempt.current = { payload, key: crypto.randomUUID() };
      const input: UpdateFinanceAccountInput = {
        ...changes,
        idempotencyKey: lastAttempt.current.key,
      };
      return requireFinanceMutationResult(await api.updateFinanceAccount(account.id, input));
    },
    onError: (error) => {
      if (isConfirmedFinanceMutationFailure(error)) lastAttempt.current = null;
      void refreshFinancePosition(client);
    },
    onSuccess: async () => {
      await refreshFinancePosition(client);
      onClose();
    },
  });
  const disconnect = useFeedbackMutation({
    feedback: { action: "disconnect this account", safeToRetry: false, form: false },
    mutationFn: async () => {
      disconnectKey.current ??= crypto.randomUUID();
      return requireFinanceMutationResult(
        await api.disconnectFinanceAccount(account.id, {
          idempotencyKey: disconnectKey.current,
        }),
      );
    },
    onError: (error) => {
      if (isConfirmedFinanceMutationFailure(error)) disconnectKey.current = null;
      void refreshFinancePosition(client);
    },
    onSuccess: async () => {
      await refreshFinancePosition(client);
      onClose();
    },
  });
  const canDisconnect =
    account.provider === "plaid" &&
    account.synchronization.failureCode !== "finance_account_disconnected" &&
    account.synchronization.failureCode !== "finance_account_legacy_disconnected";
  const validShare =
    ownership !== "joint" ||
    (share.trim() !== "" &&
      Number.isFinite(Number(share)) &&
      Number(share) > 0 &&
      Number(share) <= 100);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending && !disconnect.isPending) onClose();
      }}
    >
      <DialogContent data-finance-dialog data-finance-size="default">
        <DialogHeader>
          <DialogTitle>Edit account</DialogTitle>
          <DialogDescription>
            Correct how {account.name} contributes to your financial position.
          </DialogDescription>
        </DialogHeader>
        <div data-responsive-slot="layout">
          <FeedbackForm
            feedback={save.feedback}
            className="flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (validShare && hasChanges && !structure.problem) save.mutate();
            }}
          >
            <ResponsiveDialogBody>
              <BankAccount account={account} />
              <FieldSet disabled={save.isPending}>
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="account-name">Account name</FieldLabel>
                    <Input
                      name="name"
                      id="account-name"
                      maxLength={160}
                      onChange={(event) => setName(event.target.value)}
                      required
                      value={name}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="account-institution">Institution</FieldLabel>
                    <Input
                      name="institution"
                      id="account-institution"
                      maxLength={160}
                      onChange={(event) => setInstitution(event.target.value)}
                      required
                      value={institution}
                    />
                  </Field>
                  {!role && <AccountKindField onChange={setKind} value={kind} />}
                  <Field>
                    <FieldLabel htmlFor="account-role">Account role</FieldLabel>
                    <NativeSelect
                      id="account-role"
                      name="role"
                      value={role ?? ""}
                      onChange={(event) => setRole(event.target.value as FinanceAccountRole)}
                    >
                      {!role && (
                        <NativeSelectOption value="" disabled>
                          Choose
                        </NativeSelectOption>
                      )}
                      {financeAccountRoleOptions.map(({ value, label }) => (
                        <NativeSelectOption key={value} value={value}>
                          {label}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  {role === "vault" && (
                    <Field>
                      <FieldLabel htmlFor="parent-account">Parent account</FieldLabel>
                      <NativeSelect
                        id="parent-account"
                        name="parentAccountId"
                        disabled={!structure.parents.length}
                        value={structure.selectedParent ?? ""}
                        onChange={(event) => setParentAccountId(event.target.value)}
                      >
                        <NativeSelectOption value="" disabled>
                          Choose
                        </NativeSelectOption>
                        {structure.parents.map(({ value, label }) => (
                          <NativeSelectOption key={value} value={value}>
                            {label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                  )}
                  {structure.problem && <FieldDescription>{structure.problem}</FieldDescription>}
                  <Field>
                    <FieldLabel htmlFor="account-ownership">Ownership</FieldLabel>
                    <NativeSelect
                      name="ownershipType"
                      id="account-ownership"
                      onChange={(event) =>
                        setOwnership(event.target.value as FinanceAccountOwnershipType)
                      }
                      value={ownership}
                    >
                      <NativeSelectOption value="unknown">Needs confirmation</NativeSelectOption>
                      <NativeSelectOption value="individual">Individual</NativeSelectOption>
                      <NativeSelectOption value="joint">Joint</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  {ownership === "joint" ? (
                    <Field>
                      <FieldLabel htmlFor="account-share">Your ownership share (%)</FieldLabel>
                      <Input
                        name="ownershipShare"
                        id="account-share"
                        min="0.01"
                        max="100"
                        step="0.01"
                        type="number"
                        required
                        value={share}
                        onChange={(event) => setShare(event.target.value)}
                      />
                      <FieldDescription>
                        Only this share contributes to your personal position.
                      </FieldDescription>
                    </Field>
                  ) : null}
                  <Field orientation="horizontal">
                    <Switch
                      checked={included}
                      id="account-included"
                      onCheckedChange={(checked) => setIncluded(checked === true)}
                    />
                    <FieldLabel htmlFor="account-included">Include in planning</FieldLabel>
                  </Field>
                  {canSetCurrency && (
                    <Field>
                      <FieldLabel htmlFor="export-currency">Currency code</FieldLabel>
                      <Input
                        id="export-currency"
                        name="currencyCode"
                        maxLength={3}
                        value={currencyCode}
                        pattern="[A-Z]{3}"
                        placeholder="USD"
                        onChange={(event) => setCurrencyCode(event.target.value.toUpperCase())}
                      />
                      <FieldDescription>
                        Check your export first. Setting a currency applies it to every record
                        without one and can’t be undone here.
                      </FieldDescription>
                    </Field>
                  )}
                  {account.provider === "manual" ? (
                    <Field>
                      <FieldLabel htmlFor="account-balance">Balance</FieldLabel>
                      <CurrencyInput
                        name="balance"
                        id="account-balance"
                        currencyCode={account.currencyCode}
                        min={Number.NEGATIVE_INFINITY}
                        value={balance}
                        onValueChange={setBalance}
                      />
                      <FieldDescription>
                        Leave blank when the balance is unavailable.
                      </FieldDescription>
                    </Field>
                  ) : null}
                </FieldGroup>
              </FieldSet>

              {save.feedback?.kind === "conflict" ? (
                <Button onClick={() => void onReload()} size="sm" type="button" variant="outline">
                  Reload account
                </Button>
              ) : null}
            </ResponsiveDialogBody>
            <DialogFooter>
              {canDisconnect ? (
                <Button
                  disabled={save.isPending || disconnect.isPending}
                  onClick={() => setConfirmingDisconnect(true)}
                  type="button"
                  variant="destructive"
                >
                  Stop tracking account
                </Button>
              ) : null}
              <Button
                disabled={save.isPending || disconnect.isPending}
                onClick={onClose}
                type="button"
                variant="outline"
              >
                Cancel
              </Button>
              <Button disabled={save.isPending || !hasChanges || !!structure.problem} type="submit">
                {save.isPending ? "Saving account…" : "Save account"}
              </Button>
            </DialogFooter>
          </FeedbackForm>
          <Dialog
            open={confirmingDisconnect}
            onOpenChange={(open) => {
              if (!disconnect.isPending) setConfirmingDisconnect(open);
            }}
          >
            <DialogContent data-finance-dialog data-finance-size="default">
              <DialogHeader>
                <DialogTitle>Stop tracking {account.name}?</DialogTitle>
                <DialogDescription>
                  nohmi will stop using this account locally and keep its ledger history. Other
                  accounts at this institution stay connected, so Plaid may continue sending this
                  account's data through their shared connection. This does not revoke access at
                  your institution. Reconnecting later requires your consent.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  disabled={disconnect.isPending}
                  onClick={() => setConfirmingDisconnect(false)}
                  type="button"
                  variant="outline"
                >
                  Keep connected
                </Button>
                <Button
                  disabled={disconnect.isPending}
                  onClick={() => disconnect.mutate()}
                  type="button"
                  variant="destructive"
                >
                  {disconnect.isPending ? "Stopping…" : "Stop tracking account"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ManualAccountEditor({ onClose }: { onClose: () => void }) {
  const session = usePreferenceSession(useQueryClient());
  return (
    <SettingsFeedbackContext.Provider value={true}>
      <ManualAccountForm key={session.epoch} onClose={onClose} />
    </SettingsFeedbackContext.Provider>
  );
}

function ManualAccountForm({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [institution, setInstitution] = useState("");
  const [kind, setKind] = useState<FinanceAccountKind>("cash");
  const [balance, setBalance] = useState("");
  const [provider, setProvider] = useState<"manual" | "venmo" | "paypal" | "zelle">("manual");
  const [currencyCode, setCurrencyCode] = useState("");
  const create = useManualCreation(
    {
      kind: "account",
      input: {
        balance: balance.trim() === "" ? null : Number(balance),
        currencyCode: currencyCode.trim() || null,
        institution: institution.trim(),
        kind,
        name: name.trim(),
        provider,
      },
    },
    onClose,
    () => refreshFinancePosition(client),
  );
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open && !create.isPending) onClose();
      }}
    >
      <ResponsiveDialogContent data-finance-dialog data-finance-size="default">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Track account manually</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Record a balance you maintain yourself.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <FeedbackForm
          feedback={create.feedback}
          className="flex min-h-0 flex-col gap-5 overflow-hidden"
          onSubmit={(event) => {
            event.preventDefault();
            create.submit();
          }}
        >
          <ResponsiveDialogBody>
            <FieldSet disabled={create.isPending}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="new-account-name">Account name</FieldLabel>
                  <Input
                    name="name"
                    id="new-account-name"
                    maxLength={160}
                    onChange={(event) => setName(event.target.value)}
                    required
                    value={name}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="new-account-institution">Institution</FieldLabel>
                  <Input
                    name="institution"
                    id="new-account-institution"
                    maxLength={160}
                    onChange={(event) => setInstitution(event.target.value)}
                    required
                    value={institution}
                  />
                </Field>
                <AccountKindField value={kind} onChange={setKind} />
                <Field>
                  <FieldLabel htmlFor="new-account-source">Records from</FieldLabel>
                  <NativeSelect
                    name="provider"
                    id="new-account-source"
                    value={provider}
                    onChange={(event) => setProvider(event.target.value as typeof provider)}
                  >
                    <NativeSelectOption value="manual">Entered by hand</NativeSelectOption>
                    <NativeSelectOption value="paypal">PayPal CSV exports</NativeSelectOption>
                    <NativeSelectOption value="venmo">Venmo CSV exports</NativeSelectOption>
                    <NativeSelectOption value="zelle">Zelle CSV exports</NativeSelectOption>
                  </NativeSelect>
                  {provider !== "manual" && (
                    <FieldDescription>
                      Import transactions from this service’s CSV exports. Balances won’t sync
                      automatically.
                    </FieldDescription>
                  )}
                </Field>
                <Field>
                  <FieldLabel htmlFor="new-account-currency">Currency code</FieldLabel>
                  <Input
                    id="new-account-currency"
                    name="currencyCode"
                    value={currencyCode}
                    maxLength={3}
                    pattern="[A-Z]{3}"
                    placeholder="EUR"
                    onChange={(event) => setCurrencyCode(event.target.value.toUpperCase())}
                  />
                  <FieldDescription>
                    Use a three-letter currency code. Leave blank if unknown.
                  </FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="new-account-balance">Balance</FieldLabel>
                  <CurrencyInput
                    currencyCode={/^[A-Z]{3}$/.test(currencyCode) ? currencyCode : null}
                    name="balance"
                    id="new-account-balance"
                    min={Number.NEGATIVE_INFINITY}
                    value={balance}
                    onValueChange={setBalance}
                  />
                  <FieldDescription>Leave blank when the balance is unavailable.</FieldDescription>
                </Field>
              </FieldGroup>
            </FieldSet>
          </ResponsiveDialogBody>

          <ResponsiveDialogFooter className="flex-row justify-end">
            {create.previous}
            <Button disabled={create.isPending} onClick={onClose} type="button" variant="outline">
              Cancel
            </Button>
            <Button disabled={create.isPending} type="submit">
              {create.isPending ? "Adding account…" : create.label}
            </Button>
          </ResponsiveDialogFooter>
        </FeedbackForm>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
