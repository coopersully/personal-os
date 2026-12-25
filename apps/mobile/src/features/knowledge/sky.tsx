import type {
  KnowledgeCluster,
  KnowledgeOverview,
  KnowledgeOverviewMemory,
  KnowledgeQuestion,
} from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { type ReactNode, useCallback, useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { actionToast, type UndoOutcome } from "../../components/action-toast";
import { Chevron } from "../../components/chevron";
import { rowTone } from "../../components/forms/row-look";
import { useWorkspaceHeader } from "../../components/header-page";
import { picturePalette } from "../../components/picture-palette";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { Placeholder } from "../../components/placeholder";
import { RoundButton } from "../../components/round-button";
import type { RowAction } from "../../components/row-action-button";
import { useTheme } from "../../theme";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  type StackDecision,
} from "../decisions/decision-stack";
import { SettingsActionRow } from "../settings/settings-row";
import { PageRow, PageTitle, Patch, RowGroup, SectionTitle } from "../tasks/page-parts";
import {
  type MemoryAccess,
  type MemoryApi,
  readMemory,
  statusOf,
  useMemoryResource,
} from "./authority";
import { MemoryBody, MemoryText } from "./controls";
import { MemorySkyArt } from "./memory-picture";
import { memoryAge, memoryLabel, memorySource } from "./presentation";
import type { MemoryHold } from "./row-actions";
import {
  clusterLooks,
  dotsPerCluster,
  type SkyCluster,
  skyArtHeight,
  skyClusters,
} from "./sky-layout";

const clusterIcons = {
  people: "people",
  places: "location",
  routines: "history",
  money: "finances",
  work: "briefcase",
  health: "heart",
  you: "profile",
} as const satisfies Record<KnowledgeCluster, string>;
/** The same hues as the sky, deepened until white reads on them. */
const clusterFills: Record<KnowledgeCluster, string> = {
  people: "#b8480b",
  places: "#8a6410",
  routines: "#6a35cf",
  money: "#23784f",
  work: "#2c67b8",
  health: "#b02a66",
  you: rowTone.gray,
};
const memories = (count: number) => `${count} ${count === 1 ? "memory" : "memories"}`;

/** Reads the overview, keeping what was last shown while a changed memory reloads the visit. */
export function useMemoryOverview(
  api: MemoryApi,
  access: MemoryAccess,
  kept: { current: KnowledgeOverview | undefined },
) {
  const load = useCallback(
    async (signal: AbortSignal) => {
      // The browser keeps its list, so it reads nothing here.
      if (!hasPictures) return undefined;
      const value = await readMemory(access, signal, () => api.getKnowledgeOverview());
      if (value) kept.current = value;
      return value;
    },
    [access, api, kept],
  );
  const resource = useMemoryResource(load);
  return { ...resource, value: resource.value ?? kept.current };
}
type Overview = ReturnType<typeof useMemoryOverview>;

/** Whose words these are and how old, for a row that shows only the memory itself. */
const held = (memory: KnowledgeOverviewMemory) =>
  `${memory.ownerHeld ? "You said this" : memory.origin === "stated" ? "From a chat" : "nohmi’s guess"} · Added ${memoryAge(memory.createdAt)}`;

function MemoryRows({
  items,
  open,
  hold,
}: {
  items: readonly KnowledgeOverviewMemory[];
  open: (id: string) => void;
  hold: MemoryHold;
}) {
  return (
    <RowGroup>
      {items.map((memory) => (
        <PageRow
          key={memory.id}
          title={memory.statement}
          detail={held(memory)}
          leading={
            <Patch
              icon={memory.sensitive ? "lock" : clusterIcons[memory.cluster]}
              color={memory.sensitive ? rowTone.gray : clusterFills[memory.cluster]}
            />
          }
          onPress={() => open(memory.id)}
          hold={hold(memory)}
        />
      ))}
    </RowGroup>
  );
}

