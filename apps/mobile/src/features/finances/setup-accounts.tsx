import {
  type FinanceAccount,
  type FinanceAccountRole,
  type FinanceAccountStructure,
  type FinanceCategory,
  financeAccountParentRules,
  financeAccountRoleChoices,
  financeAccountRoleNames,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Linking, Pressable, Switch, Text, TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { useSwitchColors } from "../../components/switch-colors";
import { byDisplayName } from "../../lib/display-order";
import { spacing, useTheme } from "../../theme";
import { accountKindLabel, accountStructure, accountsInOrder } from "./account-kind";
import { useBankLink } from "./bank-link";
import { categoryLabel } from "./category-presentation";
import { useCurrentSession } from "./current-session";
import { useFinance } from "./data";
import { InstitutionLogo } from "./institution-logo";
import { confirmedRejection, rejectionReason } from "./mutations";
import { canLinkBank } from "./plaid-link";
import { formatMoney } from "./presentation";
import {
  Chip,
  Chips,
  card,
  financeSetupInk,
  financeSetupPrimary,
  financeSetupTint,
  Hint,
  Lead,
  Page,
  type PageProps,
  Question,
  TextButton,
} from "./setup-pieces";

/** The Finances chapter of the nohmi guide on the web. */
export const financeGuideUrl = "https://nohmi.xyz/docs/guide/#finances";

type Common = Omit<PageProps, "title" | "next" | "nextLabel" | "children">;

const balanceLine = (account: FinanceAccount) =>
  account.balance === null
    ? "Balance not in yet"
    : formatMoney(account.balance, account.currencyCode);

/** Screen 1: what nohmi does with a bank connection, then one button that connects. */
export function ConnectAccountsStep({ common }: { common: Common }) {
  const link = useBankLink();
  const t = useTheme();
  const available = canLinkBank();
  return (
    <Page
      {...common}
      title="Finances"
      next={() => (available ? void link.start() : router.push("/finances/accounts"))}
      nextLabel={available ? "Connect accounts" : "Open Accounts"}
      disabled={common.disabled || link.pending}
    >
      <Lead>Connect your accounts</Lead>
      <Hint>
        nohmi needs to read your balances and charges to work out your pay, your bills and what’s
        left to spend. You connect each bank through a service called Plaid.
      </Hint>
      <TrustLine
        icon="check"
        title="nohmi never sees your bank login."
        detail="You sign in on Plaid’s screen. Plaid gives nohmi read-only access."
      />
      <TrustLine
        icon="cancel"
        title="nohmi can’t move money."
        detail="It has no way to pay, transfer or withdraw. It reads balances and charges only."
      />
      <Hint>
        Pick every account: checking, savings, cards and loans. nohmi then reads up to a year of
        history while you answer a few questions.
      </Hint>
      <Pressable
        accessibilityRole="link"
        accessibilityHint="Opens the Finances guide in your browser"
        onPress={() =>
          void Linking.openURL(financeGuideUrl).catch(() =>
            actionToast("Couldn’t open the guide").error({ description: financeGuideUrl }),
          )
        }
        style={{ minHeight: 44, justifyContent: "center", alignSelf: "center" }}
      >
        <Text style={{ color: t.secondary, fontSize: 14, textDecorationLine: "underline" }}>
          How nohmi handles your money
        </Text>
      </Pressable>
    </Page>
  );
}

function TrustLine({
  icon,
  title,
  detail,
}: {
  icon: "check" | "cancel";
  title: string;
  detail: string;
}) {
  const t = useTheme();
  return (
    <View
      accessible
      style={{
        flexDirection: "row",
        gap: spacing.md,
        padding: spacing.md,
        borderRadius: 16,
        backgroundColor: financeSetupTint(t),
      }}
    >
      <Icon name={icon} size={20} color={financeSetupInk(t)} />
      <Text style={{ flex: 1, color: t.ink, fontSize: 15, lineHeight: 21 }}>
        <Text style={{ fontWeight: "700" }}>{title} </Text>
        {detail}
      </Text>
    </View>
  );
}

/** Screen 3: every account found, by bank, with vaults under the account they live in. */
export function AccountsFoundStep({
  common,
  accounts,
  next,
}: {
  common: Common;
  accounts: readonly FinanceAccount[];
  next: () => void;
}) {
  const t = useTheme();
  const link = useBankLink();
  const structure = accountStructure(accounts);
  const count = accounts.length;
  return (
    <Page {...common} title="Your accounts" next={next} nextLabel="Check each one">
      <Lead>{count === 1 ? "1 account found. Right?" : `${count} accounts found. All right?`}</Lead>
      <Hint>
        Check that every account you use is here: checking, savings, cards and loans. If one is
        missing, nohmi can’t count its money or charges. Next, you tell nohmi what each one is for.
      </Hint>
      <View style={[card(t), { gap: spacing.md }]}>
        {accountsInOrder(accounts, structure).map(({ account, parent }) => (
          <View
            key={account.id}
            accessible
            accessibilityLabel={[
              account.name,
              accountKindLabel(account, structure.get(account.id)),
              parent ? `inside ${parent.name}` : null,
              balanceLine(account),
            ]
              .filter(Boolean)
              .join(", ")}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: spacing.md,
              paddingLeft: parent ? spacing.lg : 0,
            }}
          >
            <InstitutionLogo account={account} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
                {account.accountMask ? `${account.name} ••${account.accountMask}` : account.name}
              </Text>
              <Text style={{ color: t.secondary, fontSize: 14 }}>
                {parent
                  ? `Vault inside ${parent.name}`
                  : accountKindLabel(account, structure.get(account.id))}
              </Text>
            </View>
            <Text style={{ color: t.ink, fontSize: 16 }}>{balanceLine(account)}</Text>
          </View>
        ))}
      </View>
      {canLinkBank() && (
        <Pressable
          accessibilityRole="button"
          disabled={link.pending}
          onPress={() => void link.start()}
          style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
        >
          <Text style={{ color: financeSetupInk(t), fontSize: 15, fontWeight: "600" }}>
            Missing one? Add another bank
          </Text>
        </Pressable>
      )}
    </Page>
  );
}

