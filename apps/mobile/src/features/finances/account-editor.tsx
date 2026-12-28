import { isConflict } from "@personal-os/api-client";
import {
  type FinanceAccount,
  type FinanceAccountKind,
  type FinanceAccountRole,
  financeAccountRoleEdit,
  financeAccountRoleOptions,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { Text, TextInput, type TextInputProps, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Alert } from "../../components/alert";
import { editorDismissOptions } from "../../components/editor-header";
import { EnumChoice } from "../../components/forms/enum-choice";
import { formRow, PaddedSurfaceRows } from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace, useFormKeyboardOffset } from "../../components/forms/form-save";
import { useKeepEdits } from "../../components/forms/use-keep-edits";
import { SettingLabel } from "../../components/settings-row-content";
import { useMounted } from "../../lib/use-mounted";
import { spacing, useTheme } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { LookRow } from "../appearance/look-editor";
import { type CreationChoice, useFinanceCreation } from "./creation-intent";
import { type CsvProvider, csvFed, csvProviders } from "./csv-import";
import { useCurrentSession } from "./current-session";
import { useFinance, useFinanceRead } from "./data";
import { ManualCreationGate } from "./manual-creation";
import { confirmedRejection, parseBalance } from "./mutations";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState } from "./ui";

const kinds: readonly { value: FinanceAccountKind; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "investment", label: "Investments" },
  { value: "debt", label: "Debt" },
  { value: "other", label: "Other" },
];

type AccountSource = "manual" | CsvProvider;
const sources: readonly { value: AccountSource; label: string }[] = [
  { value: "manual", label: "Entered by hand" },
  ...Object.entries(csvProviders).map(([value, label]) => ({
    value: value as CsvProvider,
    label: `${label} CSV exports`,
  })),
];

export function TextRow({
  label,
  correction,
  ...input
}: TextInputProps & { label: string; correction?: string }) {
  const t = useTheme();
  return (
    <View>
      <View style={formRow}>
        {/* A browser reads `flex: 0` alone as no width, which stacks the label a letter a line. */}
        <SettingLabel style={{ flex: 0, flexShrink: 0, flexBasis: "auto" }}>{label}</SettingLabel>
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={correction}
          placeholderTextColor={t.secondary}
          {...input}
          style={{
            flex: 1,
            // A browser's field is never narrower than about 20 letters unless told it may be.
            minWidth: 0,
            minHeight: 32,
            padding: 0,
            textAlign: "right",
            fontSize: 17,
            color: correction ? t.destructive : t.ink,
          }}
        />
      </View>
      {correction ? (
        // The correction is written out so an invalid field is not signalled by colour alone.
        <Text
          style={{
            color: t.destructive,
            fontSize: 13,
            textAlign: "right",
            paddingHorizontal: spacing.lg,
            paddingBottom: spacing.sm,
          }}
        >
          {correction}
        </Text>
      ) : null}
    </View>
  );
}

