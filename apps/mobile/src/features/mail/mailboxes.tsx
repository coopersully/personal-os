import type { MailDraft } from "@personal-os/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import {
  Action,
  NavigationRow,
  Section,
  SectionItem,
  SectionNote,
} from "../../components/forms/form-rows";
import { Icon } from "../../components/icons";
import { Placeholder } from "../../components/placeholder";
import { RecordRow } from "../../components/record-row";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { byDisplayName } from "../../lib/display-order";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { confirm } from "../tasks/ui";
import { MailComposer } from "./composer";
import { type ComposerGuard, guardConversationComposer } from "./composer-guard";
import {
  confirmMailRead,
  retryMailRead,
  useMail,
  useMailAccounts,
  useMailRevalidation,
} from "./data";
import { type ComposeStart, draftRecipients, draftStage, draftStart } from "./draft-logic";
import {
  sendUnconfirmed,
  useDraftWrites,
  useMailDrafts,
  useUnconfirmedSendsRestored,
} from "./drafts";
import { useHeldSends } from "./held-send";
import {
  inboxScope,
  type MailScope,
  mailboxIcon,
  mailboxLabel,
  scopeTarget,
  snoozedScope,
  sortMailboxes,
} from "./logic";
import { MailThreadList } from "./thread-list";

/**
 * Every connected account's mailboxes. Choosing one shows its conversations in place, and a
 * search typed over the list shows matches from every inbox.
 */
