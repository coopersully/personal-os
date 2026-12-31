import type { FinanceAccount } from "@personal-os/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { editorActionsOptions } from "../../components/editor-header";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { relativeTime } from "../../components/when";
import { useTheme } from "../../theme";
import { AccountActions, useAccountActions } from "./account-actions";
import { accountKindLabel, accountStructure } from "./account-kind";
import { AccountPreferences } from "./account-preferences";
import { useAccountTile } from "./accounts";
import { needsBankSignIn, ReconnectBank } from "./bank-link";
import { useCategoryIcon } from "./category-look";
import { categoryLabel } from "./category-presentation";
import { csvFed, csvSourceLabel } from "./csv-import";
import { useFinanceRead } from "./data";
import { DroppedAccounts, droppedAccounts } from "./dropped-account";
import { InstitutionLogo } from "./institution-logo";
import { wholeMoney } from "./money-pictures";
import { trackingStopped } from "./mutations";
import { canLinkBank } from "./plaid-link";
import {
  financeLabel,
  formatLocalDate,
  formatMoney,
  recordAmount,
  reviewEditsCategory,
  transactionAmount,
} from "./presentation";
import { PushedPage } from "./pushed-page";
import { IconTile, moneyTone, SheetRow, SheetSection } from "./sheet";
import { Transactions } from "./spending";
import { activeAllocations, isSplit } from "./splits";
import { TransactionActions } from "./transaction-actions";
import { TransactionCategory } from "./transaction-category";
import { TransactionNotes } from "./transaction-notes";
import { RefundSuggestion } from "./transaction-refund";
import {
  Card,
  Copy,
  FinanceRow,
  FinanceScreen,
  financeReads,
  Metric,
  ReadState,
  Section,
} from "./ui";

/** One account's read, and what else is known about it. */
function useAccountRecord(id: string) {
  const query = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const account = query.data?.accounts.find((item) => item.id === id);
  const structure = accountStructure(query.data?.accounts ?? []);
  const parent = query.data?.accounts.find(
    (item) => item.id === structure.get(id)?.parentAccountId,
  );
  const duplicates = query.data?.accountSemantics?.possibleDuplicateGroups?.some((group) =>
    group.accountIds.includes(id),
  );
  const dropped = droppedAccounts(account ? [account] : []).length > 0;
  const stopped = !!account && trackingStopped(account);
  return { query, account, structure, parent, duplicates: !!duplicates, dropped, stopped };
}
type AccountRecord = ReturnType<typeof useAccountRecord>;

