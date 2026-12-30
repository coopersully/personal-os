import {
  type MailAddress,
  type MailFiling,
  type MailGlance,
  type MailGlanceFiled,
  type MailThreadSummary,
  mailFilingLabel,
} from "@personal-os/domain";
import type { ReactNode } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import { HoldPressable } from "../../components/hold-pressable";
import { Icon, type IconName } from "../../components/icons";
import type { RowAction } from "../../components/row-action-button";
import { RowPressable } from "../../components/row-pressable";
import { separatorWidth } from "../../components/separator";
import { spacing, touchTarget, useTheme } from "../../theme";
import { useMail, useNamedThreads } from "./data";
import { accountNotices, subjectText, waitedFor } from "./inbox-glance";
import { messageTime, senderName } from "./logic";
import { useExpectNoReply } from "./rules";
import { SenderAvatar } from "./sender-avatar";
import { SwipeConversation } from "./swipe-conversation";

/** Rows in each group before it offers the rest. */
const SHOWN = 3;

function InboxSectionTitle({ title, count }: { title: string; count?: number }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, flexShrink: 1 }}>
      <Text
        accessibilityRole="header"
        style={{ color: t.ink, fontSize: 20, fontWeight: "700", flex: 1 }}
      >
        {title}
      </Text>
      {!!count && <Text style={{ color: t.secondary, fontSize: 15 }}>{count}</Text>}
    </View>
  );
}

function PersonRow({
  from,
  title,
  detail,
  time,
  divided,
  onPress,
  hold,
}: {
  from: MailAddress;
  title: string;
  detail: string;
  time?: string;
  divided: boolean;
  onPress: () => void;
  hold: readonly RowAction[] | undefined;
}) {
  const t = useTheme();
  // At accessibility text sizes the time goes below, so the name keeps the row.
  const large = useWindowDimensions().fontScale > 1.4;
  const when = time && <Text style={{ color: t.secondary, fontSize: 14 }}>{time}</Text>;
  return (
    <HoldPressable
      hold={hold}
      name={title}
      accessibilityRole="button"
      accessibilityLabel={[title, detail, time].filter(Boolean).join(". ")}
      accessibilityHint="Opens the conversation"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 60,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderTopWidth: divided ? separatorWidth(0.5) : 0,
        borderColor: t.line,
        backgroundColor: pressed ? t.pressed : undefined,
      })}
    >
      <SenderAvatar from={from} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={large ? 2 : 1}
          style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}
        >
          {title}
        </Text>
        <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 14 }}>
          {detail}
        </Text>
        {large && when}
      </View>
      {!large && when}
    </HoldPressable>
  );
}

function Group({ children, more }: { children: ReactNode; more?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ backgroundColor: t.surface, borderRadius: 22, overflow: "hidden" }}>
      {children}
      {more}
    </View>
  );
}

function ShowAll({ count, what, onPress }: { count: number; what: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={`Show all ${count} ${what}`}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        alignItems: "center",
        justifyContent: "center",
        borderTopWidth: separatorWidth(0.5),
        borderColor: t.line,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>Show all {count}</Text>
    </RowPressable>
  );
}

const filingIcon: Record<MailFiling, IconName> = {
  receipt: "receipt",
  build: "code",
  newsletter: "mail",
  code: "key",
};

export const filedCount = (groups: readonly MailGlanceFiled[] = []) =>
  groups.reduce((total, { count }) => total + count, 0);

/** A row that stands for several emails: what they are, how many, and who sent them. */
function GroupRow({
  icon,
  title,
  detail,
  count,
  label,
  hint,
  divided = false,
  onPress,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  count: number;
  label: string;
  hint: string;
  divided?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 60,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderTopWidth: divided ? separatorWidth(0.5) : 0,
        borderColor: t.line,
        backgroundColor: pressed ? t.pressed : undefined,
      })}
    >
      <View style={{ width: 38, alignItems: "center" }}>
        <Icon name={icon} size={22} color={t.secondary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
          {title}
        </Text>
        {!!detail && (
          <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 14 }}>
            {detail}
          </Text>
        )}
      </View>
      <Text style={{ color: t.secondary, fontSize: 15 }}>{count}</Text>
    </RowPressable>
  );
}

/** A week of filed mail as a few rows, one for each kind. Nothing in it needs the person. */
function FiledGroups({
  groups,
  open,
}: {
  groups: MailGlanceFiled[];
  open: (filing: MailFiling) => void;
}) {
  return (
    <>
      <InboxSectionTitle title="Updates this week" count={filedCount(groups)} />
      <Group>
        {groups.map(({ filing, count, senders }, index) => (
          <GroupRow
            key={filing}
            icon={filingIcon[filing]}
            title={mailFilingLabel[filing]}
            detail={senders.join(", ")}
            count={count}
            label={`${mailFilingLabel[filing]}. ${count}. ${senders.join(", ")}`}
            hint="Shows these emails"
            divided={index > 0}
            onPress={() => open(filing)}
          />
        ))}
      </Group>
    </>
  );
}

