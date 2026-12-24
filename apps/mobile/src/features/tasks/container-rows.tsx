import type { TaskList, TaskProject } from "@personal-os/domain";
import { FlatList, Pressable, Text, View } from "react-native";
import { MeterFill } from "../../components/motion";
import { hasPictures } from "../../components/picture-chrome";
import { RowActions } from "../../components/row-actions";
import { radius, spacing, touchTarget, useTheme, withAlpha, workspaceColor } from "../../theme";
import { useLooks } from "../appearance/data";
import { containerLook, RecordIcon } from "../appearance/record-icon";
import { finishedProjectLabel } from "./container-directory";
import { listTint } from "./list-presentation";
import {
  type TaskScope,
  tracksProgress,
  useItemCounts,
  useProjectProgress,
} from "./navigation-counts";
import { formatTargetDate, itemCount } from "./presentation";
import { ProjectPath } from "./project-path";
import { Action, groupEdges, styles } from "./ui";

type ContainerRowActions = {
  first: boolean;
  last: boolean;
  pinned: boolean;
  /** The list the row opens. The row reads its total, so only drawn rows ask for one. */
  scope: TaskScope;
  disabled: boolean;
  onOpen: () => void;
  onPin: () => void;
  onEdit: () => void;
};
/** Pin and edit, in one menu: a card's trailing corner, or centered on a slim row. */
function RecordMenu({
  name,
  editable = true,
  pinned,
  disabled,
  onPin,
  onEdit,
  placement,
}: Pick<ContainerRowActions, "pinned" | "disabled" | "onPin" | "onEdit"> & {
  name: string;
  editable?: boolean;
  placement?: "header";
}) {
  return (
    <RowActions
      label={`Actions for ${name}`}
      placement={placement}
      actions={[
        {
          id: "pin",
          label: `${pinned ? "Unpin" : "Pin"} ${name}`,
          icon: "pin",
          onPress: onPin,
          disabled,
        },
        ...(editable
          ? [{ id: "edit", label: `Edit ${name}`, icon: "settings" as const, onPress: onEdit }]
          : []),
      ]}
    />
  );
}