/** Memory's front page: everything nohmi knows as a night sky, then what only the person can say. */
export function MemorySky({
  api,
  access,
  overview,
  open,
  hold,
  openCluster,
  openPrivate,
  onAdd,
  menu,
}: {
  api: MemoryApi;
  access: MemoryAccess;
  overview: Overview;
  open: (id: string) => void;
  hold: MemoryHold;
  openCluster: (id: KnowledgeCluster) => void;
  openPrivate: () => void;
  onAdd: () => void;
  menu: readonly RowAction[];
}) {
  useWorkspaceHeader({ menu });
  const { value, failed } = overview;
  const clusters = value ? skyClusters(value) : [];
  const artHeight = skyArtHeight(clusters);
  // On a 667-point-high phone a floating button would cover Yes, so it ends the page instead.
  const { height } = useWindowDimensions();
  const inPage = height < 700 && !!value?.questions.length;
  const add = <RoundButton icon="add" workspace="index" label="Add memory" onPress={onAdd} />;
  const total = value?.total ?? 0;
  const newest = value?.memories.filter((memory) => !memory.sensitive).slice(0, 3) ?? [];
  return (
    <View style={{ flex: 1 }}>
      <PictureScreen
        tabBar={false}
        onRefresh={overview.refresh}
        picture={{
          palette: picturePalette.memory,
          title: value
            ? total
              ? `${total} ${total === 1 ? "thing" : "things"} nohmi knows about you`
              : "nohmi doesn’t know you yet"
            : failed
              ? "Memory didn’t load"
              : "What nohmi knows about you",
          detail: value
            ? total
              ? newWords(value.newThisWeek)
              : "Tell it one thing worth remembering"
            : undefined,
          artHeight,
          art: (height) => (
            <MemorySkyArt
              key={value ? "sky" : "empty"}
              clusters={clusters}
              squeeze={height / artHeight}
            />
          ),
          spots: (height) => clusters.map((entry) => spot(entry, height / artHeight, openCluster)),
        }}
      >
        {!value ? (
          failed ? (
            <RowGroup>
              <PageRow
                title="Try again"
                detail="Nothing was changed"
                leading={<Patch icon="refresh" color={rowTone.gray} />}
                onPress={() =>
                  void overview
                    .reload()
                    .catch(() => actionToast("Couldn’t load saved memory.").error())
                }
              />
            </RowGroup>
          ) : (
            <Placeholder shape="card" label="Loading memory" />
          )
        ) : (
          <>
            <MemoryQuestions
              {...{ api, access, open }}
              questions={value.questions}
              waiting={value.questionCount}
              refresh={overview.refresh}
              otherwise={
                newest.length > 0 && (
                  <>
                    <SectionTitle title="Newest" />
                    <MemoryRows items={newest} open={open} hold={hold} />
                  </>
                )
              }
            />
            {value.sensitive > 0 && (
              <RowGroup>
                <PageRow
                  title={privateTitle(value)}
                  detail="Agents only find these by searching"
                  leading={<Patch icon="lock" color={rowTone.gray} />}
                  onPress={openPrivate}
                />
              </RowGroup>
            )}
            {total === 0 && (
              <RowGroup>
                <PageRow
                  title="Remember something"
                  detail="What you tell an agent shows up here too"
                  leading={<Patch icon="memory" color={rowTone.memory} />}
                  onPress={onAdd}
                />
              </RowGroup>
            )}
          </>
        )}
        {/* The last row ends above the round button. */}
        <View style={{ height: 74, marginHorizontal: -18 }}>{inPage && add}</View>
      </PictureScreen>
      {!inPage && add}
    </View>
  );
}

const newWords = (count: number) =>
  count ? `${count} ${count === 1 ? "is" : "are"} new this week` : "Nothing new this week";

function privateTitle({ memories: all, sensitive }: KnowledgeOverview) {
  const hidden = all.filter((memory) => memory.sensitive);
  return hidden.length === sensitive && hidden.every(({ cluster }) => cluster === "health")
    ? "Health notes"
    : "Private notes";
}

function spot(
  { id, label, count, center }: SkyCluster,
  squeeze: number,
  openCluster: (id: KnowledgeCluster) => void,
) {
  return {
    id,
    label: `${label}, ${memories(count)}`,
    x: center.x - 62,
    y: (center.y - 30) * squeeze,
    width: 124,
    height: 80 * squeeze,
    onPress: () => openCluster(id),
  };
}

type Question = StackDecision & { ask: KnowledgeQuestion };

/** One question at a time: a guess to confirm, or an agent's change to something the person said. */
function toDecision(ask: KnowledgeQuestion, open: (id: string) => void): Question {
  const { record, target, statement, targetStatement } = ask;
  const source = memorySource(record, statement);
  const line = statement.replace(/[.?!…]+$/, "");
  return {
    ask,
    key: [record.id, record.revision, target?.revision].join(":"),
    workspace: record.scope.workspace ?? "tasks",
    from: target
      ? { label: "An agent suggests a change", icon: "agent" }
      : { label: source.title, icon: source.icon },
    ...(record.scope.workspace && { helper: memoryLabel(record.scope.workspace) }),
    question: target ? `Change it to “${line}”?` : `${line}?`,
    detail: target ? `You have “${targetStatement}”` : source.detail,
    ...(target && { noLabel: "Keep mine", yesLabel: "Change it" }),
    menu: <OpenMemory onPress={() => open(record.id)} />,
  };
}

function OpenMemory({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open this memory"
      onPress={onPress}
      hitSlop={12}
      style={{ width: 24, alignItems: "flex-end" }}
    >
      <Chevron />
    </Pressable>
  );
}

