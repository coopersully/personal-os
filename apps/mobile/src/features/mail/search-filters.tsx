import {
  formatMailSearch,
  idSchema,
  type MailSetupAccount,
  mailSearchDateError,
  parseMailSearch,
} from "@personal-os/domain";
import { useState } from "react";
import { Modal, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Action, Field, ToggleRow } from "../../components/forms/form-rows";
import { KeyboardSheetBody } from "../../components/keyboard-scroll-view";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";
import type { MailScope } from "./logic";

/** A typed account can narrow the displayed selection, never expand it. */
export function searchAccounts(
  accounts: MailSetupAccount[],
  scope: MailScope,
  selected?: readonly string[],
) {
  return accounts.filter((account) => {
    if (selected?.length && !selected.includes(account.accountId)) return false;
    if (scope.kind === "mailbox")
      return account.mailboxes.some((box) => box.id === scope.mailboxId);
    if (scope.kind === "scheduled")
      return account.mailboxes.some((box) => scope.mailboxIds.includes(box.id));
    return true;
  });
}

export function searchAccount(accounts: MailSetupAccount[], value: string) {
  const key = value.trim().toLowerCase();
  if (!key) return undefined;
  const exact = accounts.find((row) => row.accountId === key);
  if (exact || idSchema.safeParse(key).success) return exact;
  const matches = accounts.filter((row) =>
    [row.label, row.email].some((field) => field?.toLowerCase() === key),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function accountName(accounts: MailSetupAccount[], account: MailSetupAccount) {
  const unique = [account.email, account.label].find(
    (value) => value && searchAccount(accounts, value)?.accountId === account.accountId,
  );
  if (unique) return unique;
  const base = account.email ?? account.label;
  const provider = { google: "Gmail", icloud: "iCloud", imap: "IMAP" }[account.provider];
  const peers = accounts.filter(
    (row) =>
      row.accountId !== account.accountId &&
      row.provider === account.provider &&
      (row.email ?? row.label).toLowerCase() === base.toLowerCase(),
  );
  if (!peers.length) return `${base} · ${provider}`;
  // Extend only as far as needed to distinguish two otherwise identical names.
  let length = 4;
  while (
    length < account.accountId.length &&
    peers.some((peer) => peer.accountId.slice(-length) === account.accountId.slice(-length))
  )
    length++;
  return `${base} · ${provider} · …${account.accountId.slice(-length)}`;
}

/** Display a familiar identity while the route and request retain the stable account ID. */
export function searchResultLabel(accounts: MailSetupAccount[], query: string) {
  const search = parseMailSearch(query);
  const chosen = accounts.find((row) => row.accountId === search.account.toLowerCase());
  if (!chosen) return query;
  return formatMailSearch({ ...search, account: accountName(accounts, chosen) });
}

export function incompleteSearch(accounts: MailSetupAccount[], query: string) {
  const account = parseMailSearch(query).account;
  if (account) return searchAccount(accounts, account)?.historyCoverage !== "traversed";
  return !accounts.length || accounts.some((row) => row.historyCoverage !== "traversed");
}

export function MailSearchFilters({
  query,
  accounts,
  apply,
  close,
  timeZone,
}: {
  query: string;
  accounts: MailSetupAccount[];
  apply: (query: string) => void;
  close: () => void;
  timeZone: string;
}) {
  const t = useTheme();
  const [search, set] = useState(() => parseMailSearch(query));
  const resolved = searchAccount(accounts, search.account);
  const next = formatMailSearch({ ...search, account: resolved?.accountId ?? search.account });
  const chosen = accounts.find((row) => row.accountId === search.account.toLowerCase());
  const error =
    mailSearchDateError(search) ??
    (search.account.trim() && !resolved ? "Choose an account from the list." : null) ??
    (next.length > 200 ? "Use 200 characters or fewer." : null) ??
    (parseMailSearch(next).text !== search.text.trim()
      ? "Remove line breaks or control characters from Keywords."
      : null);
  return (
    <Modal visible presentationStyle="pageSheet" animationType="slide" onRequestClose={close}>
      <SettingsAccentProvider workspace="mail">
        <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }}>
          <SheetHeader
            title="Search filters"
            onClose={close}
            trailing={<Action label="Apply" disabled={!!error} onPress={() => apply(next)} />}
          />
          <KeyboardSheetBody contentContainerStyle={{ paddingHorizontal: spacing.page }}>
            <Field
              label="Keywords"
              value={search.text}
              onChangeText={(text) => set({ ...search, text })}
              autoCorrect={false}
            />
            <Field
              label="From"
              value={search.from}
              onChangeText={(from) => set({ ...search, from })}
              placeholder="Name or email"
              autoCorrect={false}
              autoCapitalize="none"
            />
            <Field
              label="Filename"
              value={search.filename}
              onChangeText={(filename) => set({ ...search, filename })}
              placeholder="invoice.pdf"
              autoCorrect={false}
              autoCapitalize="none"
            />
            <ToggleRow
              label="Has attachment"
              value={search.attachment}
              onChange={(attachment) => set({ ...search, attachment })}
            />
            <Field
              label="On or after"
              value={search.after}
              onChangeText={(after) => set({ ...search, after })}
              placeholder="YYYY-MM-DD"
              maxLength={10}
            />
            <Field
              label="Before"
              value={search.before}
              onChangeText={(before) => set({ ...search, before })}
              placeholder="YYYY-MM-DD"
              maxLength={10}
            />
            <Text style={{ color: t.secondary, fontSize: 13 }}>Dates use {timeZone}.</Text>
            <Field
              label="Account"
              value={chosen ? accountName(accounts, chosen) : search.account}
              onChangeText={(account) => set({ ...search, account })}
              placeholder="Selected inboxes"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {accounts.map((account) => (
                <Action
                  key={account.accountId}
                  label={accountName(accounts, account)}
                  onPress={() => set({ ...search, account: account.accountId })}
                />
              ))}
            </View>
            {error && <Text style={{ color: t.secondary }}>{error}</Text>}
            <Action
              label="Clear filters"
              onPress={() => set({ ...parseMailSearch(""), text: search.text })}
            />
          </KeyboardSheetBody>
        </SafeAreaView>
      </SettingsAccentProvider>
    </Modal>
  );
}