const noteSuggestions: Record<FinanceAccountRole | "default", readonly string[]> = {
  checking: ["Bills come out of here", "Shared with my partner"],
  savings: ["Emergency only", "Saving for something", "Shared with my partner"],
  vault: ["Emergency only", "Saving for something"],
  credit_card: ["Work pays some of this back", "Autopay in full", "Closing soon"],
  retirement: ["Through work", "Don’t count it as savings"],
  investment: ["Long term only", "Shared with my partner"],
  loan: ["Paying this off first", "Fixed payment"],
  other: ["Shared with my partner"],
  default: ["Shared with my partner"],
};

type Answer = {
  role: FinanceAccountRole | null;
  parentAccountId: string | null;
  purposeCategoryId: string | null;
  notes: string;
  yours: boolean;
};

function answerFrom(
  account: FinanceAccount,
  structure: FinanceAccountStructure | undefined,
): Answer {
  return {
    role: structure?.role ?? null,
    parentAccountId: structure?.parentAccountId ?? null,
    purposeCategoryId: account.purposeCategoryId ?? null,
    notes: account.notes ?? "",
    yours: account.includeInPlanning,
  };
}

/** What a save sends, given where the account started; null when nothing would change. */
export function accountChange(
  account: FinanceAccount,
  structure: FinanceAccountStructure | undefined,
  answer: Answer,
) {
  const change: Record<string, unknown> = {};
  // Confirming nohmi's guess is the point of the step, so an unconfirmed role is always sent.
  if (answer.role && (answer.role !== account.confirmedRole || !structure?.confirmed))
    change.role = answer.role;
  const parent = answer.role === "vault" ? answer.parentAccountId : null;
  if (parent !== (account.parentAccountId ?? null)) change.parentAccountId = parent;
  const purpose = answer.role === "credit_card" ? answer.purposeCategoryId : null;
  if (purpose !== (account.purposeCategoryId ?? null)) change.purposeCategoryId = purpose;
  const notes = answer.notes.trim() || null;
  if (notes !== (account.notes ?? null)) change.notes = notes;
  if (answer.yours !== account.includeInPlanning) change.includeInPlanning = answer.yours;
  if (answer.yours && account.ownershipType === "unknown") {
    change.ownershipType = "individual";
    change.ownershipShare = 1;
  }
  return Object.keys(change).length ? change : null;
}

