import type {
  FinanceMailAccountAnswer,
  FinanceMailAccountFind,
  FinanceMailAccountKind,
  FinanceMailAccounts,
} from "@personal-os/domain";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { toast } from "sonner-native";
import { spacing, useTheme } from "../../theme";
import { useBankLink } from "./bank-link";
import { useCurrentSession } from "./budget-write";
import { useFinance } from "./data";
import { confirmedRejection, rejectionReason } from "./mutations";
import { canLinkBank } from "./plaid-link";
import { formatLocalDate } from "./presentation";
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
  | { state: "looking" }
  | { state: "done"; result: FinanceMailAccounts }
  | { state: "failed" };

/**
 * Accounts nohmi found in connected Mail that no linked bank covers: statements and alerts from a
 * bank or card. Each is linked through Plaid, or marked not yours or closed so it isn't asked again.
 */
export function MailAccountsStep({ common, next }: { common: Common; next: () => void }) {
  const { api } = useFinance();
  const current = useCurrentSession();
  const link = useBankLink();
  const t = useTheme();
  const [scan, setScan] = useState<Scan>({ state: "looking" });
  const [answering, setAnswering] = useState<string | null>(null);
  const started = useRef(false);

  async function look() {
    setScan({ state: "looking" });
    try {
      const result = await api.scanFinanceMailAccounts();
      if (current()) setScan({ state: "done", result });
    } catch (error) {
      if (!current()) return;
      setScan({ state: "failed" });
      toast.error(
        confirmedRejection(error)
          ? `Couldn’t look in Mail.${rejectionReason(error)}`
          : "Couldn’t look in Mail. Check your connection and try again.",
      );
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void look();
  });

  /** Re-reads the finds without searching Mail again, after a link or an Undo. */
  async function reread() {
    try {
      const result = await api.getFinanceMailAccounts();
      if (current()) setScan({ state: "done", result });
    } catch {
      // The list on screen stays as it was; the next visit reads it again.
    }
  }

  async function answer(find: FinanceMailAccountFind, value: "not_mine" | "closed") {
    if (answering) return;
    setAnswering(find.id);
    const name = mailFindName(find);
    const id = toast.loading("Saving…");
    try {
      const result = await api.answerFinanceMailAccount(find.id, {
        revision: find.revision,
        answer: value,
      });
      if (!current()) return void toast.dismiss(id);
      setScan((before) =>
        before.state === "done"
          ? {
              state: "done",
              result: {
                ...before.result,
                finds: before.result.finds.filter((row) => row.id !== find.id),
              },
            }
          : before,
      );
      let used = false;
      toast.success(`Noted: ${name} ${answerCopy[value]}`, {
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
      if (!current()) return void toast.dismiss(id);
      const rejected = confirmedRejection(error);
      toast.error(
        rejected
          ? `Not saved.${rejectionReason(error)}`
          : "Couldn’t confirm this was saved. Try again.",
        { id },
      );
      if (rejected && error.status === 409) void reread();
    } finally {
      if (current()) setAnswering(null);
    }
  }

  async function undo(find: FinanceMailAccountFind) {
    const id = toast.loading("Undoing…");
    try {
      await api.answerFinanceMailAccount(find.id, { revision: find.revision, answer: null });
      toast.success(`${mailFindName(find)} is back on the list`, { id });
    } catch (error) {
      toast.error(
        confirmedRejection(error)
          ? `Not undone.${rejectionReason(error)}`
          : "Couldn’t confirm it was undone. Check again in setup.",
        { id },
      );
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

  const finds = scan.state === "done" ? scan.result.finds : [];
  const linking = canLinkBank();
  return (
    <Page
      {...common}
      title="Missed accounts"
      next={scan.state === "failed" ? () => void look() : next}
      nextLabel={scan.state === "failed" ? "Try again" : finds.length ? "Done" : "Continue"}
      secondary={scan.state === "failed" ? next : common.secondary}
      secondaryLabel={scan.state === "failed" ? "Skip" : common.secondaryLabel}
      disabled={common.disabled || scan.state === "looking" || link.pending}
    >
      {scan.state === "looking" ? (
        <>
          <Lead>Looking in Mail…</Lead>
          <ActivityIndicator accessibilityLabel="Looking in Mail for bank and card accounts" />
          <Hint>
            nohmi reads statements and alerts from the last year. It keeps only the bank, the kind
            of account and its last four digits.
          </Hint>
        </>
      ) : scan.state === "failed" ? (
        <Lead>Look in Mail for accounts you haven’t linked?</Lead>
      ) : finds.length === 0 ? (
        <>
          <Lead>Nothing missing.</Lead>
          <Hint>Every bank and card in your Mail from the last year is linked.</Hint>
        </>
      ) : (
        <>
          <Lead>
            {finds.length === 1
              ? "Your Mail has 1 account that isn’t linked."
              : `Your Mail has ${finds.length} accounts that aren’t linked.`}
          </Lead>
          {finds.map((find) => (
            <View key={find.id} style={[card(t), { gap: spacing.md }]}>
              <View accessible accessibilityLabel={`${mailFindName(find)}, ${detail(find)}`}>
                <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>
                  {`${find.institution}${find.last4 ? ` ••${find.last4}` : ""}`}
                </Text>
                <Text style={{ color: t.secondary, fontSize: 14 }}>{detail(find)}</Text>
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
          <Hint>Leave one for now and nohmi asks again next time.</Hint>
        </>
      )}
    </Page>
  );
}

function detail(find: FinanceMailAccountFind) {
  return `${kindLabel[find.kind]} · from ${find.sender} on ${formatLocalDate(find.receivedAt.slice(0, 10))}`;
}
