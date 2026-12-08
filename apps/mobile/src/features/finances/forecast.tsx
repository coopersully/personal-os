import type { FinanceIncomeStream } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { toast } from "sonner-native";
import { spacing, useTheme } from "../../theme";
import { useFinance, useFinanceRead } from "./data";
import { confirmedRejection, rejectionReason } from "./mutations";
import { EmptyRegion, Heading, TransactionGlyph } from "./pieces";
import { formatLocalDate, formatMoney } from "./presentation";
import { Card, Copy, FinanceRow, ReadState } from "./ui";

/** A saved record, or an outcome that applied; a queued review or a follow-up question is not. */
const applied = (value: object) =>
  !("status" in value) || (value.status !== "pending_review" && value.status !== "needs_input");

/** A small bordered pill for one action on a row. */
function RowAction({
  label,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={{
        minHeight: 34,
        paddingHorizontal: spacing.md,
        borderRadius: 17,
        borderWidth: 1,
        borderColor: t.line,
        justifyContent: "center",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

/**
 * Plan › Cash flow: what is safe to spend before the next payday, the lowest the balance is
 * expected to reach and what that rests on, read from the server's forecast.
 */
export function FinanceForecast() {
  const query = useFinanceRead(["forecast"], (api) => api.getFinanceForecast());
  const forecast = query.data;
  return (
    <ReadState query={query}>
      {forecast && (
        <View style={{ gap: spacing.sm }}>
          <Card>
            <Copy secondary>Safe to spend</Copy>
            <Text
              style={{
                fontSize: 30,
                fontWeight: "600",
                fontVariant: ["tabular-nums"],
              }}
            >
              <SafeAmount value={forecast.safeToSpend} />
            </Text>
            <Copy secondary>
              {`${formatMoney(forecast.upcomingIncome, null)} coming in · ${formatMoney(forecast.upcomingObligations, null)} going out`}
            </Copy>
          </Card>
          <Card rows>
            <FinanceRow
              title="Lowest expected balance"
              subtitle={
                forecast.lowestProjectedDate
                  ? formatLocalDate(forecast.lowestProjectedDate)
                  : undefined
              }
              value={formatMoney(forecast.lowestProjectedBalance, null)}
              valueTone={forecast.lowestProjectedBalance < 0 ? "negative" : undefined}
              icon="target"
            />
            {forecast.projectedBalanceAtNextPayday != null && (
              <FinanceRow
                title="On next payday"
                value={formatMoney(forecast.projectedBalanceAtNextPayday, null)}
                icon="calendar"
              />
            )}
          </Card>
          {!!forecast.spendingAssumptions?.length && (
            <Copy secondary>{`Assumes ${forecast.spendingAssumptions.join(" ")}`}</Copy>
          )}
        </View>
      )}
    </ReadState>
  );
}

function SafeAmount({ value }: { value: number }) {
  const t = useTheme();
  return (
    <Text style={{ color: value < 0 ? t.destructive : t.ink }}>{formatMoney(value, null)}</Text>
  );
}

/**
 * Paychecks nohmi found in the deposits. Only consistent ones count on their own; the rest wait
 * for a confirmation before the forecast relies on them. Refresh looks for patterns again.
 */
export function FinanceIncomePatterns() {
  const t = useTheme();
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const query = useFinanceRead(["income-streams"], (api) => api.listFinanceIncomeStreams());
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["finances", owner, "income-streams"] }),
      client.invalidateQueries({ queryKey: ["finances", owner, "forecast"] }),
    ]);

  async function setStatus(stream: FinanceIncomeStream, status: "active" | "paused") {
    if (running.current) return;
    running.current = true;
    setBusy(stream.id);
    const confirming = stream.status === "needs_review";
    const id = toast.loading(
      confirming ? "Confirming paycheck…" : status === "paused" ? "Pausing…" : "Resuming…",
    );
    try {
      const result = await api.updateFinanceIncomeStream(stream.id, { status });
      if (!applied(result)) {
        toast.info("Not changed yet. nohmi needs your approval first; it waits in Needs you.", {
          id,
        });
        return;
      }
      if (confirming) {
        toast.success("Paycheck confirmed", { id });
        return;
      }
      // Pausing and resuming are each other's inverse, so the result offers Undo.
      const back = status === "paused" ? "active" : "paused";
      let used = false;
      toast.success(status === "paused" ? "Paycheck paused" : "Paycheck resumed", {
        id,
        duration: 10_000,
        action: {
          label: "Undo",
          onClick: () => {
            if (used) return;
            used = true;
            const undoId = toast.loading("Undoing…", { id, action: undefined });
            void api
              .updateFinanceIncomeStream(stream.id, { status: back })
              .then((value) =>
                applied(value)
                  ? toast.success("Undone", { id: undoId })
                  : toast.info("Not undone yet. It waits for your approval.", { id: undoId }),
              )
              .catch((error: unknown) =>
                toast.error(
                  confirmedRejection(error)
                    ? `Not undone.${rejectionReason(error)}`
                    : "Couldn’t confirm it was undone. Check this paycheck again.",
                  { id: undoId },
                ),
              )
              .finally(() => void refresh());
          },
        },
      });
    } catch (error) {
      toast.error(
        confirmedRejection(error)
          ? `Nothing changed.${rejectionReason(error)}`
          : "Couldn’t confirm the change. Check this paycheck before trying again.",
        { id },
      );
    } finally {
      running.current = false;
      setBusy(null);
      void refresh();
    }
  }

  async function findPatterns() {
    if (running.current) return;
    running.current = true;
    setBusy("refresh");
    const id = toast.loading("Looking for patterns…");
    try {
      const result = await api.refreshFinanceInsights();
      if (applied(result)) toast.success("Patterns refreshed", { id });
      else toast.info("Not refreshed yet. It waits for your approval in Needs you.", { id });
    } catch (error) {
      toast.error(
        confirmedRejection(error)
          ? `Couldn’t refresh patterns.${rejectionReason(error)}`
          : "Couldn’t confirm the refresh. Try again; it is safe to repeat.",
        { id },
      );
    } finally {
      running.current = false;
      setBusy(null);
      void refresh();
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    }
  }

  const streams = query.data ?? [];
  return (
    <View style={{ gap: spacing.sm }}>
      <Heading
        title="Paychecks found"
        action={busy === "refresh" ? undefined : "Refresh"}
        actionLabel="Look for income and bill patterns again"
        onPress={() => void findPatterns()}
      />
      <ReadState query={query}>
        {streams.length ? (
          <Card rows>
            {streams.map((stream) => (
              <View
                key={stream.id}
                style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}
              >
                <View style={{ flex: 1 }}>
                  <FinanceRow
                    title={stream.displayName}
                    subtitle={[
                      `${Math.round(stream.confidence * 100)}% sure`,
                      stream.nextExpectedDate
                        ? `next ${formatLocalDate(stream.nextExpectedDate)}`
                        : null,
                      stream.status === "paused" ? "Paused" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    value={formatMoney(stream.expectedAmount, null)}
                    valueTone="positive"
                    leading={<TransactionGlyph icon="categoryDollar" />}
                  />
                </View>
                <RowAction
                  label={
                    stream.status === "needs_review"
                      ? "Confirm"
                      : stream.status === "paused"
                        ? "Resume"
                        : "Pause"
                  }
                  accessibilityLabel={`${
                    stream.status === "needs_review"
                      ? "Confirm"
                      : stream.status === "paused"
                        ? "Resume"
                        : "Pause"
                  } ${stream.displayName}`}
                  disabled={busy !== null}
                  onPress={() =>
                    void setStatus(stream, stream.status === "active" ? "paused" : "active")
                  }
                />
              </View>
            ))}
          </Card>
        ) : (
          <EmptyRegion>No steady paycheck has enough evidence yet.</EmptyRegion>
        )}
      </ReadState>
      <Text style={{ color: t.secondary, fontSize: 13 }}>
        Only consistent deposits count by themselves. Confirm the others before the forecast relies
        on them.
      </Text>
    </View>
  );
}
