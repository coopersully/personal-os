import { type FinanceDecision, readFinanceDecisions } from "@personal-os/api-client/decisions";
import type { FinanceActionReview } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { DecisionGlint } from "../../components/decision-glint";
import { Icon, type IconName } from "../../components/icons";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { categoryLabel } from "./category-presentation";
import { useFinance, useFinanceRead } from "./data";
import { Amount, dayWords, localToday, type MoneyDirection, TransactionGlyph } from "./pieces";
import { actionReviewTitle } from "./review-approvals";

/** One thing in Finances that waits on the person, whatever kind of record it comes from. */
export type NeedsYouItem =
  | { key: string; kind: "category"; decision: FinanceDecision }
  | { key: string; kind: "approval"; review: FinanceActionReview; readAt: number };

export const needsYouDecisionsKey = (owner: string | undefined) =>
  ["decisions", owner, "finances"] as const;

/** Everything that needs the person, in the order it is shown: questions, then approvals. */
export function useNeedsYou() {
  const { api, owner } = useFinance();
  const decisions = useQuery({
    queryKey: needsYouDecisionsKey(owner),
    queryFn: () => readFinanceDecisions(api),
    enabled: !!owner,
    staleTime: 30_000,
    meta: { scopedReadFeedback: true },
  });
  const approvals = useFinanceRead(["action-reviews"], (api) => api.listFinanceActionReviews(200));
  const items: NeedsYouItem[] = [
    ...(decisions.data ?? []).map(
      (decision): NeedsYouItem => ({ key: `category:${decision.id}`, kind: "category", decision }),
    ),
    ...(approvals.data ?? [])
      .filter((review) => review.status === "pending")
      .map(
        (review): NeedsYouItem => ({
          key: `approval:${review.id}`,
          kind: "approval",
          review,
          readAt: approvals.dataUpdatedAt,
        }),
      ),
  ];
  return {
    items,
    /** Unknown until both sources answer; a failed source never reads as "nothing waiting". */
    settled: decisions.isSuccess && approvals.isSuccess,
    failed: decisions.isError || approvals.isError,
    refetch: () => Promise.all([decisions.refetch(), approvals.refetch()]),
    /** The read behind one item, so a screen showing it can report that read's failure. */
    queryFor: (item: NeedsYouItem) => (item.kind === "category" ? decisions : approvals),
  };
}

/** The tab badge: how many things wait, or nothing when that is zero or unknown. */
export function useNeedsYouBadge() {
  const { items, settled } = useNeedsYou();
  if (!settled || !items.length) return undefined;
  return {
    value: items.length > 99 ? "99+" : String(items.length),
    label: `${items.length} ${items.length === 1 ? "thing needs" : "things need"} you`,
  };
}

export type Face = {
  /** The glyph beside the title: a question mark while the category is what is being asked. */
  icon: IconName;
  title: string;
  question: string;
  detail: string;
  amount?: { value: number; currency: string | null; direction: MoneyDirection };
  yes: string;
  no: string;
};

const directions = { income: "in", expense: "out", transfer: "neutral" } as const;

export function needsYouFace(item: NeedsYouItem, today: string): Face {
  if (item.kind === "category") {
    const { transaction, category } = item.decision;
    return {
      icon: "categoryCircleHelp",
      title: transaction.merchant,
      question: `Is this ${categoryLabel(category)}?`,
      detail: `${transaction.accountName} · ${dayWords(transaction.date, today)}`,
      amount: {
        value: transaction.amount,
        currency: transaction.currencyCode,
        direction: directions[transaction.direction],
      },
      yes: "Yes",
      no: "No",
    };
  }
  const changes = item.review.changes.length;
  return {
    icon: "agent",
    title: actionReviewTitle(item.review),
    question: "Approve this change?",
    detail: `${changes} ${changes === 1 ? "change" : "changes"} prepared by nohmi`,
    yes: "Approve",
    no: "Dismiss",
  };
}

/** What a chat message says it is about when a decision rides along as its attachment. */
export function needsYouAttachment(item: NeedsYouItem, today: string) {
  const face = needsYouFace(item, today);
  const shown = { icon: face.icon, title: face.title, detail: face.question };
  return item.kind === "category"
    ? {
        ...shown,
        caseId: item.decision.id,
        refs: [{ kind: "review_case" as const, id: item.decision.id }],
        preface: null,
      }
    : { ...shown, caseId: null, refs: [], preface: `About “${face.title}”:` };
}

/**
 * The top of every decision: what it is about, drawn the way that record is drawn elsewhere (a
 * transaction looks like a transaction row), then the question in large type.
 */
