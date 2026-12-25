import type {
  FinanceMailAccountAnswer,
  FinanceMailAccountFind,
  FinanceMailAccountKind,
  FinanceMailAccounts,
  FinanceMailScan,
  FinanceMailScanMailbox,
} from "@personal-os/domain";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { byDisplayName } from "../../lib/display-order";
import { spacing, useTheme } from "../../theme";
import { useBankLink } from "./bank-link";
import { useCurrentSession } from "./budget-write";
import { useFinance } from "./data";
import { confirmedRejection, rejectionReason } from "./mutations";
import { canLinkBank } from "./plaid-link";
import { formatRecordedDay } from "./presentation";
import { Choice, card, Hint, Lead, Page, type PageProps } from "./setup-pieces";

type Common = Omit<PageProps, "title" | "next" | "nextLabel" | "children">;

const kindLabel: Record<FinanceMailAccountKind, string> = {
  credit_card: "Credit card",
  checking: "Checking",
  savings: "Savings",
  loan: "Loan",
  investment: "Investment account",
  account: "Account",
};

/** How a find is named on its card and in its toast. */
export const mailFindName = (find: FinanceMailAccountFind) =>
  `${find.institution} ${kindLabel[find.kind].toLowerCase()}${find.last4 ? ` ••${find.last4}` : ""}`;

const answerCopy: Record<Exclude<FinanceMailAccountAnswer, "connected">, string> = {
  not_mine: "isn’t yours",
  closed: "is closed",
};

type Scan =
  | { state: "ask" }
  | { state: "looking" }
  | { state: "ready"; result: FinanceMailAccounts }
  | { state: "failed"; result?: FinanceMailAccounts };

/** How often the page reads the look's progress while it runs and the page is open. */
export const mailScanPollMs = 4_000;

const providerName: Record<FinanceMailScanMailbox["provider"], string> = {
  google: "Gmail",
  icloud: "iCloud Mail",
};

/** A mailbox's name; its address tells two of the same kind apart. */
export function mailboxName(
  mailbox: FinanceMailScanMailbox,
  all: readonly FinanceMailScanMailbox[],
) {
  const name = providerName[mailbox.provider];
  return all.filter((other) => other.provider === mailbox.provider).length > 1
    ? `${name} (${mailbox.address})`
    : name;
}

const count = (value: number) => value.toLocaleString("en-US");

/** Where a running look has got to in one mailbox, as plain state. */
export function mailboxProgress(
  mailbox: FinanceMailScanMailbox,
  all: readonly FinanceMailScanMailbox[],
) {
  const name = mailboxName(mailbox, all);
  if (mailbox.state === "done" && mailbox.capped && mailbox.total !== null)
    return `Looked through the newest ${count(mailbox.examined)} of about ${count(mailbox.total)} emails in ${name}`;
  if (mailbox.state === "done")
    return `Looked through ${count(mailbox.examined)} ${mailbox.examined === 1 ? "email" : "emails"} in ${name}`;
  if (mailbox.total === null) return `Starting on ${name}…`;
  return `Looked through ${count(mailbox.examined)} of about ${count(mailbox.total)} emails in ${name}`;
}

const running = (scan: FinanceMailScan | null) =>
  scan?.state === "queued" || scan?.state === "running";

/**
 * Accounts nohmi found in connected Mail that no linked bank covers: statements and alerts from a
 * bank or card. Each is linked through Plaid, or marked not yours or closed so it isn't asked again.
 */
