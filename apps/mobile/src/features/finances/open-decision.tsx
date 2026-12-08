import { applyFinanceDecision } from "@personal-os/api-client/decisions";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { toast } from "sonner-native";
import { DecisionGlint } from "../../components/decision-glint";
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { FinanceChoiceEditor } from "../decisions/finance-choice-editor";
import { useFinance } from "./data";
import { useDockJoin } from "./dock-join";
import { confirmedRejection, rejectionReason } from "./mutations";
import { FaceBody, Meta, type NeedsYouItem, needsYouFace } from "./needs-you";
import { localToday } from "./pieces";
import { useActionReviewDecision } from "./review-approvals";

function AnswerButton({
  label,
  primary,
  disabled,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  primary: boolean;
  disabled: boolean;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const accent = workspaceColor(t, "finances");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 48,
        borderRadius: 24,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? accent : t.canvas,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text
        style={{
          color: primary ? (t.dark ? "#18181b" : "#ffffff") : t.ink,
          fontSize: 16,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * The open card. Swiping right gives the main answer, left the other one; swiping down or the
 * close button keeps the decision for later.
 */
function OpenShell({
  item,
  count,
  position,
  locked,
  extra,
  answers,
  onAnswer,
  onClose,
}: {
  item: NeedsYouItem;
  count: number;
  position: number;
  locked: boolean;
  extra?: ReactNode;
  /** Its own answer controls in place of the two buttons; the card then has no swipe answer. */
  answers?: ReactNode;
  onAnswer: (side: "yes" | "no") => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const { timezone } = useFinance();
  // Docked on the composer, the card's bottom corners square off to meet it.
  const join = useDockJoin();
  const face = needsYouFace(item, localToday(timezone));
  const [drag] = useState(() => new Animated.ValueXY());
  const width = useRef(320);
  const swipes = !answers;
  const latest = useRef({ locked, onAnswer, onClose, swipes });
  latest.current = { locked, onAnswer, onClose, swipes };
  const restore = () =>
    Animated.spring(drag, { toValue: { x: 0, y: 0 }, useNativeDriver: false }).start();
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        !latest.current.locked &&
        (Math.abs(g.dx) > 12 || g.dy > 12) &&
        Math.abs(g.dx) + Math.abs(g.dy) > 16,
      onPanResponderMove: (_, g) => {
        const sideways = Math.abs(g.dx) > Math.abs(g.dy);
        drag.setValue({
          x: sideways && latest.current.swipes ? g.dx : 0,
          y: sideways ? 0 : Math.max(0, g.dy),
        });
      },
      onPanResponderTerminate: restore,
      onPanResponderRelease: (_, g) => {
        const sideways = Math.abs(g.dx) > Math.abs(g.dy);
        if (
          sideways &&
          latest.current.swipes &&
          Math.abs(g.dx) >= Math.min(100, width.current * 0.28)
        ) {
          const side = g.dx > 0 ? "yes" : "no";
          Animated.timing(drag, {
            toValue: { x: Math.sign(g.dx) * (width.current + 32), y: 0 },
            duration: 180,
            useNativeDriver: false,
          }).start(({ finished }) => {
            if (finished) latest.current.onAnswer(side);
            drag.setValue({ x: 0, y: 0 });
          });
          return;
        }
        if (!sideways && g.dy >= 72) {
          drag.setValue({ x: 0, y: 0 });
          latest.current.onClose();
          return;
        }
        restore();
      },
    }),
  );
  return (
    <View
      style={{ marginBottom: join ? 0 : spacing.md }}
      onLayout={(event) => {
        width.current = event.nativeEvent.layout.width;
      }}
    >
      <Animated.View
        {...pan.panHandlers}
        style={{
          borderRadius: radius.panel,
          ...(join
            ? {
                borderBottomLeftRadius: join.interpolate({
                  inputRange: [0, 1],
                  outputRange: [radius.panel, 0],
                }),
                borderBottomRightRadius: join.interpolate({
                  inputRange: [0, 1],
                  outputRange: [radius.panel, 0],
                }),
                opacity: join.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
              }
            : {}),
          padding: spacing.lg,
          gap: spacing.md,
          backgroundColor: drag.x.interpolate({
            inputRange: [-90, 0, 90],
            outputRange: [
              t.dark ? "#442932" : "#ffebec",
              t.surface,
              t.dark ? "#1d3a2c" : "#e4f1e8",
            ],
            extrapolate: "clamp",
          }),
          transform: [{ translateX: drag.x }, { translateY: drag.y }],
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <View style={{ flex: 1 }}>
            <Meta count={count} position={position} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Keep this decision for later"
            onPress={onClose}
            hitSlop={10}
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              backgroundColor: t.canvas,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="cancel" color={t.secondary} size={16} />
          </Pressable>
        </View>
        <ScrollView style={{ maxHeight: 260 }} bounces={false}>
          <FaceBody item={item} face={face} full />
        </ScrollView>
        {extra}
        {answers ?? (
          <View style={{ flexDirection: "row", gap: spacing.sm }}>
            <AnswerButton
              label={face.no}
              primary={false}
              disabled={locked}
              accessibilityLabel={`${face.no}: ${face.title}`}
              onPress={() => onAnswer("no")}
            />
            <AnswerButton
              label={face.yes}
              primary
              disabled={locked}
              accessibilityLabel={`${face.yes}: ${face.title}`}
              onPress={() => onAnswer("yes")}
            />
          </View>
        )}
        {!join && <DecisionGlint color={workspaceColor(t, "finances")} radius={radius.panel} />}
      </Animated.View>
    </View>
  );
}

type OpenProps = { count: number; position: number; onClose: () => void; onAnswered: () => void };

function OpenCategory({
  item,
  ...rest
}: OpenProps & { item: Extract<NeedsYouItem, { kind: "category" }> }) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const scope = useRef(owner);
  useEffect(() => {
    scope.current = owner;
    return () => {
      scope.current = undefined;
    };
  }, [owner]);
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["decisions", owner] }),
      client.invalidateQueries({ queryKey: ["finances", owner] }),
    ]);
  };
  async function answer(side: "yes" | "no") {
    if (!owner || busy.current) return;
    busy.current = true;
    setPending(true);
    const id = toast.loading("Saving decision…");
    try {
      const outcome = await applyFinanceDecision(
        api,
        item.decision,
        side === "yes" ? "accept" : "decline",
      );
      if (scope.current !== owner) return void toast.dismiss(id);
      if (outcome === "applied") {
        toast.success(side === "yes" ? "Category accepted" : "Proposal declined", { id });
        rest.onAnswered();
      } else if (outcome === "stale")
        toast.info("The decision changed. Check the latest proposal.", { id });
      else toast.error("Couldn’t confirm this decision. You can retry.", { id });
      await refresh();
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <OpenShell
      item={item}
      count={rest.count}
      position={rest.position}
      locked={pending}
      onClose={rest.onClose}
      onAnswer={(side) => void answer(side)}
      extra={
        <FinanceChoiceEditor
          key={item.decision.transaction.revision}
          review={item.decision}
          refresh={refresh}
        />
      }
    />
  );
}