export function FaceTop({ face, full }: { face: Face; full: boolean }) {
  const t = useTheme();
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        <TransactionGlyph icon={face.icon} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={full ? 2 : 1}
            style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}
          >
            {face.title}
          </Text>
          <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 14 }}>
            {face.detail}
          </Text>
        </View>
        {face.amount && (
          <Amount
            value={face.amount.value}
            currency={face.amount.currency}
            direction={face.amount.direction}
            size={16}
          />
        )}
      </View>
      <Text style={{ color: t.ink, fontSize: 22, lineHeight: 28, fontWeight: "700" }}>
        {face.question}
      </Text>
    </>
  );
}

export function FaceBody({ item, face, full }: { item: NeedsYouItem; face: Face; full: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: spacing.md }}>
      <FaceTop face={face} full={full} />
      {item.kind === "approval" && (
        <View style={{ gap: 4 }}>
          <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
            {item.review.rationale}
          </Text>
          {(full ? item.review.changes : item.review.changes.slice(0, 2)).map((change, index) => (
            // Summaries are free text and may repeat; their order is the stable identity.
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is never reordered
            <Text key={index} style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>
              {change.summary}
            </Text>
          ))}
          {full && item.review.assumptions.length > 0 && (
            <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
              {`Assumes: ${item.review.assumptions.join(" ")}`}
            </Text>
          )}
        </View>
      )}
      {item.kind === "category" && item.decision.note && (
        <Text style={{ color: t.secondary, fontSize: 15 }}>Your note · {item.decision.note}</Text>
      )}
    </View>
  );
}

export function Meta({ count, position }: { count: number; position?: number | undefined }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 }}>
      <Icon name="hand" color={workspaceColor(t, "finances")} size={16} />
      <Text style={{ color: t.secondary, fontSize: 13, fontWeight: "600" }}>
        {position && count > 1 ? `Needs you · ${position} of ${count}` : "Needs you"}
      </Text>
    </View>
  );
}

/** Strips that step the card into the page: a fade with no gradient dependency. */
const fadeSteps = 12;

/** The cropped card and its fade into the page, shared by every kind of preview. */
export function PreviewShell({
  label,
  hint,
  height,
  onPress,
  children,
}: {
  label: string;
  hint: string;
  height: number;
  onPress: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={{ height, overflow: "hidden" }}
    >
      <View
        pointerEvents="none"
        style={{
          backgroundColor: t.surface,
          borderTopLeftRadius: radius.panel,
          borderTopRightRadius: radius.panel,
          padding: spacing.lg,
          gap: spacing.sm,
          minHeight: height + 40,
        }}
      >
        {children}
        <DecisionGlint color={workspaceColor(t, "finances")} radius={radius.panel} />
      </View>
      <View
        pointerEvents="none"
        style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: fadeSteps * 6 }}
      >
        {Array.from({ length: fadeSteps }, (_, step) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed strips that never reorder
            key={step}
            style={{
              height: 6,
              backgroundColor: t.canvas,
              opacity: ((step + 1) / fadeSteps) ** 1.6,
            }}
          />
        ))}
      </View>
    </Pressable>
  );
}

/** A question about the accounts themselves, shown the way every other decision is. */
export function QuestionPreview({
  icon = "finances",
  title,
  question,
  detail,
  height = 164,
  onPress,
}: {
  icon?: IconName;
  title: string;
  question: string;
  detail: string;
  height?: number;
  onPress: () => void;
}) {
  const _t = useTheme();
  return (
    <PreviewShell
      label={`Needs you: ${title}. ${question}`}
      hint="Opens this decision"
      height={height}
      onPress={onPress}
    >
      <Meta count={1} />
      <View style={{ gap: spacing.md }}>
        <FaceTop face={{ icon, title, question, detail, yes: "", no: "" }} full={false} />
      </View>
    </PreviewShell>
  );
}

/**
 * A decision wherever it is not open: the real card, cropped, fading into the page. Tapping it
 * opens the decision in full above the chat.
 */
export function DecisionPreview({
  item,
  count,
  height = 164,
  meta = true,
}: {
  item: NeedsYouItem;
  /** How many things wait in all, this one included. */
  count: number;
  height?: number;
  /** Left off under a heading that already says "Needs you". */
  meta?: boolean;
}) {
  const { timezone } = useFinance();
  const face = needsYouFace(item, localToday(timezone));
  return (
    <PreviewShell
      label={`Needs you: ${face.title}. ${face.question}`}
      hint={count > 1 ? `Opens this decision. ${count - 1} more waiting.` : "Opens this decision"}
      height={height}
      onPress={() =>
        router.navigate({ pathname: "/finances/assistant", params: { decision: item.key } })
      }
    >
      {meta && <Meta count={count} position={count > 1 ? 1 : undefined} />}
      <FaceBody item={item} face={face} full={false} />
    </PreviewShell>
  );
}