/** The currency most of the person's accounts are held in. */
function usualCurrency(accounts: readonly FinanceAccount[]) {
  const counts = new Map<string, number>();
  for (const { currencyCode } of accounts)
    if (currencyCode) counts.set(currencyCode, (counts.get(currencyCode) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "USD";
}

function AccountForm({
  record,
  accounts = [],
}: {
  record: FinanceAccount | null;
  accounts?: readonly FinanceAccount[];
}) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const keyboardOffset = useFormKeyboardOffset();
  // Keep the reviewed revision with the draft; background refresh never overwrites edits.
  const [snapshot] = useState(record);
  const creation = useFinanceCreation();
  const previous = creation.previous;
  const latestSave = useRef<(choice: CreationChoice) => void>(() => {});
  const manual = !snapshot || snapshot.provider === "manual";
  const [name, setName] = useState(snapshot?.name ?? "");
  const [institution, setInstitution] = useState(snapshot?.institution ?? "");
  const [kind, setKind] = useState<FinanceAccountKind>(snapshot?.kind ?? "cash");
  const [role, setRole] = useState<FinanceAccountRole | null>(snapshot?.confirmedRole ?? null);
  const [parentAccountId, setParentAccountId] = useState(snapshot?.parentAccountId ?? null);
  const structure = snapshot
    ? financeAccountRoleEdit(snapshot, accounts, { role, kind, parentAccountId })
    : null;
  // Where a new account's records come from: entered by hand, or CSV exports of one service.
  const [provider, setProvider] = useState<AccountSource>("manual");
  const byHand = snapshot ? snapshot.provider === "manual" : provider === "manual";
  const [typedCurrency, setCurrency] = useState<string | null>(null);
  // Money without a currency can't be added to anything, so a new account starts with one.
  const currency = typedCurrency ?? (!snapshot && byHand ? usualCurrency(accounts) : "");
  const [balance, setBalance] = useState(snapshot?.balance == null ? "" : String(snapshot.balance));
  const look = useRecordLook("finance_account", snapshot?.id);
  const [edited, setEdited] = useState(false);
  const [pending, setPending] = useState(false);
  useKeepEdits(edited && !pending);
  const lock = useRef(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const active = useMounted();
  const current = useCurrentSession();
  const edit = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      set(value);
      setEdited(true);
    };
  };
  const amount = parseBalance(balance);
  const canSetCurrency =
    !snapshot || ((byHand || csvFed(snapshot)) && snapshot.currencyCode === null);
  const invalidCurrency = !!currency && !/^[A-Z]{3}$/.test(currency);
  const missingCurrency = !snapshot && byHand && !currency;
  const invalidBalance = manual && amount === undefined;
  const invalid =
    !!structure?.problem ||
    !name.trim() ||
    !institution.trim() ||
    invalidBalance ||
    missingCurrency ||
    (canSetCurrency && invalidCurrency);
  const close = () =>
    edited
      ? Alert.alert("Discard changes?", "Unsaved edits will be lost.", [
          { text: "Keep editing", style: "cancel" },
          { text: "Discard", style: "destructive", onPress: () => router.back() },
        ])
      : router.back();
  const refresh = () => client.invalidateQueries({ queryKey: ["finances", owner] });

  async function create(id: string | number, choice?: CreationChoice) {
    const input = {
      balance: amount ?? null,
      currencyCode: currency || null,
      institution: institution.trim(),
      kind,
      name: name.trim(),
      provider,
    };
    await creation.save({ kind: "account", input }, id, (next) => latestSave.current(next), choice);
  }

  async function update(account: FinanceAccount, id: string | number) {
    const changes = {
      ...(name.trim() !== account.name ? { name: name.trim() } : {}),
      ...(institution.trim() !== account.institution ? { institution: institution.trim() } : {}),
      ...structure?.changes,
      ...(canSetCurrency && currency ? { currencyCode: currency } : {}),
      ...(manual && (amount ?? null) !== account.balance ? { balance: amount ?? null } : {}),
    };
    if (!Object.keys(changes).length) {
      actionToast("No changes to save").info({ id });
      router.back();
      return;
    }
    const payload = JSON.stringify({ ...changes, expectedUpdatedAt: account.updatedAt });
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: randomUUID() };
    try {
      const result = await api.updateFinanceAccount(account.id, {
        ...changes,
        expectedUpdatedAt: account.updatedAt,
        idempotencyKey: attempt.current.key,
      });
      if (!current()) return void dismissToast(id);
      attempt.current = null;
      if (result.outcome !== "completed") {
        if (result.outcome === "failed") actionToast(result.communication.headline).error({ id });
        else actionToast(result.communication.headline).info({ id });
        void refresh();
        return;
      }
      await refresh();
      if (!current()) return void dismissToast(id);
      actionToast("Account updated").success({ id });
      router.back();
    } catch (error) {
      if (!current()) return void dismissToast(id);
      if (confirmedRejection(error)) attempt.current = null;
      actionToast(
        isConflict(error)
          ? "This account changed elsewhere. Close and reopen it to review the latest version; your draft is still here."
          : confirmedRejection(error)
            ? "Couldn’t save this account. Your draft is still here."
            : "Couldn’t confirm the save. Your draft is still here. Check the account before retrying.",
      ).error({ id });
      // Rejected or unknown, the cached record may be stale: reopening must show the latest.
      void refresh();
    }
  }

  async function save(choice?: CreationChoice) {
    if (!creation.canStart(choice)) return;
    if (lock.current || !edited || invalid) return;
    lock.current = true;
    setPending(true);
    const id = actionToast(snapshot ? "Saving account…" : "Adding account…").loading(
      choice ? { id: choice.toastId, action: undefined } : undefined,
    );
    try {
      await (snapshot ? update(snapshot, id) : create(id, choice));
    } finally {
      lock.current = false;
      if (active.current) setPending(false);
    }
  }

  latestSave.current = save;
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          // The page heading below names the screen; the bar carries only dismissal.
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
      <FinanceScreen editor title={snapshot ? "Edit account" : "Add account"}>
        {previous && (
          <FinanceRow
            title="Review earlier account"
            onPress={() => router.push({ pathname: "/finance-account", params: { id: previous } })}
          />
        )}
        <Card rows>
          {/* Shared rows pad themselves; let them span the card so every row lines up. */}
          <PaddedSurfaceRows>
            <TextRow
              label="Name"
              value={name}
              onChangeText={edit(setName)}
              editable={!pending}
              maxLength={160}
              placeholder="Required"
            />
            {snapshot && (
              <LookRow record={look} name={name} fallback="finances" disabled={pending} colorless />
            )}
            <TextRow
              label="Institution"
              value={institution}
              onChangeText={edit(setInstitution)}
              editable={!pending}
              maxLength={160}
              placeholder="Required"
            />
            {!role && (
              <EnumChoice
                label="Account type"
                value={kind}
                disabled={pending}
                options={kinds}
                onChange={(value) => edit(setKind)(value as FinanceAccountKind)}
              />
            )}
            {snapshot && (
              <EnumChoice
                label="Account role"
                stacked={role === "vault"}
                value={role}
                {...(!role ? { valueLabel: "Choose" } : {})}
                disabled={pending}
                options={financeAccountRoleOptions}
                onChange={(value) => edit(setRole)(value as FinanceAccountRole)}
              />
            )}
            {role === "vault" && structure && (
              <EnumChoice
                label="Parent account"
                stacked
                value={structure.selectedParent}
                {...(!structure.selectedParent ? { valueLabel: "Choose" } : {})}
                disabled={pending || !structure.parents.length}
                options={structure.parents}
                onChange={edit(setParentAccountId)}
              />
            )}
            {!snapshot && (
              <EnumChoice
                label="Records from"
                icon="receipt"
                value={provider}
                disabled={pending}
                options={sources}
                onChange={(value) => edit(setProvider)(value as AccountSource)}
              />
            )}
            {canSetCurrency && (
              <TextRow
                label="Currency"
                value={currency}
                onChangeText={(value) => edit(setCurrency)(value.toUpperCase())}
                editable={!pending}
                correction={invalidCurrency ? "Use a three-letter code such as USD." : undefined}
                maxLength={3}
                autoCapitalize="characters"
                autoCorrect={false}
                placeholder={byHand ? "Required" : "Optional"}
              />
            )}
            {manual && (
              <TextRow
                label="Balance"
                value={balance}
                onChangeText={edit(setBalance)}
                editable={!pending}
                correction={invalidBalance ? "Enter an amount such as 2400.00." : undefined}
                keyboardType="numbers-and-punctuation"
                placeholder="Optional"
              />
            )}
          </PaddedSurfaceRows>
        </Card>
        {structure?.problem && <Copy secondary>{structure.problem}</Copy>}
        <Copy secondary>
          {!snapshot && byHand
            ? "Name, Institution and Currency are required. "
            : "Name and Institution are required. "}
          {!snapshot
            ? `An account you add holds a balance you maintain yourself. Leave Balance${byHand ? "" : " or Currency"} blank when unknown.${provider === "manual" ? " Choose PayPal, Venmo or Zelle under Records from to import that service’s CSV exports into it; a CSV can only be imported into an account of the same service." : ` Use Import CSV in this account’s actions to import ${csvProviders[provider]} exports.`}`
            : manual
              ? "Leave Balance blank when it is unavailable."
              : snapshot.provider === "plaid"
                ? "Balances for a connected account come from its institution."
                : "This account takes CSV imports from its service. Its balance is not edited here."}
        </Copy>
        {snapshot && canSetCurrency && (
          <Copy secondary>
            {byHand
              ? "Without a currency, this account can’t be added to your totals. "
              : "Check your export first. "}
            Setting a currency applies it to every record without one and can’t be undone here.
          </Copy>
        )}
        <View style={{ height: 80 }} />
      </FinanceScreen>
      <FormSaveSpace />
      <FormSave
        label={snapshot ? "Save changes" : "Add account"}
        workspace="finances"
        keyboardOffset={keyboardOffset}
        disabled={!edited || pending || invalid}
        onPress={() => void save()}
      />
    </View>
  );
}

/** Adds a manual account, or edits the identity of the account named by `id`. */
export function FinanceAccountEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { owner } = useFinance();
  const query = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const record = id ? query.data?.accounts.find((item) => item.id === id) : null;
  return (
    <ReadState query={query}>
      {record === undefined ? (
        <FinanceScreen title="Account">
          <Copy secondary>This account is unavailable.</Copy>
        </FinanceScreen>
      ) : record ? (
        <AccountForm
          key={JSON.stringify([owner, id])}
          record={record}
          accounts={query.data?.accounts ?? []}
        />
      ) : (
        <ManualCreationGate account>
          <AccountForm key={owner} record={null} accounts={query.data?.accounts ?? []} />
        </ManualCreationGate>
      )}
    </ReadState>
  );
}