/** A list is a place to keep things: a slim row with a round icon and how much is in it. */
export function ListRow({ record, ...actions }: ContainerRowActions & { record: TaskList }) {
  const t = useTheme();
  const [count] = useItemCounts([actions.scope]);
  const look = containerLook("list", record, useLooks()("task_list", record.id));
  const permanent = record.kind === "inbox";
  return (
    <View
      style={[
        styles.row,
        groupEdges(actions.first, actions.last),
        { backgroundColor: t.surface, paddingRight: spacing.sm },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${record.name}`}
        accessibilityValue={count === undefined ? undefined : { text: itemCount(count) }}
        onPress={actions.onOpen}
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: touchTarget,
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.md,
        }}
      >
        <RecordIcon {...look} shape="round" size={36} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: t.ink, fontSize: 17 }}>{record.name}</Text>
          {!!record.description && (
            <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 13 }}>
              {record.description}
            </Text>
          )}
          {permanent && <Text style={{ color: t.secondary, fontSize: 13 }}>Permanent</Text>}
        </View>
        {count !== undefined && (
          <Text style={{ color: t.secondary, fontSize: 13, fontVariant: ["tabular-nums"] }}>
            {itemCount(count)}
          </Text>
        )}
      </Pressable>
      <View style={{ alignSelf: "center" }}>
        <RecordMenu name={record.name} editable={!permanent} placement="header" {...actions} />
      </View>
    </View>
  );
}

/** A project has an end: a card with a square icon, how far it is, the next step and its date. */
export function ProjectRow({
  record,
  listName,
  ...actions
}: ContainerRowActions & { record: TaskProject; listName?: string }) {
  const t = useTheme();
  const progress = useProjectProgress(record);
  // An open project says how much is done instead, so only the others need their total.
  const [count] = useItemCounts(tracksProgress(record) ? [] : [actions.scope]);
  const look = containerLook("project", record, useLooks()("task_project", record.id));
  const state = finishedProjectLabel(record);
  const color = listTint(look.color, t.dark, workspaceColor(t, "tasks"));
  const measured = !!progress && progress.total > 0;
  const amount = measured
    ? `${progress.done} of ${progress.total} done`
    : progress
      ? itemCount(0)
      : count === undefined
        ? null
        : itemCount(count);
  return (
    <View
      style={{
        padding: spacing.lg,
        gap: spacing.md,
        marginBottom: actions.last ? 0 : spacing.md,
        borderRadius: hasPictures ? 24 : radius.panel,
        borderCurve: "continuous",
        backgroundColor: hasPictures ? withAlpha(color, t.dark ? 0.2 : 0.13) : t.surface,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${record.name}${state ? `, ${state.toLocaleLowerCase()}` : ""}`}
        accessibilityValue={amount ? { text: amount } : undefined}
        accessibilityHint={progress?.next ? `Next: ${progress.next}` : undefined}
        onPress={actions.onOpen}
        style={{ gap: spacing.md }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.md,
            paddingRight: touchTarget,
          }}
        >
          {hasPictures ? (
            <RecordIcon icon={look.icon} color={color} size={48} solid />
          ) : (
            <RecordIcon {...look} size={44} />
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: t.ink, fontSize: 18, fontWeight: "600" }}>{record.name}</Text>
            <Text numberOfLines={2} style={{ color: t.secondary, fontSize: 13 }}>
              {[
                state,
                listName,
                record.targetDate ? `By ${formatTargetDate(record.targetDate)}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
        </View>
        {measured && hasPictures && (
          <ProjectPath
            testID={`project-progress-${record.id}`}
            done={progress.done}
            total={progress.total}
            color={color}
          />
        )}
        {measured && !hasPictures && (
          <View
            testID={`project-progress-${record.id}`}
            style={{ height: 6, borderRadius: 3, backgroundColor: t.line, overflow: "hidden" }}
          >
            <MeterFill
              percent={(progress.done / progress.total) * 100}
              style={{ height: 6, backgroundColor: color }}
            />
          </View>
        )}
        {(amount || progress?.next) && (
          <View style={{ flexDirection: "row", gap: spacing.md }}>
            <Text numberOfLines={1} style={{ flex: 1, color: t.ink, fontSize: 15 }}>
              {progress?.next ? `Next: ${progress.next}` : ""}
            </Text>
            {amount && <Text style={{ color: t.secondary, fontSize: 13 }}>{amount}</Text>}
          </View>
        )}
      </Pressable>
      <View style={{ position: "absolute", top: spacing.lg, right: spacing.md }}>
        <RecordMenu name={record.name} {...actions} />
      </View>
    </View>
  );
}
export function PinnedContainers({
  items,
  kind,
  onOpen,
  scopeOf,
  loading = false,
  onRetry,
  onPin,
  onEdit,
  disabled = false,
}: {
  items: Array<TaskList | TaskProject>;
  kind: "list" | "project";
  onOpen: (record: TaskList | TaskProject) => void;
  /** The list each card opens, and so counts. */
  scopeOf: (record: TaskList | TaskProject) => TaskScope;
  loading?: boolean;
  onRetry?: () => void;
  onPin: (record: TaskList | TaskProject) => void;
  onEdit: (record: TaskList | TaskProject) => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  if (!items.length && !onRetry) return null;
  return (
    <View style={{ marginBottom: spacing.xl, gap: spacing.sm }}>
      <Text accessibilityRole="header" style={{ fontSize: 13, color: t.secondary }}>
        Pinned {kind === "list" ? "lists" : "projects"}
      </Text>
      {onRetry ? (
        <Action label="Retry pins" onPress={onRetry} />
      ) : loading ? (
        <Text style={{ color: t.secondary }}>Loading pins…</Text>
      ) : (
        <FlatList
          horizontal
          data={items}
          keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: spacing.md }}
          renderItem={({ item }) => (
            <PinnedCard
              item={item}
              kind={kind}
              scope={scopeOf(item)}
              disabled={disabled}
              onOpen={onOpen}
              onPin={onPin}
              onEdit={onEdit}
            />
          )}
        />
      )}
    </View>
  );
}
/** A pinned card reads its own count, so only the cards the row has drawn ask for one. */
function PinnedCard({
  item,
  kind,
  scope,
  disabled,
  onOpen,
  onPin,
  onEdit,
}: {
  item: TaskList | TaskProject;
  kind: "list" | "project";
  scope: TaskScope;
  disabled: boolean;
  onOpen: (record: TaskList | TaskProject) => void;
  onPin: (record: TaskList | TaskProject) => void;
  onEdit: (record: TaskList | TaskProject) => void;
}) {
  const t = useTheme();
  const state = "lifecycle" in item ? finishedProjectLabel(item) : null;
  const [count] = useItemCounts([scope]);
  const chosen = useLooks()(kind === "list" ? "task_list" : "task_project", item.id);
  const look = containerLook(kind, item, chosen);
  return (
    <View
      style={{
        width: 180,
        minHeight: 96,
        padding: spacing.lg,
        gap: spacing.sm,
        borderRadius: radius.panel,
        backgroundColor: t.surface,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          justifyContent: "space-between",
        }}
      >
        <RecordIcon {...look} shape={kind === "list" ? "round" : "square"} size={36} />
        <RowActions
          label={`Actions for ${item.name}`}
          actions={[
            {
              id: "unpin",
              label: `Unpin ${item.name}`,
              icon: "pin",
              onPress: () => onPin(item),
              disabled,
            },
            ...("kind" in item && item.kind === "inbox"
              ? []
              : [
                  {
                    id: "edit",
                    label: `Edit ${item.name}`,
                    icon: "settings" as const,
                    onPress: () => onEdit(item),
                  },
                ]),
          ]}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open pinned ${kind}: ${item.name}${state ? `, ${state.toLocaleLowerCase()}` : ""}`}
        accessibilityValue={count === undefined ? undefined : { text: itemCount(count) }}
        onPress={() => onOpen(item)}
        style={{ minHeight: touchTarget, justifyContent: "center" }}
      >
        <Text numberOfLines={2} style={{ fontSize: 16, fontWeight: "600", color: t.ink }}>
          {item.name}
        </Text>
        {"kind" in item && item.kind === "inbox" && (
          <Text style={{ color: t.secondary, fontSize: 12 }}>Permanent</Text>
        )}
        {state && <Text style={{ color: t.secondary, fontSize: 12 }}>{state}</Text>}
        {count !== undefined && (
          <Text style={{ color: t.secondary, fontSize: 12 }}>{itemCount(count)}</Text>
        )}
      </Pressable>
    </View>
  );
}