export function MailAccountsStep({ common, next }: { common: Common; next: () => void }) {
  const { api, timezone } = useFinance();
  const current = useCurrentSession();
  const link = useBankLink();
  const t = useTheme();
  const [scan, setScan] = useState<Scan>({ state: "ask" });
  const [answering, setAnswering] = useState<string | null>(null);

  const request = useRef(0);
  useEffect(
    () => () => {
      request.current += 1;
    },
    [],
  );
  function advance() {
    request.current += 1;
    next();
  }

  /** Mailboxes whose failure has been told already, by look and mailbox. */
  const told = useRef(new Set<string>());

  /** Retain per-account recovery state even when every mailbox is unavailable. */
  function show(result: FinanceMailAccounts) {
    const look = result.scan;
    if (look?.state === "failed") {
      // Told once: not again when each failed mailbox was already told by name.
      const failed = look.mailboxes.filter((mailbox) => mailbox.state === "failed");
      const alreadyTold =
        failed.length > 0 &&
        failed.every((mailbox) => told.current.has(`${look.id}:${mailbox.mailAccountId}`));
      if (!told.current.has(look.id) && !alreadyTold)
        actionToast("Mail check incomplete").error({
          description:
            "Check each account’s Mail access below. Reconnect only accounts marked for reconnection. You can skip this check.",
        });
      told.current.add(look.id);
      for (const mailbox of look.mailboxes) told.current.add(`${look.id}:${mailbox.mailAccountId}`);
      setScan({ state: "failed", result });
      return;
    }
    // One mailbox failing is told once, by name; the others carry on.
    for (const mailbox of look?.mailboxes ?? []) {
      const key = `${look?.id}:${mailbox.mailAccountId}`;
      if (mailbox.state !== "failed" || told.current.has(key)) continue;
      told.current.add(key);
      const name = mailboxName(mailbox, look?.mailboxes ?? []);
      actionToast(
        mailbox.failure === "reconnect"
          ? `Couldn’t look in ${name}. Reconnect it in Settings.`
          : "Mail check incomplete",
      ).error(
        mailbox.failure === "reconnect"
          ? undefined
          : {
              description: `Couldn’t verify coverage in ${name}. Mail access or sender verification may be unavailable.`,
            },
      );
    }
    setScan({ state: "ready", result });
  }

  async function look() {
    const id = ++request.current;
    setScan({ state: "looking" });
    try {
      const result = await api.scanFinanceMailAccounts();
      if (current() && id === request.current) show(result);
    } catch (error) {
      if (!current() || id !== request.current) return;
      setScan({ state: "failed" });
      actionToast(
        confirmedRejection(error)
          ? `Couldn’t look in Mail.${rejectionReason(error)}`
          : "Couldn’t look in Mail. Check your connection and try again.",
      ).error();
    }
  }

  // While the look runs, its progress and finds are read again every few seconds.
  const lookRunning = scan.state === "ready" && running(scan.result.scan);
  const [reads, setReads] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reads` re-arms the timer after each read.
  useEffect(() => {
    if (!lookRunning) return;
    const id = request.current;
    const timer = setTimeout(() => {
      void api
        .getFinanceMailAccounts()
        .then((result) => {
          if (current() && id === request.current) show(result);
        })
        .catch(() => {
          // A missed read is tried again on the next tick; the look itself carries on.
        })
        .finally(() => {
          if (current()) setReads((n) => n + 1);
        });
    }, mailScanPollMs);
    return () => clearTimeout(timer);
  }, [lookRunning, reads]);

  /** Re-reads the finds without searching Mail again, after a link or an Undo. */
  async function reread() {
    try {
      const result = await api.getFinanceMailAccounts();
      if (current()) show(result);
    } catch {
      // The list on screen stays as it was; the next visit reads it again.
    }
  }

  async function answer(find: FinanceMailAccountFind, value: "not_mine" | "closed") {
    if (answering) return;
    setAnswering(find.id);
    const name = mailFindName(find);
    const id = actionToast("Saving…").loading();
    try {
      const result = await api.answerFinanceMailAccount(find.id, {
        revision: find.revision,
        answer: value,
      });
      if (!current()) return void dismissToast(id);
      setScan((before) =>
        (before.state === "ready" || before.state === "failed") && before.result
          ? {
              ...before,
              result: {
                ...before.result,
                finds: before.result.finds.filter((row) => row.id !== find.id),
              },
            }
          : before,
      );
      let used = false;
      actionToast(`Noted: ${name} ${answerCopy[value]}`).success({
        id,
        duration: 10_000,
        action: {
          label: "Undo",
          onClick: () => {
            if (used) return;
            used = true;
            void undo(result.find);
          },
        },
      });
    } catch (error) {
      if (!current()) return void dismissToast(id);
      const rejected = confirmedRejection(error);
      actionToast(
        rejected
          ? `Not saved.${rejectionReason(error)}`
          : "Couldn’t confirm this was saved. Try again.",
      ).error({ id });
      if (rejected && error.status === 409) void reread();
    } finally {
      if (current()) setAnswering(null);
    }
  }

  async function undo(find: FinanceMailAccountFind) {
    const id = actionToast("Undoing…").loading();
    try {
      await api.answerFinanceMailAccount(find.id, { revision: find.revision, answer: null });
      actionToast(`${mailFindName(find)} is back on the list`).success({ id });
    } catch (error) {
      actionToast(
        confirmedRejection(error)
          ? `Not undone.${rejectionReason(error)}`
          : "Couldn’t confirm it was undone. Check again in setup.",
      ).error({ id });
    } finally {
      // The page may have moved on; whatever it shows next reads the saved answers.
      void reread();
    }
  }

  async function connect() {
    await link.start();
    // A linked bank answers its own find; the list is read again whatever the outcome.
    await reread();
  }

  const result = scan.state === "ready" || scan.state === "failed" ? scan.result : undefined;
  const retryable = scan.state === "failed" && !scan.result;
  const finds = result?.finds ?? [];
  const progress = scan.state === "ready" && running(scan.result.scan) ? scan.result.scan : null;
  const progressLines = (progress?.mailboxes ?? [])
    .filter((mailbox) => mailbox.state !== "failed")
    .map((mailbox) => mailboxProgress(mailbox, progress?.mailboxes ?? []));
  const completed = !progress ? result : null;
  const incomplete =
    completed?.scan?.mailboxes.filter((row) => row.state === "failed" || row.capped) ?? [];
  const unchecked = completed?.uncheckedMailboxes ?? [];
  const linking = canLinkBank();
  if (scan.state === "ask")
    return (
      <Page
        {...common}
        title="Missed accounts"
        next={() => void look()}
        nextLabel="Check Mail"
        secondary={advance}
        secondaryLabel="Skip"
      >
        <Lead>Look in your Mail for accounts you haven’t connected?</Lead>
        <Hint>
          Banks and card companies email statements and alerts. nohmi can use them to spot an
          account you forgot, so its bills and balance aren’t missing. You decide what to link.
        </Hint>
        <Hint>
          nohmi looks for statements and alerts from the last year in up to 20 connected mailboxes
          at a time. nohmi can only use messages when your mail provider verifies the sender. Some
          connections don’t support this. Reconnecting does not add verification support.
        </Hint>
        <Hint>
          For each match, nohmi saves the bank, account type, last four digits if available, sender,
          mailbox, date, a thread reference and your answer. The scan doesn’t save message text.
        </Hint>
      </Page>
    );
  return (
    <Page
      {...common}
      title="Missed accounts"
      next={retryable ? () => void look() : advance}
      nextLabel={
        scan.state === "failed"
          ? retryable
            ? "Try again"
            : finds.length
              ? "Done"
              : "Skip"
          : finds.length
            ? "Done"
            : "Continue"
      }
      secondary={retryable ? advance : common.secondary}
      secondaryLabel={retryable ? "Skip" : common.secondaryLabel}
      disabled={common.disabled || scan.state === "looking" || link.pending}
    >
      {scan.state === "looking" || (progress && finds.length === 0) ? (
        <>
          <Lead>Looking in Mail…</Lead>
          <ActivityIndicator accessibilityLabel="Looking in Mail for bank and card accounts" />
          {progressLines.map((line) => (
            <Text key={line} style={{ color: t.secondary, fontSize: 15 }}>
              {line}
            </Text>
          ))}
          {progress && (
            <Hint>You can continue while nohmi looks. Anything it finds waits for you here.</Hint>
          )}
        </>
      ) : scan.state === "failed" && finds.length === 0 ? (
        <Lead>Look in Mail for accounts you haven’t linked?</Lead>
      ) : finds.length === 0 ? (
        <>
          <Lead>
            {completed?.mailConnected === false || completed?.scan === null
              ? "No mailboxes checked."
              : "No more accounts found in the mail we checked."}
          </Lead>
          <Hint>
            nohmi was looking for banks and cards you haven’t connected. There’s nothing to do here.
          </Hint>
        </>
      ) : (
        <>
          <Lead>
            {finds.length === 1
              ? "1 possible account to check."
              : `${finds.length} possible accounts to check.`}
          </Lead>
          <Hint>
            Your Mail mentions these, but they aren’t connected. Link the ones you still use. Mark
            the rest as closed or not yours, and nohmi stops asking.
          </Hint>
          {byDisplayName(finds, mailFindName).map((find) => (
            <View key={find.id} style={[card(t), { gap: spacing.md }]}>
              <View
                accessible
                accessibilityLabel={`${mailFindName(find)}, ${detail(find, timezone)}`}
              >
                <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>
                  {`${find.institution}${find.last4 ? ` ••${find.last4}` : ""}`}
                </Text>
                <Text style={{ color: t.secondary, fontSize: 14 }}>{detail(find, timezone)}</Text>
              </View>
              <View style={{ flexDirection: "row", gap: spacing.sm }}>
                {linking && (
                  <Choice
                    role="button"
                    label="Link it"
                    selected={false}
                    disabled={link.pending || answering !== null}
                    onPress={() => void connect()}
                  />
                )}
                <Choice
                  role="button"
                  label="Not mine"
                  selected={false}
                  disabled={answering !== null}
                  onPress={() => void answer(find, "not_mine")}
                />
                <Choice
                  role="button"
                  label="Closed"
                  selected={false}
                  disabled={answering !== null}
                  onPress={() => void answer(find, "closed")}
                />
              </View>
            </View>
          ))}
          {progress ? (
            <>
              <ActivityIndicator accessibilityLabel="Still looking in Mail" />
              {progressLines.map((line) => (
                <Text key={line} style={{ color: t.secondary, fontSize: 15 }}>
                  {line}
                </Text>
              ))}
              <Hint>You can continue while nohmi looks. Anything it finds waits for you here.</Hint>
            </>
          ) : (
            <Hint>Leave one for now and nohmi asks again next time.</Hint>
          )}
        </>
      )}
      {incomplete.map((mailbox) => (
        <Hint key={mailbox.mailAccountId}>
          {`${providerName[mailbox.provider]} (${mailbox.address})`}
          {mailbox.capped
            ? " · Only some messages checked"
            : mailbox.failure === "reconnect"
              ? " · Reconnect in Settings"
              : " · Verification or Mail access unavailable"}
        </Hint>
      ))}
      {unchecked.length > 0 && <Hint>Not checked this time · {unchecked.join(", ")}</Hint>}
      {(unchecked.length > 0 || incomplete.some((mailbox) => mailbox.capped)) && (
        <Choice
          role="button"
          label="Check Mail again"
          selected={false}
          disabled={link.pending || answering !== null}
          onPress={() => void look()}
        />
      )}
    </Page>
  );
}

function detail(find: FinanceMailAccountFind, timezone: string | undefined) {
  return `${kindLabel[find.kind]} · from ${find.sender} on ${formatRecordedDay(find.receivedAt, timezone)}`;
}