export function MailboxesScreen({
  draftsOnly = false,
  beside = false,
  onWriting,
  inlineDrafts = false,
  accountIds = [],
  search = "",
}: {
  draftsOnly?: boolean;
  /** There is room for an open draft beside the list. */
  beside?: boolean;
  /** Told when a draft opens or closes. */
  onWriting?: (writing: boolean) => void;
  inlineDrafts?: boolean;
  accountIds?: string[];
  search?: string;
} = {}) {
  const t = useTheme();
  const accounts = useMailAccounts();
  useMailRevalidation();
  const [scope, setScope] = useState<MailScope | null>(null);
  const drafts = useMailDrafts();
  const writes = useDraftWrites();
  // A draft that may already have been sent is settled on its own page.
  const hold = (draft: MailDraft): RowAction[] | undefined =>
    draftStage(draft) === "editable" && !sendUnconfirmed(owner, draft.id)
      ? [
          {
            id: "discard",
            label: "Discard draft",
            icon: "trash",
            destructive: true,
            disabled: writes.pending,
            onPress: () =>
              confirm(
                "Discard this draft?",
                "The draft is deleted. This can’t be undone.",
                () => void writes.discard(draft),
                true,
              ),
          },
        ]
      : undefined;
  const held = useHeldSends();
  const { owner } = useMail();
  // A draft is not opened until the device's record of unsettled sends is back.
  const restored = useUnconfirmedSendsRestored();
  const [composing, setComposing] = useState<ComposeStart | null>(null);
  const writing = !!composing;
  useEffect(() => onWriting?.(writing), [onWriting, writing]);
  // In the browser the list stays beside an open draft, so another draft asks that one first,
  // and so does leaving Drafts.
  const composerGuard = useRef<ComposerGuard | null>(null);
  const releaseGuard = useRef<(() => void) | null>(null);
  const guardDraft = (guard: ComposerGuard | null) => {
    composerGuard.current = guard;
    releaseGuard.current?.();
    releaseGuard.current = guard && guardConversationComposer(guard);
  };
  const openDraft = (draft: MailDraft) => {
    if (composing?.draft?.id === draft.id) return;
    const open = () => setComposing(draftStart(draft));
    if (composerGuard.current) composerGuard.current(open);
    else open();
  };
  // Sent drafts are history the mailbox already shows; only unsent ones need the person.
  const unsent = drafts.data?.filter(
    (draft) =>
      draftStage(draft) !== "sent" &&
      !held.has(draft.id) &&
      (!accountIds.length || accountIds.includes(draft.accountId)) &&
      (!search ||
        `${draft.subject} ${draftRecipients(draft)}`.toLowerCase().includes(search.toLowerCase())),
  );
  const { mailSearch = "" } = useLocalSearchParams<{ mailSearch?: string }>();
  // A search belongs to the list it was typed over, so it never follows a mailbox switch.
  const show = (next: MailScope | null) => {
    router.setParams({ mailSearch: "" });
    setScope(next);
  };
  // With no mailbox open, a search has no list of its own, so it runs across all inboxes.
  const shown = scope ?? (mailSearch.trim() ? inboxScope : null);
  if (shown && !draftsOnly && !inlineDrafts)
    return <MailThreadList key={scopeTarget(shown)} scope={shown} onBack={() => show(null)} />;
  const accent = workspaceColor(t, "mail");
  const draftSection = (
    <Section title="Drafts">
      {drafts.isPending || restored.state === "pending" ? (
        <Placeholder label="Loading drafts" />
      ) : !unsent || restored.state === "failed" ? (
        <SettingsAccentProvider workspace="mail">
          <View style={{ flexDirection: "row", paddingHorizontal: spacing.sm }}>
            <Action
              label="Load drafts"
              onPress={() =>
                void retryMailRead(async () => {
                  const [read, marks] = await Promise.all([drafts.refetch(), restored.retry()]);
                  return { isError: read.isError || !marks };
                })
              }
            />
          </View>
        </SettingsAccentProvider>
      ) : unsent.length ? (
        unsent.map((draft) => (
          <SectionItem key={draft.id}>
            <RecordRow
              title={draft.subject || "No subject"}
              subtitle={draftRecipients(draft)}
              subtitleLines={1}
              value={
                draftStage(draft) === "review" || sendUnconfirmed(owner, draft.id)
                  ? "Needs review"
                  : draftStage(draft) === "sending"
                    ? "Sending"
                    : undefined
              }
              valueTone={
                draftStage(draft) === "review" || sendUnconfirmed(owner, draft.id)
                  ? "attention"
                  : undefined
              }
              leading={<Icon name="edit" color={accent} />}
              accessibilityHint="Opens this draft."
              onPress={() => openDraft(draft)}
              hold={hold(draft)}
            />
          </SectionItem>
        ))
      ) : (
        <SectionNote>No drafts. Drafts an agent prepares for you appear here.</SectionNote>
      )}
    </Section>
  );
  const composer = composing && (
    <MailComposer
      key={composing.draft?.id}
      start={composing}
      close={() => setComposing(null)}
      onGuard={guardDraft}
    />
  );
  if (inlineDrafts)
    return (
      <>
        {draftSection}
        {composer}
      </>
    );
  // Only the browser shows Drafts alone. An open draft takes the list's place, or sits beside it.
  if (draftsOnly)
    return (
      <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
        {(!composer || beside) && (
          <View style={{ flex: 1, minWidth: 0 }}>
            <Screen chrome onRefresh={() => confirmMailRead(drafts.refetch())}>
              {draftSection}
            </Screen>
          </View>
        )}
        {composer && <View style={{ flex: 2, minWidth: 0 }}>{composer}</View>}
      </View>
    );
  return (
    <Screen
      chrome
      onRefresh={() =>
        Promise.all([confirmMailRead(accounts.refetch()), confirmMailRead(drafts.refetch())])
      }
    >
      <View style={{ gap: spacing.lg, paddingTop: spacing.sm, paddingBottom: 100 }}>
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.6}
          style={{ color: t.ink, fontSize: 28, fontWeight: "700" }}
        >
          Mailboxes
        </Text>
        <Section>
          <NavigationRow
            label="Review lists"
            icon="mail"
            onPress={() => router.push("/mail/managed")}
          />
        </Section>
        {accounts.isPending ? (
          <Placeholder label="Loading mailboxes" />
        ) : !accounts.data ? (
          <View style={{ gap: spacing.sm, alignItems: "center", paddingTop: spacing.xl }}>
            <Text style={{ color: t.ink, fontSize: 20, fontWeight: "600" }}>
              Mailboxes aren’t available
            </Text>
            <SettingsAccentProvider workspace="mail">
              <Action
                label="Try again"
                onPress={() => void retryMailRead(() => accounts.refetch())}
              />
            </SettingsAccentProvider>
          </View>
        ) : !accounts.data.length ? (
          <Text style={{ color: t.secondary, fontSize: 15 }}>
            Connect a mailbox in Settings to see your messages.
          </Text>
        ) : (
          <View>
            <Section>
              <SectionItem>
                <RecordRow
                  centered
                  title="All inboxes"
                  leading={<Icon name="inbox" color={accent} />}
                  onPress={() => show(inboxScope)}
                />
              </SectionItem>
              <SectionItem>
                <RecordRow
                  centered
                  title="Snoozed"
                  leading={<Icon name="clock" color={accent} />}
                  accessibilityHint="Shows the conversations you snoozed."
                  onPress={() => show(snoozedScope)}
                />
              </SectionItem>
            </Section>
            {draftSection}
            {byDisplayName(accounts.data, (account) => account.label).map((account) => (
              <Section
                key={account.accountId}
                title={
                  account.email && account.email !== account.label
                    ? `${account.label} · ${account.email}`
                    : account.label
                }
              >
                {account.mailboxes.length ? (
                  sortMailboxes(account.mailboxes).map((mailbox) => (
                    <SectionItem key={mailbox.id}>
                      {/* Labelled here so the unread count is read with the name, not as a hint. */}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          mailbox.unreadCount
                            ? `${mailboxLabel(mailbox)}, ${mailbox.unreadCount} unread`
                            : mailboxLabel(mailbox)
                        }
                        accessibilityHint="Shows this mailbox's conversations."
                        style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}
                        onPress={() =>
                          show({
                            kind: "mailbox",
                            mailboxId: mailbox.id,
                            title: mailboxLabel(mailbox),
                            account: account.label,
                          })
                        }
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <RecordRow
                            centered
                            title={mailboxLabel(mailbox)}
                            value={mailbox.unreadCount ? String(mailbox.unreadCount) : undefined}
                            leading={<Icon name={mailboxIcon(mailbox.role)} color={accent} />}
                          />
                        </View>
                        <Chevron />
                      </Pressable>
                    </SectionItem>
                  ))
                ) : (
                  <SectionNote>No mailboxes have synced for this account yet.</SectionNote>
                )}
              </Section>
            ))}
          </View>
        )}
      </View>
      {composer}
    </Screen>
  );
}
