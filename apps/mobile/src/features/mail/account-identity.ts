import { idSchema, type MailSetupAccount } from "@personal-os/domain";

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

export function accountName(accounts: MailSetupAccount[], account: MailSetupAccount) {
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

/** Prefer a familiar label in the inbox menu, disambiguating duplicate account names. */
export function inboxName(accounts: MailSetupAccount[], account: MailSetupAccount) {
  return searchAccount(accounts, account.label)?.accountId === account.accountId
    ? account.label
    : accountName(accounts, account);
}

/** A persisted view requires current, positive read evidence for every pinned inbox. */
export function canRestoreMailView(
  accounts: MailSetupAccount[],
  ids: readonly string[],
  scope: MailSetupAccount[] = accounts,
) {
  return (
    scope.some((row) => ids.includes(row.accountId)) &&
    ids.every((id) =>
      accounts.some(
        (row) =>
          row.accountId === id &&
          row.capabilities?.read === "available" &&
          row.health?.state !== "reconnect" &&
          row.historyCoverage !== "stale",
      ),
    )
  );
}