function OpenApproval({
  item,
  ...rest
}: OpenProps & { item: Extract<NeedsYouItem, { kind: "approval" }> }) {
  const { decide, locked } = useActionReviewDecision(item.review, item.readAt);
  return (
    <OpenShell
      item={item}
      count={rest.count}
      position={rest.position}
      locked={locked}
      onClose={rest.onClose}
      onAnswer={(side) => void decide(side === "yes" ? "approve" : "dismiss")}
    />
  );
}

/** A pill for one offered answer, styled like the card's edit control. */
function ChoiceButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 44,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: t.line,
        backgroundColor: t.canvas,
        paddingHorizontal: spacing.lg,
        justifyContent: "center",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

/**
 * Something nohmi has to know before it can go on: one of its offered answers, or the missing
 * detail in the person's words. Answering never approves a queued change by itself.
 */
function OpenQuestion({
  item,
  ...rest
}: OpenProps & { item: Extract<NeedsYouItem, { kind: "question" }> }) {
  const t = useTheme();
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const { question } = item;
  async function answer(value: string) {
    if (!owner || busy.current || !value.trim()) return;
    busy.current = true;
    setPending(true);
    const id = toast.loading("Sending answer…");
    try {
      const outcome = await api.answerFinanceQuestion(question.id, value.trim());
      toast.success(
        outcome.status === "applied"
          ? "Answer saved and applied"
          : outcome.status === "pending_review"
            ? "Answer saved. The change now waits for your approval."
            : "Answer saved. nohmi has one more question.",
        { id },
      );
      rest.onAnswered();
    } catch (error) {
      toast.error(
        confirmedRejection(error)
          ? `Couldn’t save this answer.${rejectionReason(error)}`
          : "Couldn’t confirm the answer. Checking for the latest question.",
        { id },
      );
    } finally {
      busy.current = false;
      setPending(false);
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    }
  }
  const answers = question.choices.length ? (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
      {question.choices.map((choice) => (
        <ChoiceButton
          key={choice.value}
          label={choice.label}
          disabled={pending}
          onPress={() => void answer(choice.value)}
        />
      ))}
    </View>
  ) : (
    <View style={{ gap: spacing.sm }}>
      <TextInput
        accessibilityLabel="Your answer"
        placeholder="Add the missing detail"
        placeholderTextColor={t.secondary}
        value={text}
        onChangeText={setText}
        editable={!pending}
        multiline
        style={{
          color: t.ink,
          backgroundColor: t.canvas,
          borderRadius: radius.menu,
          minHeight: 48,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          fontSize: 16,
        }}
      />
      <AnswerButton
        label="Answer"
        primary
        disabled={pending || !text.trim()}
        accessibilityLabel="Send this answer"
        onPress={() => void answer(text)}
      />
    </View>
  );
  return (
    <OpenShell
      item={item}
      count={rest.count}
      position={rest.position}
      locked={pending}
      onClose={rest.onClose}
      onAnswer={() => undefined}
      answers={answers}
    />
  );
}

/** The decision in full, as it sits above the chat. */
export function OpenDecision({ item, ...rest }: OpenProps & { item: NeedsYouItem }) {
  if (item.kind === "category") return <OpenCategory key={item.key} item={item} {...rest} />;
  if (item.kind === "question") return <OpenQuestion key={item.key} item={item} {...rest} />;
  return <OpenApproval key={item.key} item={item} {...rest} />;
}