/** What the account holds or owes. Its cents are in the rows below. */
export function accountPicture(
  { account, structure, parent }: Pick<AccountRecord, "account" | "structure" | "parent">,
  state: "loading" | "failed" | "missing",
): PictureProps {
  const plain = { palette: picturePalette.fog, art: null, artHeight: 44 };
  if (!account)
    return {
      ...plain,
      ...(state === "loading" && { palette: picturePalette.checking, waiting: true }),
      title: {
        loading: "Opening your account",
        failed: "I couldn’t load this account",
        missing: "This account is gone",
      }[state],
      detail: state === "missing" ? "It may have been removed." : undefined,
    };
  const { balance, currencyCode } = account;
  const kind = parent
    ? `Vault inside ${parent.name}`
    : accountKindLabel(account, structure.get(account.id));
  const debt = account.kind === "debt" && balance !== null;
  const detail = [
    debt ? kind : null,
    account.institution,
    account.accountMask ? `••${account.accountMask}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  if (balance === null) return { ...plain, title: "No balance yet", detail: `${kind} · ${detail}` };
  return {
    ...plain,
    palette: account.kind === "cash" ? picturePalette.okay : picturePalette.ground,
    titleSize: "small",
    // A card paid past zero holds the person's money.
    title: !debt ? kind : balance < 0 ? "In credit" : "You owe",
    figure: wholeMoney(debt ? Math.abs(balance) : balance, currencyCode),
    detail,
  };
}

/** Where the balance comes from and how fresh it is, in one line. */
function accountSource({ account, dropped, stopped }: AccountRecord & { account: FinanceAccount }) {
  if (csvFed(account))
    return { title: "Added by CSV import", detail: csvSourceLabel(account.provider) };
  if (account.provider === "manual")
    return { title: "Kept by hand", detail: "Edit it to change the balance" };
  const seen = account.lastSyncedAt ? relativeTime(account.lastSyncedAt) : null;
  const last = seen ? `Last updated ${seen}` : "Never updated";
  if (stopped) return { title: "Not tracked any more", detail: "Its history stays here" };
  if (dropped) return { title: "Not shared by your bank", detail: last };
  if (account.status === "needs_reauth") return { title: "Updates are paused", detail: last };
  if (!seen) return { title: "Not updated yet", detail: `Waiting for ${account.institution}` };
  return account.synchronization && account.synchronization.state !== "current"
    ? { title: "Waiting for an update", detail: last }
    : { title: `Updated ${seen}`, detail: `From ${account.institution}` };
}

/** One account on iPhone: its balance, anything it needs, then its transactions. */
function AccountPicturePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const record = useAccountRecord(id);
  const { query, account, structure, duplicates, dropped } = record;
  const [listMenu, setListMenu] = useState<readonly RowAction[]>([]);
  const actions = useAccountActions(account, duplicates);
  const tile = useAccountTile(structure);
  const source = account && accountSource({ ...record, account });
  return (
    <PushedPage
      title={account?.name ?? "Account"}
      menu={[...listMenu, ...actions]}
      parent="/finances/accounts"
    >
      <PictureScreen
        tabBar={false}
        refreshScope={financeReads}
        picture={accountPicture(
          record,
          query.isPending ? "loading" : query.isError ? "failed" : "missing",
        )}
      >
        <ReadState query={query}>
          {account && source && (
            <>
              {dropped && <DroppedAccounts accounts={[account]} />}
              <AccountPreferences key={account.id} account={account}>
                {!dropped && needsBankSignIn(account) && canLinkBank() && (
                  <ReconnectBank account={account} />
                )}
                <SheetRow {...source} leading={<IconTile {...tile(account)} />} />
                {account.synchronization?.failureCode === "plaid_account_history_gap" && (
                  <SheetRow
                    title="Some history is missing"
                    detail={account.synchronization.message}
                    leading={<IconTile icon="attention" tone={moneyTone.gold} />}
                  />
                )}
                {account.synchronization?.failureCode === "plaid_account_history_gap" &&
                  account.currencyCode === "USD" && (
                    <SheetRow
                      title="Check statements"
                      leading={<IconTile icon="receipt" tone={moneyTone.gray} />}
                      onPress={() =>
                        router.push({
                          pathname: "/finances/spending",
                          params: { mode: "Statements" },
                        })
                      }
                    />
                  )}
                {account.balance !== null && !Number.isInteger(account.balance) && (
                  <SheetRow
                    title="Exact balance"
                    value={formatMoney(account.balance, account.currencyCode)}
                    leading={<IconTile icon="finances" tone={moneyTone.leaf} />}
                  />
                )}
                {duplicates && (
                  <SheetRow
                    title="Review possible duplicate"
                    detail="Check for unique history before you stop tracking an account."
                    leading={<IconTile icon="categoryLayers" tone={moneyTone.gold} />}
                    onPress={() =>
                      router.push({ pathname: "/finance-account-duplicate", params: { id } })
                    }
                  />
                )}
                {!!account.notes && (
                  <SheetRow
                    title="Notes for nohmi"
                    detail={account.notes}
                    leading={<IconTile icon="note" tone={moneyTone.gray} />}
                  />
                )}
              </AccountPreferences>
              <SheetSection title="Transactions">
                <Transactions accountId={id} onMenu={setListMenu} />
              </SheetSection>
            </>
          )}
        </ReadState>
      </PictureScreen>
    </PushedPage>
  );
}

export function FinanceAccountScreen() {
  return hasPictures ? <AccountPicturePage /> : <AccountPage />;
}
function AccountPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { query, account, structure, parent, duplicates, dropped, stopped } = useAccountRecord(id);
  return (
    <FinanceScreen title={account?.name ?? "Account"}>
      <ReadState query={query}>
        {account ? (
          <>
            <AccountActions account={account} duplicate={duplicates} />
            <Metric
              label={account.institution}
              value={
                csvFed(account) && account.balance == null
                  ? "Not set"
                  : formatMoney(account.balance, account.currencyCode)
              }
              hint={[
                parent
                  ? `Vault inside ${parent.name}`
                  : accountKindLabel(account, structure.get(id)),
                account.accountMask ? `••${account.accountMask}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <InstitutionLogo account={account} />
            </Metric>
            {dropped && <DroppedAccounts accounts={[account]} />}
            <Card rows>
              {!dropped && needsBankSignIn(account) && !canLinkBank() && (
                <FinanceRow
                  title="Reconnect on your iPhone"
                  subtitle={`Open nohmi there, then Finances, Accounts, ${account.name}.`}
                  icon="attention"
                />
              )}
              <FinanceRow
                centered
                title="Source"
                value={
                  csvFed(account)
                    ? csvSourceLabel(account.provider)
                    : financeLabel(account.provider)
                }
                icon="finances"
              />
              {csvFed(account) ? (
                // Kept by hand: there is no connection whose status or sync time could be shown.
                <FinanceRow centered title="Records" value="Added by CSV import" icon="receipt" />
              ) : (
                <>
                  <FinanceRow
                    centered
                    title="Status"
                    value={
                      stopped
                        ? "Not tracked"
                        : dropped
                          ? "Not shared"
                          : financeLabel(account.status)
                    }
                    valueTone={
                      !stopped && account.status === "needs_reauth" ? "attention" : undefined
                    }
                    accessibilityHint={
                      !stopped && !dropped && account.status === "needs_reauth"
                        ? "Reconnect this account to refresh its data."
                        : undefined
                    }
                    icon="attention"
                  />
                  {!dropped && <ReconnectBank account={account} />}
                  {account.synchronization?.failureCode === "plaid_account_history_gap" && (
                    <>
                      <Copy>{account.synchronization.message}</Copy>
                      {account.currencyCode === "USD" && (
                        <FinanceRow
                          title="Check statements"
                          icon="receipt"
                          onPress={() => router.push("/finances/spending")}
                        />
                      )}
                    </>
                  )}
                  <FinanceRow
                    centered
                    title="Updated"
                    valueTone={
                      account.status !== "manual" &&
                      (!account.lastSyncedAt ||
                        (account.synchronization && account.synchronization.state !== "current"))
                        ? "attention"
                        : undefined
                    }
                    value={account.lastSyncedAt ? relativeTime(account.lastSyncedAt) : "Not synced"}
                    icon="clock"
                  />
                </>
              )}
              {duplicates ? (
                <FinanceRow
                  title="Review possible duplicate"
                  subtitle="Check for unique history before you stop tracking an account."
                  onPress={() =>
                    router.push({ pathname: "/finance-account-duplicate", params: { id } })
                  }
                />
              ) : null}
              {account.notes ? (
                <FinanceRow title="Notes for nohmi" subtitle={account.notes} icon="note" />
              ) : null}
              <AccountPreferences key={account.id} account={account} />
            </Card>
            <Section title="Transactions">
              <Transactions accountId={id} />
            </Section>
          </>
        ) : (
          <Copy secondary>This account is unavailable.</Copy>
        )}
      </ReadState>
    </FinanceScreen>
  );
}
export function FinanceTransactionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <FinanceTransactionDetail id={id} />;
}
/**
 * One transaction: amount in its own currency, posting state, source account, category and
 * splits. Opened from the native screen (`/finance-transaction?id=`) and from the canonical
 * browser link (`/finances/transactions?transactionId=`).
 */
