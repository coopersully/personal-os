import {
  type ChangeMailView,
  MAIL_VIEW_LIMIT,
  type MailAccountCapabilities,
  type MailSetupAccount,
  type SavedMailView,
  savedMailViewSchema,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { actionToast, confirmWithUndo, dismissToast } from "../../components/action-toast";
import { Action, Field } from "../../components/forms/form-rows";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { accountName, canRestoreMailView } from "./account-identity";
import { messageMeta, useMail } from "./data";
import { privateSearchId } from "./private-search-id";

const actions = {
  read: "Read",
  archive: "Archive",
  labels: "Labels",
  move: "Move",
  star: "Star",
  spamReversal: "Move out of spam",
  snooze: "Snooze",
  unsubscribe: "Unsubscribe",
  attachments: "Download attachments",
  drafts: "Drafts",
  send: "Send",
  providerFilters: "Provider filters",
} satisfies Record<keyof MailAccountCapabilities, string>;

const status = {
  available: "Available",
  unavailable: "Unavailable",
  reconnect: "Reconnect",
  local: "In nohmi",
  unknown: "Unknown",
};

export function AccountCapabilities({
  accounts,
  stale,
}: {
  accounts: MailSetupAccount[];
  stale: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Action
        label={open ? "Hide account capabilities" : "Account capabilities"}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <View style={{ gap: spacing.md }}>
          <Text style={{ color: t.secondary }}>
            Connection access for the selected inboxes. Rules in nohmi are separate from provider
            filters.
          </Text>
          {!accounts.length && (
            <Text style={{ color: t.secondary }}>Account access is unknown.</Text>
          )}
          {accounts.map((row) => (
            <View key={row.accountId} style={{ gap: spacing.xs }}>
              <Text accessibilityRole="header" style={{ color: t.ink, fontWeight: "600" }}>
                {accountName(accounts, row)}
              </Text>
              {(Object.keys(actions) as (keyof MailAccountCapabilities)[]).map((key) => {
                const grant = row.capabilities?.[key];
                const state =
                  grant === "available"
                    ? row.health?.state === "reconnect"
                      ? "reconnect"
                      : stale || row.historyCoverage === "stale"
                        ? "unknown"
                        : grant
                    : (grant ?? "unknown");
                return (
                  <View
                    key={key}
                    accessible
                    accessibilityLabel={`${actions[key]}, ${status[state]}`}
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: spacing.md,
                    }}
                  >
                    <Text style={{ color: t.ink, flexShrink: 1 }}>{actions[key]}</Text>
                    <Text style={{ color: t.secondary }}>{status[state]}</Text>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      )}
    </>
  );
}

export type EditView = { view: SavedMailView; revision: number };

export function ViewControls({
  accounts,
  viewAccounts,
  stale,
  query,
  account,
  editing,
  edit,
  open,
}: {
  accounts: MailSetupAccount[];
  viewAccounts: MailSetupAccount[];
  stale: boolean;
  query: string;
  account: string | undefined;
  editing: EditView | undefined;
  edit: (row: EditView | undefined) => void;
  open: (query: string, ids: string[]) => void;
}) {
  const t = useTheme();
  const { owner, epoch, api } = useMail();
  const { session } = useAuth();
  const live = useRef(owner);
  live.current = owner;
  const current = () => !!owner && live.current === owner && session.epoch() === epoch;
  const client = useQueryClient();
  const key = ["mail", owner, "private-views", epoch] as const;
  const list = useQuery({
    queryKey: key,
    queryFn: () => api.getSavedMailViews(),
    enabled: !!owner,
    meta: messageMeta,
    gcTime: 0,
    retry: false,
  });
  const [name, setName] = useState(editing?.view.name ?? "");
  const [removing, remove] = useState<{ id: string; revision: number }>();
  const [pending, busy] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const saving = useRef(false);
  const revision = list.data?.revision;
  const changed = !!editing && editing.revision !== revision;
  const accountIds = account
    ? [account]
    : (editing?.view.accountIds ?? accounts.map((row) => row.accountId));
  const available = (ids: string[]) => !stale && canRestoreMailView(viewAccounts, ids, accounts);
  const names = (ids: string[]) =>
    ids
      .map((id) => {
        const row = viewAccounts.find((item) => item.accountId === id);
        return row ? accountName(viewAccounts, row) : "Unavailable inbox";
      })
      .join(", ");
  const update = async (input: ChangeMailView) => {
    if (saving.current || !current()) return;
    saving.current = true;
    busy(true);
    const deleting = "removeId" in input;
    const id = actionToast(deleting ? "Removing view…" : "Saving view…").loading();
    try {
      const saved = await api.changeMailView(input);
      if (!current() || !active.current) {
        dismissToast(id);
        return;
      }
      client.setQueryData(key, saved);
      edit(undefined);
      remove(undefined);
      setName("");
      const viewId = deleting ? input.removeId : input.view.id;
      const previous = list.data?.views.find((view) => view.id === viewId);
      const inverse = previous ? { view: previous } : { removeId: viewId };
      confirmWithUndo(
        deleting ? "View removed" : "View saved",
        { id },
        {
          current,
          revert: async () => {
            try {
              const restored = await api.changeMailView({
                ...inverse,
                expectedRevision: saved.revision,
              });
              if (current() && client.getQueryState(key)) client.setQueryData(key, restored);
              return "undone";
            } catch (error) {
              if (current()) void client.invalidateQueries({ queryKey: key, exact: true });
              return error instanceof Error && "status" in error && error.status === 409
                ? "changed"
                : "failed";
            }
          },
        },
      );
    } catch {
      if (!current() || !active.current) {
        dismissToast(id);
        return;
      }
      actionToast(deleting ? "Couldn’t remove view" : "Couldn’t save view").error({
        id,
        description: "Check the latest views and try again.",
      });
      remove(undefined);
      void list.refetch();
    } finally {
      saving.current = false;
      if (active.current) busy(false);
    }
  };
  if (list.isError)
    return <Action label="Retry loading saved views" onPress={() => void list.refetch()} />;
  if (!list.data || revision === undefined)
    return <Text style={{ color: t.secondary }}>Loading saved views…</Text>;
  const views = list.data.views;
  const duplicate = views.some(
    (row) => row.id !== editing?.view.id && row.name.toLowerCase() === name.trim().toLowerCase(),
  );
  const full = !editing && views.length >= MAIL_VIEW_LIMIT;
  const candidate = savedMailViewSchema.safeParse({
    id: editing?.view.id ?? accountIds[0],
    name,
    query,
    accountIds,
  });
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={{ color: t.secondary }}>
        Views use the saved inboxes. Waiting in the unified Inbox includes sent and archived mail.
        Choosing a folder limits results to that folder.
      </Text>
      {views.map((view) => {
        const usable = available(view.accountIds);
        return (
          <View key={view.id}>
            <Text style={{ color: t.ink, fontWeight: "600" }}>{view.name}</Text>
            <Text style={{ color: t.secondary }}>{names(view.accountIds)}</Text>
            {!usable && (
              <Text style={{ color: t.secondary }}>
                Select or reconnect the saved inboxes to open this view.
              </Text>
            )}
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              <Action
                label="Open"
                accessibilityLabel={`Open ${view.name}`}
                disabled={pending || !usable}
                onPress={() => open(view.query, view.accountIds)}
              />
              <Action
                label="Edit"
                accessibilityLabel={`Edit ${view.name}`}
                disabled={pending || !usable}
                onPress={() => {
                  edit({ view, revision });
                  setName(view.name);
                  remove(undefined);
                }}
              />
              {removing?.id === view.id && removing.revision === revision ? (
                <>
                  <Action
                    destructive
                    label="Confirm removal"
                    disabled={pending}
                    onPress={() => void update({ expectedRevision: revision, removeId: view.id })}
                  />
                  <Action label="Cancel" onPress={() => remove(undefined)} />
                </>
              ) : (
                <Action
                  label="Remove"
                  accessibilityLabel={`Remove ${view.name}`}
                  disabled={pending}
                  onPress={() => remove({ id: view.id, revision })}
                />
              )}
            </View>
          </View>
        );
      })}
      <Field label="View name" value={name} onChangeText={setName} maxLength={60} />
      <Text style={{ color: t.secondary }}>{names(accountIds)}</Text>
      {changed ? (
        <Text style={{ color: t.secondary }}>
          This view changed. Choose Edit again to load the latest version.
        </Text>
      ) : duplicate ? (
        <Text style={{ color: t.secondary }}>Choose another view name.</Text>
      ) : full ? (
        <Text style={{ color: t.secondary }}>Remove a view to save another.</Text>
      ) : !available(accountIds) ? (
        <Text style={{ color: t.secondary }}>
          Check access to the selected inboxes before saving.
        </Text>
      ) : !query ? (
        <Text style={{ color: t.secondary }}>Add a search filter to save a view.</Text>
      ) : null}
      <Action
        label={editing ? "Update view" : "Save view"}
        disabled={
          pending || changed || duplicate || full || !available(accountIds) || !candidate.success
        }
        onPress={() => {
          if (candidate.success)
            void update({
              expectedRevision: revision,
              view: { ...candidate.data, id: editing?.view.id ?? privateSearchId() },
            });
        }}
      />
    </View>
  );
}