function MemoryQuestions({
  api,
  access,
  questions,
  waiting,
  refresh,
  open,
  otherwise,
}: {
  api: MemoryApi;
  access: MemoryAccess;
  questions: readonly KnowledgeQuestion[];
  /** Every question, including those past the ones sent. */
  waiting: number;
  refresh: () => Promise<unknown>;
  open: (id: string) => void;
  /** Shown once nothing is left to ask. */
  otherwise: ReactNode;
}) {
  const t = useTheme();
  const [current] = useState(() => access.capture());
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const decisions = questions.map((ask) => toDecision(ask, open));
  const left = waiting - decisions.filter(({ key }) => answered.has(key)).length;
  const reread = () => void refresh().catch(() => {});

  function mark(key: string, done: boolean) {
    setAnswered((keys) => {
      const next = new Set(keys);
      if (done) next.add(key);
      else next.delete(key);
      return next;
    });
    reread();
  }

  async function decide(decision: Question, side: DecisionSide): Promise<DecisionResult> {
    const { record, target } = decision.ask;
    const identity = {
      recordId: record.id,
      expectedRevision: record.revision,
      mutationKey: randomUUID(),
    };
    const yes = side === "yes";
    try {
      await api.updateKnowledge(
        target
          ? {
              action: "resolve_conflict",
              ...identity,
              keep: yes ? "proposed" : "current",
              expectedTargetRevision: target.revision,
            }
          : { action: yes ? "confirm" : "trash", ...identity },
      );
    } catch (error) {
      if (!current()) return { outcome: "abandoned" };
      const status = statusOf(error);
      if (status === 409 || status === 404) {
        reread();
        return { outcome: "stale" };
      }
      return { outcome: status === 401 || status === 403 ? "denied" : "unconfirmed" };
    }
    if (!current()) return { outcome: "abandoned" };
    mark(decision.key, true);
    if (target) return { outcome: "applied", title: yes ? "Memory changed" : "Kept yours" };
    if (yes) return { outcome: "applied", title: "Memory confirmed" };
    return {
      outcome: "applied",
      title: "Moved to Trash",
      undo: async (): Promise<UndoOutcome> => {
        try {
          // Trash keeps the revision, so the one the person answered still names it.
          await api.updateKnowledge({ action: "restore", ...identity, mutationKey: randomUUID() });
        } catch (error) {
          return statusOf(error) === 409 ? "changed" : "failed";
        }
        if (current()) mark(decision.key, false);
        return "undone";
      },
    };
  }

  if (left <= 0 || decisions.length === 0) return otherwise;
  return (
    <>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "baseline",
          justifyContent: "space-between",
          columnGap: 12,
        }}
      >
        <SectionTitle title="Is this right?" />
        <Text style={{ color: t.secondary, fontSize: 15 }}>
          {`${answered.size + 1} of ${answered.size + left}`}
        </Text>
      </View>
      <DecisionStack decisions={decisions} decide={decide} count={null} current={current} />
    </>
  );
}

const pageSize = 60;

/** One cluster of the sky, or everything kept private, as a list to read. */
export function MemoryGroup({
  cluster,
  overview,
  open,
  hold,
  onBack,
}: {
  /** Left out for the private memories. */
  cluster?: KnowledgeCluster;
  overview: Overview;
  open: (id: string) => void;
  hold: MemoryHold;
  onBack: () => void;
}) {
  useWorkspaceHeader({ detail: { title: "Memory", onBack } });
  const [limit, setLimit] = useState(pageSize);
  const { value } = overview;
  const items = value?.memories.filter((memory) =>
    cluster ? memory.cluster === cluster : memory.sensitive,
  );
  const count = cluster
    ? (value?.clusters.find(({ id }) => id === cluster)?.count ?? 0)
    : (value?.sensitive ?? 0);
  const listed = items?.length ?? 0;
  return (
    <MemoryBody onRefresh={overview.refresh}>
      <View style={{ gap: 6 }}>
        <PageTitle
          title={
            cluster ? clusterLooks[cluster].label : value ? privateTitle(value) : "Private notes"
          }
        />
        <MemoryText>
          {[
            memories(count),
            listed < count
              ? `The newest ${listed} are here. Search finds the rest.`
              : cluster && count > dotsPerCluster
                ? `The sky shows the newest ${dotsPerCluster}`
                : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </MemoryText>
      </View>
      {listed > 0 ? (
        <MemoryRows items={items?.slice(0, limit) ?? []} open={open} hold={hold} />
      ) : (
        <MemoryText>{value ? "Nothing is here anymore." : "Memory didn’t load."}</MemoryText>
      )}
      {listed > limit && (
        <SettingsActionRow
          label={`Show ${Math.min(pageSize, listed - limit)} more`}
          onPress={() => setLimit(limit + pageSize)}
        />
      )}
    </MemoryBody>
  );
}