export function FinanceTransactionDetail({ id }: { id: string }) {
  const categoryIcon = useCategoryIcon();
  const t = useTheme();
  const query = useFinanceRead(["transaction", id], (api) => api.getFinanceTransaction(id), !!id);
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const reviews = useFinanceRead(
    ["reviews", id],
    (api) => api.getFinanceReviewQueue(50, undefined, id),
    !!id,
  );
  const item = query.data?.data;
  // One part is an ordinary categorized transaction, not a split.
  const splits = item && isSplit(item) ? activeAllocations(item) : [];
  const categories = useFinanceRead(
    ["categories"],
    (api) => api.getFinanceCategories(),
    splits.length > 0,
  );
  const openReviews =
    reviews.data?.filter((entry) => entry.transaction.id === id && entry.status !== "resolved") ??
    [];
  const review = openReviews.find(reviewEditsCategory);
  const account = accounts.data?.accounts.find((entry) => entry.id === item?.accountId);
  return (
    <FinanceScreen title={item?.merchant ?? "Transaction"}>
      {/* Without a loaded record the bar offers nothing rather than an empty control. */}
      {item ? (
        <TransactionActions
          item={item}
          manualAccount={item.manualEntry === true || account?.provider === "manual"}
        />
      ) : (
        <Stack.Screen options={editorActionsOptions("Transaction actions", [], t)} />
      )}
      <ReadState query={query}>
        {item ? (
          <>
            <Metric
              label={financeLabel(item.direction)}
              value={
                item.direction === "transfer"
                  ? transactionAmount(item)
                  : recordAmount(item.amount, item.currencyCode)
              }
              hint={item.pending ? "Pending" : "Posted"}
            />
            <ReadState query={reviews}>{null}</ReadState>
            <Card rows>
              <FinanceRow
                centered
                title="Date"
                value={formatLocalDate(item.date)}
                icon="calendar"
                accessibilityHint={
                  item.manualEntry === true || account?.provider === "manual"
                    ? "Change the date"
                    : undefined
                }
                onPress={
                  item.manualEntry === true || account?.provider === "manual"
                    ? () =>
                        router.push({
                          pathname: "/finance-transaction-edit",
                          params: { id: item.id, field: "date" },
                        })
                    : undefined
                }
              />
              <ReadState query={accounts}>
                <FinanceRow
                  centered
                  title="Account"
                  value={account?.name ?? "Unavailable"}
                  icon="finances"
                />
              </ReadState>
              <TransactionCategory key={item.id} item={item} review={review} />
              {openReviews
                .filter((entry) => entry.id !== review?.id)
                .map((entry) => (
                  <FinanceRow
                    key={entry.id}
                    title={financeLabel(entry.reason)}
                    subtitle={entry.rationale ?? undefined}
                    onPress={() =>
                      router.push({
                        pathname: "/finance-chat-reference",
                        params: { kind: "review_case", id: entry.id },
                      })
                    }
                  />
                ))}
              {item.categoryRationale && (
                <View style={{ paddingVertical: 12 }}>
                  <Copy secondary>{item.categoryRationale}</Copy>
                </View>
              )}
            </Card>
            <Card rows>
              <RefundSuggestion record={item} />
              <FinanceRow
                title="Message Finances"
                subtitle="Discuss this transaction"
                icon="mail"
                onPress={() =>
                  router.navigate({
                    pathname: "/finances/assistant",
                    params: { view: "Conversation", transactionId: id },
                  })
                }
              />
              <TransactionNotes key={item.id} item={item} />
            </Card>
            {splits.length > 0 && (
              <Section title="Splits">
                <Card rows>
                  {splits.map((allocation) => {
                    const name = categories.data?.find(
                      (category) => category.id === allocation.categoryId,
                    )?.name;
                    return (
                      <FinanceRow
                        key={allocation.id}
                        title={name ? categoryLabel(name) : "Category"}
                        icon={categoryIcon(name ?? "Category")}
                        subtitle={financeLabel(allocation.treatment)}
                        value={recordAmount(allocation.amount, item.currencyCode)}
                      />
                    );
                  })}
                </Card>
              </Section>
            )}
          </>
        ) : (
          <Copy secondary>This transaction is unavailable.</Copy>
        )}
      </ReadState>
    </FinanceScreen>
  );
}