/** The inverse of a saved change, for Undo: every field it touched, back as it was. */
function undoOf(account: FinanceAccount, change: Record<string, unknown>) {
  const back: Record<string, unknown> = {};
  if ("role" in change) back.role = account.confirmedRole ?? null;
  if ("parentAccountId" in change) back.parentAccountId = account.parentAccountId ?? null;
  if ("purposeCategoryId" in change) back.purposeCategoryId = account.purposeCategoryId ?? null;
  if ("notes" in change) back.notes = account.notes ?? null;
  if ("includeInPlanning" in change) back.includeInPlanning = account.includeInPlanning;
  if ("ownershipType" in change) {
    back.ownershipType = account.ownershipType;
    back.ownershipShare = account.ownershipShare;
  }
  // A role restored to "not confirmed" can't also restore the kind it set; keep it honest.
  if ("role" in change && account.confirmedRole === null) back.kind = account.kind;
  return back;
}

const purposeGroups = ["Spending", "Essential"];
/** Everyday spending first, then essentials, then the person's own categories. */
const purposeRank = (category: FinanceCategory) => {
  const rank = purposeGroups.indexOf(category.group);
  return rank === -1 ? purposeGroups.length : rank;
};

/** Screens 4 and 5: one account at a time, nohmi's answers filled in. */
export function AccountStep({
  common,
  account,
  position,
  total,
  accounts,
  categories,
  next,
}: {
  common: Common;
  account: FinanceAccount;
  position: number;
  total: number;
  accounts: readonly FinanceAccount[];
  categories: readonly FinanceCategory[];
  next: () => void;
}) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const current = useCurrentSession();
  const t = useTheme();
  const switchColors = useSwitchColors(financeSetupPrimary);
  const structures = accountStructure(accounts);
  const structure = structures.get(account.id);
  // Details can change planning and ownership while this step stays mounted.
  // Always display fresh untouched fields and never attach an edit to a newer version.
  const base = answerFrom(account, structure);
  const [edit, setEdit] = useState<{ revision: string; fields: Partial<Answer> } | null>(null);
  const answer = { ...base, ...edit?.fields };
  const stale = edit !== null && edit.revision !== account.updatedAt;

  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const keys = useRef(new Map<string, string>());
  const keyFor = (slot: string) => {
    const key = keys.current.get(slot) ?? randomUUID();
    keys.current.set(slot, key);
    return key;
  };
  const set = (patch: Partial<Answer>) =>
    setEdit((before) => {
      const fields = { ...before?.fields, ...patch };
      for (const key of Object.keys(fields) as (keyof Answer)[])
        if (fields[key] === base[key]) delete fields[key];
      return Object.keys(fields).length
        ? { revision: before?.revision ?? account.updatedAt, fields }
        : null;
    });
  const rules = financeAccountParentRules(accounts, account.id, {
    role: answer.role,
    kind: account.kind,
    parentAccountId: answer.parentAccountId,
  });
  const parents = accounts.filter((other) => rules.parentIds.has(other.id));
  const needsParent =
    answer.role === "vault" && !parents.some((row) => row.id === answer.parentAccountId);

  async function save() {
    if (stale || saving || needsParent || rules.problem) return;
    const change = accountChange(account, structure, answer);
    if (!change) return next();
    setSaving(true);
    const id = actionToast(`Saving ${account.name}…`).loading();
    // A retry of the same save reuses its key, so it can't apply twice.
    const slot = `save:${account.id}:${account.updatedAt}:${JSON.stringify(change)}`;
    try {
      const saved = await api.updateFinanceAccount(account.id, {
        ...change,
        expectedUpdatedAt: edit?.revision ?? account.updatedAt,
        idempotencyKey: keyFor(slot),
      });
      keys.current.delete(slot);
      if (!current()) return void dismissToast(id);
      void client.invalidateQueries({ queryKey: ["finances", owner] });
      if (saved.outcome !== "completed") {
        if (saved.outcome === "failed") actionToast(saved.communication.headline).error({ id });
        else actionToast(saved.communication.headline).info({ id });
        return;
      }
      // Undo applies only to the version this save produced, never over a later edit.
      const back = { ...undoOf(account, change), expectedUpdatedAt: saved.data.updatedAt };
      const undoSlot = `undo:${account.id}:${saved.data.updatedAt}`;
      let used = false;
      actionToast(`Saved ${account.name}`).success({
        id,
        action: {
          label: "Undo",
          onClick: () => {
            if (used) return;
            used = true;
            const undoId = actionToast(`Undoing ${account.name}…`).loading();
            void api
              .updateFinanceAccount(account.id, { ...back, idempotencyKey: keyFor(undoSlot) })
              .then((undone) => {
                keys.current.delete(undoSlot);
                if (undone.outcome === "completed")
                  actionToast(`${account.name} is back as it was`).success({ id: undoId });
                else
                  actionToast(`Not undone. ${undone.communication.headline}`).error({ id: undoId });
              })
              .catch((error: unknown) =>
                actionToast(
                  confirmedRejection(error)
                    ? `Not undone.${rejectionReason(error)}`
                    : "Couldn’t confirm it was undone. Check the account.",
                ).error({ id: undoId }),
              )
              .finally(() => void client.invalidateQueries({ queryKey: ["finances", owner] }));
          },
        },
      });
      next();
    } catch (error) {
      if (confirmedRejection(error)) keys.current.delete(slot);
      if (!current()) return void dismissToast(id);
      actionToast(
        confirmedRejection(error)
          ? `${account.name} not saved.${rejectionReason(error)}`
          : `Couldn’t confirm ${account.name} was saved. Try again; it won’t be saved twice.`,
      ).error({ id });
    } finally {
      if (current()) setSaving(false);
    }
  }

  const suggestions = noteSuggestions[answer.role ?? "default"];
  const lines = answer.notes.split("\n").map((line) => line.trim());
  const toggleNote = (note: string) =>
    set({
      notes: lines.includes(note)
        ? lines.filter((line) => line && line !== note).join("\n")
        : [...lines.filter(Boolean), note].join("\n"),
    });
  const query = search.trim().toLowerCase();
  // A card is for spending: money moving in or between accounts isn't a purpose.
  const purposeOptions = categories
    .filter((category) => category.group !== "Financial")
    .filter((category) => !query || categoryLabel(category.name).toLowerCase().includes(query))
    .sort((a, b) => purposeRank(a) - purposeRank(b))
    .slice(0, 8);
  const chosenPurpose = categories.find((category) => category.id === answer.purposeCategoryId);
  if (chosenPurpose && !purposeOptions.includes(chosenPurpose))
    purposeOptions.unshift(chosenPurpose);

  return (
    <Page
      {...common}
      title={`Account ${position} of ${total}`}
      next={() => void save()}
      nextLabel={position === total ? "Done" : "Next account"}
      disabled={common.disabled || saving || needsParent || stale || !!rules.problem}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        <InstitutionLogo account={account} />
        <View style={{ flex: 1 }}>
          <Lead>
            {account.accountMask ? `${account.name} ••${account.accountMask}` : account.name}
          </Lead>
          <Hint>{`${account.institution} · ${balanceLine(account)}`}</Hint>
        </View>
      </View>

      {stale && (
        <Question
          title="This account changed"
          detail="Use the latest details to discard your edits, then review this account again."
        >
          <TextButton label="Use latest details" onPress={() => setEdit(null)} />
        </Question>
      )}
      <Question
        title="What kind of account is it?"
        detail="This decides how nohmi counts it. Checking is money you spend. Savings and vaults are money you’re keeping. Cards and loans are money you owe."
      >
        <Chips
          options={financeAccountRoleChoices.map((role) => ({
            key: role,
            label: financeAccountRoleNames[role],
          }))}
          selected={answer.role}
          onSelect={(role) => set({ role: role as FinanceAccountRole })}
        />
        {!structure?.role && !answer.role && (
          <Hint>nohmi couldn’t tell from your bank. Pick one.</Hint>
        )}
      </Question>

      {rules.problem && <Hint>{rules.problem}</Hint>}
      {answer.role === "vault" && (
        <Question
          title="Inside which account?"
          detail="A vault is a labeled pot of money inside a bank account. nohmi counts it once, as part of the account you pick."
        >
          {parents.length ? (
            <Chips
              options={byDisplayName(parents, (parent) => parent.name).map((other) => ({
                key: other.id,
                label: other.name,
              }))}
              selected={answer.parentAccountId}
              onSelect={(parentAccountId) => set({ parentAccountId })}
            />
          ) : (
            <Hint>No account to put it in yet. Pick another kind or add the bank it’s at.</Hint>
          )}
        </Question>
      )}

      {answer.role === "credit_card" && (
        <Question
          title="What’s this card for?"
          detail="Pick what you mostly buy with it, or skip this. Each charge is still sorted by what it is; nohmi asks when one doesn’t fit."
        >
          {categories.length > 8 && (
            <TextInput
              accessibilityLabel="Search your categories"
              placeholder="Search your categories"
              placeholderTextColor={t.secondary}
              value={search}
              onChangeText={setSearch}
              style={{
                minHeight: 44,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: t.line,
                paddingHorizontal: 12,
                color: t.ink,
                fontSize: 16,
              }}
            />
          )}
          <Chips
            options={[
              { key: "", label: "A mix" },
              ...purposeOptions.map((category) => ({
                key: category.id,
                label: categoryLabel(category.name),
              })),
            ]}
            selected={answer.purposeCategoryId ?? ""}
            onSelect={(key) => set({ purposeCategoryId: key || null })}
          />
        </Question>
      )}

      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 44 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
            {answer.role === "credit_card" ? "This card is yours" : "This money is yours"}
          </Text>
          <Text style={{ color: t.secondary, fontSize: 14, lineHeight: 19 }}>
            {answer.role === "credit_card"
              ? "Turn this off for a work card your employer pays."
              : "It counts in your net worth: everything you own, less what you owe. Turn this off for money you only look after for someone else."}
          </Text>
        </View>
        <Switch
          accessibilityLabel={
            answer.role === "credit_card" ? "This card is yours" : "This money is yours"
          }
          value={answer.yours}
          onValueChange={(yours) => set({ yours })}
          {...switchColors}
        />
      </View>
      {answer.yours && account.ownershipType !== "joint" && (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: "/finance-account", params: { id: account.id } })}
          style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
        >
          <Text style={{ color: financeSetupInk(t), fontSize: 15, fontWeight: "600" }}>
            Shared with someone?
          </Text>
        </Pressable>
      )}

      <Question
        title="Notes for nohmi"
        detail="Optional. Anything your bank can’t tell nohmi, like what the money is for."
      >
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {suggestions.map((note) => (
            <Chip
              key={note}
              label={note}
              selected={lines.includes(note)}
              onPress={() => toggleNote(note)}
            />
          ))}
        </View>
        <TextInput
          accessibilityLabel={`Notes for nohmi about ${account.name}`}
          placeholder="Write your own"
          placeholderTextColor={t.secondary}
          value={answer.notes}
          onChangeText={(notes) => set({ notes: notes.slice(0, 2000) })}
          multiline
          style={{
            minHeight: 64,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: t.line,
            paddingHorizontal: 12,
            paddingVertical: 10,
            color: t.ink,
            fontSize: 16,
            textAlignVertical: "top",
          }}
        />
      </Question>
    </Page>
  );
}
