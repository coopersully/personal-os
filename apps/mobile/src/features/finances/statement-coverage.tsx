import {
  dateIn,
  type FinanceStatementAction,
  type FinanceStatementResult,
  isFinanceExportProvider,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { TextInput } from "react-native";
import { actionToast } from "../../components/action-toast";
import { byDisplayName } from "../../lib/display-order";
import { useTheme } from "../../theme";
import { useFinance, useFinanceRead } from "./data";
import { confirmChoice } from "./goal-confirm";
import { formatMoney } from "./presentation";
import { CustomRange } from "./spending-views";
import { Card, Copy, FinanceRow, ReadState } from "./ui";

type StatementGap = { accountId: string; from: string; through: string };
export function StatementCoverage({ gap }: { gap?: StatementGap | undefined }) {
  const { owner, timezone } = useFinance();
  const [open, setOpen] = useState(false);
  const [selection, select] = useState<string | null>(null);
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts(), open);
  const chosen = accounts.data?.accounts.find((row) => row.id === selection);
  if (!timezone) return null;
  return (
    <Card>
      <FinanceRow
        title={open ? "Close statements" : "Check a statement"}
        subtitle={
          open
            ? "Compare all posted transactions with a USD statement or complete CSV export."
            : "Verify missing days in your spending history."
        }
        onPress={() => {
          setOpen(!open);
          select(open ? null : (gap?.accountId ?? null));
        }}
      />
      {open && (
        <ReadState query={accounts}>
          {chosen ? (
            <>
              <FinanceRow
                title={chosen.name}
                subtitle="Choose another account"
                onPress={() => select(null)}
              />
              {isFinanceExportProvider(chosen.provider) && chosen.currencyCode === null ? (
                <FinanceRow
                  title="Set the export currency first"
                  onPress={() =>
                    router.push({ pathname: "/finance-account-edit", params: { id: chosen.id } })
                  }
                />
              ) : (
                <StatementForm
                  key={JSON.stringify([owner, timezone, chosen.id])}
                  accountId={chosen.id}
                  timezone={timezone}
                  gap={gap?.accountId === chosen.id ? gap : undefined}
                />
              )}
            </>
          ) : (
            byDisplayName(accounts.data?.accounts, (row) => row.name).map((row) => (
              <FinanceRow
                key={row.id}
                title={row.name}
                subtitle={[row.institution, row.accountMask].filter(Boolean).join(" · ")}
                onPress={() => select(row.id)}
              />
            ))
          )}
        </ReadState>
      )}
    </Card>
  );
}

function StatementForm({
  accountId,
  timezone,
  gap,
}: {
  accountId: string;
  timezone: string;
  gap: StatementGap | undefined;
}) {
  const theme = useTheme();
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const today = dateIn(timezone);
  const [from, setFrom] = useState(gap?.from ?? `${today.slice(0, 8)}01`);
  const [through, setThrough] = useState(gap?.through ?? today);
  const [ref, setRef] = useState("");
  const [before, setBefore] = useState<string>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const rows = useFinanceRead(["statements", accountId, before], (api) =>
    api.manageFinanceStatementCoverage({
      action: "list",
      accountId,
      ...(before ? { before } : {}),
    }),
  );
  const [review, setReview] = useState<{
    signature: string;
    preview: NonNullable<FinanceStatementResult["preview"]>;
  } | null>(null);
  const scope = {
    accountId,
    from,
    through,
    timezone,
    currencyCode: "USD" as const,
    evidenceRef: ref.trim(),
  };
  const signature = JSON.stringify(scope);
  const preview = review?.signature === signature ? review.preview : null;
  const problem =
    from > through
      ? "Choose a start date before the end date."
      : through > today
        ? "Choose an elapsed date."
        : null;
  const run = async (input: FinanceStatementAction) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    const id = actionToast(
      input.action === "preview" ? "Comparing statement…" : "Updating coverage…",
    ).loading();
    try {
      const result = await api.manageFinanceStatementCoverage(input);
      if (input.action === "preview" && result.preview) {
        setReview({ signature, preview: result.preview });
        actionToast("Statement totals ready").success({ id });
      } else {
        setReview(null);
        setBefore(undefined);
        void client.invalidateQueries({ queryKey: ["finances", owner] });
        actionToast(
          input.action === "revoke" ? "Statement revoked" : "Statement confirmed",
        ).success({
          id,
        });
      }
    } catch {
      setReview(null);
      actionToast("Check the account, dates and USD currency, then compare again.").error({ id });
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };
  return (
    <>
      <Copy secondary>
        Use posted USD transactions in {timezone}. Enter a short label without account numbers.
      </Copy>
      <CustomRange
        from={from}
        through={through}
        problem={problem}
        onChange={(a, b) => {
          setFrom(a);
          setThrough(b);
          setReview(null);
        }}
      />
      <TextInput
        accessibilityLabel="Statement label"
        placeholder="Statement label"
        maxLength={100}
        editable={!busy}
        placeholderTextColor={theme.secondary}
        style={{ color: theme.ink, fontSize: 17, minHeight: 44 }}
        value={ref}
        onChangeText={(value) => {
          setRef(value);
          setReview(null);
        }}
      />
      {preview ? (
        <>
          <Copy>
            {preview.postedCount} posted · {formatMoney(preview.debitsCents / 100, "USD")} out ·{" "}
            {formatMoney(preview.creditsCents / 100, "USD")} in
          </Copy>
          <FinanceRow
            title="All posted transactions match"
            subtitle="Confirm only if every entry matches, including days with no activity."
            onPress={
              busy
                ? undefined
                : () =>
                    void run({
                      ...scope,
                      action: "confirm",
                      id: preview.id,
                      reviewRevision: preview.reviewRevision,
                      allPostingsMatch: true,
                    })
            }
          />
        </>
      ) : (
        <FinanceRow
          title="Compare statement"
          onPress={
            !busy && scope.evidenceRef && from && through && !problem
              ? () => void run({ ...scope, action: "preview" })
              : undefined
          }
        />
      )}
      <ReadState query={rows}>
        {rows.data?.statements.map((row) => (
          <FinanceRow
            key={row.id}
            title={row.evidenceRef}
            subtitle={`${row.from} – ${row.through}`}
            value="Revoke"
            onPress={
              busy
                ? undefined
                : () =>
                    confirmChoice({
                      title: "Revoke statement?",
                      message: "These dates may no longer count as verified.",
                      cancel: "Cancel",
                      accept: "Revoke",
                      destructive: true,
                      onAccept: () => void run({ accountId, id: row.id, action: "revoke" }),
                    })
            }
          />
        ))}
        {rows.data?.next && (
          <FinanceRow
            title="More statements"
            onPress={() => setBefore(rows.data?.next ?? undefined)}
          />
        )}
        {before && <FinanceRow title="First page" onPress={() => setBefore(undefined)} />}
      </ReadState>
    </>
  );
}
