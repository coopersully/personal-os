import { taskRowColors } from "@personal-os/design-tokens/native";
import type { Person, TaskWorkspaceItem } from "@personal-os/domain";
import type { ComponentRef, Ref } from "react";
import { Pressable, Text, View } from "react-native";
import { useHoldMenu } from "../../components/hold-menu";
import { Icon } from "../../components/icons";
import { Arrive, Pop } from "../../components/motion";
import type { RowAction } from "../../components/row-action-button";
import { RowPressable } from "../../components/row-pressable";
import { separatorWidth } from "../../components/separator";
import { SwipeRow } from "../../components/swipe-row";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import { Avatar } from "../sharing/avatars";
import { isPastDue } from "./due-date";
import { isOpen } from "./logic";
import {
  pastDueLabel,
  type TaskRowDetail,
  taskMetadata,
  taskRowDetails,
  taskRowSummary,
  visibleRowTags,
} from "./presentation";
import { groupEdges, styles } from "./ui";
export function TaskRow({
  item,
  details,
  list,
  project,
  assignee,
  compact = false,
  marked,
  selecting,
  pending,
  first,
  last,
  onSelect,
  onComplete,
  onOpen,
  openRef,
  hold,
  swipe,
}: {
  item: TaskWorkspaceItem;
  /** The saved row-detail preference; nothing optional shows until it has loaded. */
  details?: readonly TaskRowDetail[];
  /** Names of the owning List and Project, left out where the screen already names them. */
  list?: string;
  project?: string;
  /** Who a shared task is assigned to; the row adds their avatar and nothing else. */
  assignee?: Person | undefined;
  compact?: boolean;
  marked: boolean;
  selecting: boolean;
  pending: boolean;
  first: boolean;
  last: boolean;
  onSelect: () => void;
  onComplete: () => void;
  onOpen: () => void;
  /** The open control, for screens that return keyboard focus to the row they opened. */
  openRef?: Ref<ComponentRef<typeof Pressable>>;
  /** Pressing and holding the row, or right-clicking it, opens these. */
  hold?: readonly RowAction[] | undefined;
  swipe?: { left?: RowAction | undefined; right?: RowAction | undefined } | undefined;
}) {
  const {
    props: holding,
    menu,
    held,
  } = useHoldMenu(item.record.title, selecting ? undefined : hold);
  const t = useTheme();
  const roles = taskRowColors[t.dark ? "dark" : "light"];
  const done = !isOpen(item);
  const overdue = !done && !item.deletedAt && isPastDue(item.record.dueAt);
  const { state } = useAuth();
  const timezone = state.user?.planningTimezone;
  const metadata = taskMetadata(item, timezone);
  const shown = taskRowDetails(item, { details, timezone, list, project });
  const summary = taskRowSummary(metadata, shown, overdue);
  const hiddenTags = shown.tags.length - visibleRowTags;
  const row = (
    <Arrive
      style={[
        compact ? { flexDirection: "row", minHeight: 36, paddingHorizontal: 0 } : styles.row,
        {
          alignItems: compact ? "center" : "flex-start",
          paddingVertical: compact ? 2 : spacing.lg,
          gap: spacing.xs,
        },
        groupEdges(first, last),
        {
          backgroundColor: compact
            ? "transparent"
            : marked
              ? `${workspaceColor(t, "tasks")}22`
              : t.surface,
          borderBottomColor: t.line,
          borderBottomWidth: last ? 0 : separatorWidth(0.5),
        },
      ]}
    >
      <Pressable
        accessibilityRole="checkbox"
        aria-checked={selecting ? marked : done}
        accessibilityLabel={`${selecting ? "Select" : done ? "Reopen" : "Complete"} ${item.record.title}`}
        accessibilityState={{
          checked: selecting ? marked : done,
          disabled: pending || (!selecting && (item.readOnly || !!item.deletedAt)),
        }}
        hitSlop={{ left: 8 }}
        disabled={pending || (!selecting && (item.readOnly || !!item.deletedAt))}
        onPress={() => (selecting ? onSelect() : onComplete())}
        style={{
          minWidth: compact ? 24 : 36,
          minHeight: compact ? 32 : 44,
          justifyContent: compact ? "center" : "flex-start",
          alignItems: "flex-start",
        }}
      >
        <Pop
          on={done || marked}
          style={{
            width: compact ? 16 : 25,
            height: compact ? 16 : 25,
            borderRadius: 13,
            borderWidth: 1.5,
            borderColor: done || marked ? roles.statusCompleted : roles.statusOpen,
            backgroundColor: done || marked ? roles.statusCompleted : "transparent",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {(done || marked) && <Icon name="save" size={19} color={t.canvas} />}
        </Pop>
      </Pressable>
      <RowPressable
        {...holding}
        ref={openRef}
        accessibilityRole="button"
        accessibilityLabel={`Open ${item.kind}: ${item.record.title}${assignee ? `, assigned to ${assignee.displayName}` : ""}`}
        accessibilityValue={summary ? { text: summary } : undefined}
        onPress={() => (selecting ? onSelect() : onOpen())}
        style={{
          opacity: held ? 0.6 : 1,
          flex: 1,
          minWidth: 0,
          minHeight: compact ? 32 : 44,
          justifyContent: compact ? "center" : "flex-start",
          gap: spacing.xs,
        }}
      >
        <Text
          numberOfLines={compact ? 2 : undefined}
          style={{
            color: t.ink,
            fontSize: compact ? 14 : 17,
            textDecorationLine: done ? "line-through" : "none",
          }}
        >
          {item.record.title}
        </Text>
        {!compact && metadata.length > 0 && (
          <Text
            // A missed date is told only in words, so large text wraps instead of cutting it off.
            numberOfLines={overdue ? undefined : 1}
            style={{ color: roles.labelSecondary, fontSize: 12 }}
          >
            {metadata.map((part, index) => (
              <Text key={part}>
                {index > 0 ? " · " : ""}
                {overdue ? pastDueLabel(part) : part}
              </Text>
            ))}
          </Text>
        )}
        {shown.context.length > 0 && (
          <Text numberOfLines={1} style={{ color: roles.labelSecondary, fontSize: 12 }}>
            {shown.context.join(" · ")}
          </Text>
        )}
        {shown.container && (
          <Text numberOfLines={1} style={{ color: roles.labelSecondary, fontSize: 12 }}>
            {shown.container}
          </Text>
        )}
        {shown.notes && (
          <Text numberOfLines={2} style={{ color: roles.labelSecondary, fontSize: 13 }}>
            {shown.notes}
          </Text>
        )}
        {shown.tags.length > 0 && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
            {[
              ...shown.tags.slice(0, visibleRowTags).map((tag) => ({ key: `tag:${tag}`, tag })),
              ...(hiddenTags > 0 ? [{ key: "more", tag: `+${hiddenTags} more` }] : []),
            ].map(({ key, tag }) => (
              <View
                key={key}
                style={{
                  maxWidth: "100%",
                  borderRadius: 10,
                  paddingHorizontal: spacing.sm,
                  paddingVertical: 2,
                  backgroundColor: t.canvas,
                }}
              >
                <Text numberOfLines={1} style={{ color: roles.labelSecondary, fontSize: 12 }}>
                  {tag}
                </Text>
              </View>
            ))}
          </View>
        )}
      </RowPressable>
      {assignee && !compact && (
        <View style={{ paddingTop: spacing.xs }}>
          <Avatar person={assignee} size={24} />
        </View>
      )}
      {menu}
    </Arrive>
  );
  return swipe && !selecting ? <SwipeRow {...swipe}>{row}</SwipeRow> : row;
}