/**
 * The inbox in groups: who needs the person, who they are waiting on, unread account notices and
 * what was filed. A group with nothing in it is left out.
 */
export function InboxSections({
  glance,
  newest,
  open,
  hold,
  search,
  filed,
  recap,
}: {
  glance: MailGlance | undefined;
  /** The first page of conversations, so paging further down adds nothing up here. */
  newest: MailThreadSummary[];
  open: (threadId: string) => void;
  /** What holding a conversation offers, the same as in the list below. */
  hold: (thread: MailThreadSummary) => readonly RowAction[];
  search: (query: string) => void;
  /** Opens one kind of filed mail. */
  filed: (filing: MailFiling) => void;
  /** Opens what was handled today. */
  recap: () => void;
}) {
  const { timeZone } = useMail();
  const expectNoReply = useExpectNoReply();
  const needs = glance?.needsReply.slice(0, SHOWN) ?? [];
  const waiting = glance?.waitingOn.slice(0, SHOWN) ?? [];
  const notices = accountNotices(newest);
  const asking = useNamedThreads(
    needs.map(({ threadId }) => threadId),
    newest,
  );
  return (
    <>
      {needs.length > 0 && glance && (
        <>
          <InboxSectionTitle title="Needs a reply" count={glance.counts.needReply} />
          <Group
            more={
              glance.counts.needReply > needs.length && (
                <ShowAll
                  count={glance.counts.needReply}
                  what="that need a reply"
                  onPress={() => search("reply:needed")}
                />
              )
            }
          >
            {needs.map((need, index) => {
              const thread = asking.get(need.threadId);
              return (
                <PersonRow
                  key={need.threadId}
                  divided={index > 0}
                  from={need.from}
                  title={senderName(need.from)}
                  detail={`${subjectText(need.subject)}${need.draftReady ? " · draft ready" : ""}`}
                  time={messageTime(need.waitingSince)}
                  onPress={() => open(need.threadId)}
                  hold={thread && hold(thread)}
                />
              );
            })}
          </Group>
        </>
      )}
      {waiting.length > 0 && glance && (
        <>
          <InboxSectionTitle title="Waiting on" count={glance.counts.waiting} />
          <Group
            more={
              glance.counts.waiting > waiting.length && (
                <ShowAll
                  count={glance.counts.waiting}
                  what="waiting on others"
                  onPress={() => search("reply:waiting")}
                />
              )
            }
          >
            {waiting.map((wait, index) => {
              const who = senderName(wait.person);
              const subject = subjectText(wait.subject);
              const since = waitedFor(wait.since, glance.generatedAt, timeZone);
              const actions: RowAction[] = [
                {
                  id: "no-reply",
                  label: "Not waiting",
                  icon: "check",
                  onPress: () => void expectNoReply(wait.threadId, wait.receivedAt),
                },
              ];
              return (
                <SwipeConversation
                  key={wait.threadId}
                  selecting={false}
                  swipe={{ left: "no-reply", right: "no-reply" }}
                  actions={actions}
                >
                  <PersonRow
                    divided={index > 0}
                    from={wait.person}
                    // A message to several people has no one person to name.
                    title={who || subject}
                    detail={who ? `${subject} · ${since}` : since}
                    onPress={() => open(wait.threadId)}
                    hold={actions}
                  />
                </SwipeConversation>
              );
            })}
          </Group>
        </>
      )}
      {notices.length > 0 && (
        <>
          <InboxSectionTitle title="Account notices" />
          <Group>
            {notices.map((notice, index) => (
              <PersonRow
                key={notice.id}
                divided={index > 0}
                from={notice.from}
                title={senderName(notice.from)}
                detail={subjectText(notice.subject)}
                time={messageTime(notice.receivedAt)}
                onPress={() => open(notice.id)}
                hold={hold(notice)}
              />
            ))}
          </Group>
        </>
      )}
      {!!glance?.filed?.length && <FiledGroups groups={glance.filed} open={filed} />}
      {!!glance?.counts.handledToday && (
        <Group>
          <GroupRow
            icon="check"
            title="Handled today"
            count={glance.counts.handledToday}
            label={`${glance.counts.handledToday} handled today`}
            hint="Shows what was handled for you today"
            onPress={recap}
          />
        </Group>
      )}
    </>
  );
}
