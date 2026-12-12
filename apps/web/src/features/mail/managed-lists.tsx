import type { ManagedMailList } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/api";
import { QueryFeedback } from "@/components/async-state";
import { useConfirmAction } from "@/components/confirm-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { managedMailKey } from "./managed-navigation";

export function ManagedMailLists({ lists }: { lists: ManagedMailList[] }) {
  const [params] = useSearchParams();
  const listId = params.get("list");
  const selected = lists.find((list) => list.id === listId);
  const [creating, setCreating] = useState(false);
  if (listId)
    return (
      <>
        <Link to="/mail?managed=lists" className="underline">
          All managed lists
        </Link>
        {selected ? (
          <ListDetail key={selected.id} list={selected} />
        ) : (
          <p>This list is no longer available.</p>
        )}
      </>
    );
  return (
    <>
      <div className="divide-y rounded-lg border">
        {lists
          .filter((list) => list.enabled || list.kind === "custom")
          .map((list) => (
            <Link
              key={list.id}
              to={`/mail?managed=lists&list=${encodeURIComponent(list.id)}`}
              className="flex items-center justify-between gap-3 p-3 hover:bg-muted"
            >
              <div>
                <strong>{list.title}</strong>
                <p className="text-sm text-muted-foreground">
                  {list.messages.length} messages ·{" "}
                  {list.retention === "permanent" ? "Permanent" : "30-day retention"}
                </p>
              </div>
              {!list.enabled ? (
                <Badge variant="outline">Paused</Badge>
              ) : (
                !list.read && <Badge>Unread</Badge>
              )}
            </Link>
          ))}
      </div>
      {creating ? (
        <CustomListForm onClose={() => setCreating(false)} />
      ) : (
        <Button className="justify-self-start" onClick={() => setCreating(true)}>
          Create a list
        </Button>
      )}
    </>
  );
}

function ListDetail({ list }: { list: ManagedMailList }) {
  const cache = useQueryClient();
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (!list.read)
      void api
        .markManagedMailListRead(list.id, true, list.updatedAt)
        .then(() => cache.invalidateQueries({ queryKey: managedMailKey }))
        .catch(() => toast.error("Couldn’t mark this list as read."));
  }, [cache, list.id, list.read, list.updatedAt]);
  const [editing, setEditing] = useState(false);
  const navigate = useNavigate();
  const { confirm, confirmation } = useConfirmAction();
  const remove = useFeedbackMutation({
    feedback: {
      action: "remove the message from the list",
      pending: "Removing message…",
      success: "Message removed from list.",
    },
    mutationFn: (id: string) => api.removeManagedMailListMessage(list.id, id),
    onSuccess: () => cache.invalidateQueries({ queryKey: managedMailKey }),
  });
  const erase = useFeedbackMutation({
    feedback: { action: "delete the list", pending: "Deleting list…", success: "List deleted." },
    mutationFn: () => api.deleteManagedMailList(list.id),
    onSuccess: async () => {
      navigate("/mail?managed=lists", { replace: true });
      await cache.invalidateQueries({ queryKey: managedMailKey });
    },
  });
  const readLabel = list.read ? "unread" : "read";
  const read = useFeedbackMutation({
    feedback: {
      action: `mark the list ${readLabel}`,
      pending: `Marking list ${readLabel}…`,
      success: `List marked ${readLabel}.`,
    },
    mutationFn: () => api.markManagedMailListRead(list.id, !list.read),
    onSuccess: () => cache.invalidateQueries({ queryKey: managedMailKey }),
  });
  return (
    <>
      <header>
        <h2 className="text-lg font-semibold">{list.title}</h2>
        <p>{list.description}</p>
        <p className="text-sm text-muted-foreground">
          {list.retention === "permanent" ? "Permanent" : "30-day retention"} · Updated{" "}
          {new Date(list.updatedAt).toLocaleString()}
          {list.expiresAt && ` · Expires ${new Date(list.expiresAt).toLocaleDateString()}`}
        </p>
      </header>
      <div className="flex gap-2">
        <Button variant="outline" disabled={read.isPending} onClick={() => read.mutate()}>
          Mark {readLabel}
        </Button>
        {list.kind === "custom" && !editing && (
          <Button variant="outline" onClick={() => setEditing(true)}>
            Manage list
          </Button>
        )}
      </div>
      {editing && (
        <Button
          variant="destructive"
          className="justify-self-start"
          disabled={erase.isPending}
          onClick={() =>
            confirm({
              title: `Delete ${list.title}?`,
              description:
                "This removes the list and its message links. The messages stay in Mail.",
              actionLabel: "Delete list",
              onConfirm: () => erase.mutate(),
            })
          }
        >
          Delete list
        </Button>
      )}
      {confirmation}
      {editing && <CustomListForm list={list} onClose={() => setEditing(false)} />}
      {list.messages.length ? (
        <ul className="divide-y rounded-lg border">
          {list.messages.map((message) => (
            <li className="flex items-center justify-between gap-2" key={message.messageId}>
              <Link
                className="block p-3 underline"
                to={`/mail?layout=desktop&thread=${encodeURIComponent(message.threadId)}#message-${encodeURIComponent(message.messageId)}`}
              >
                {message.subject || "Untitled message"}
                <span className="block text-sm text-muted-foreground">
                  {message.sender} · {new Date(message.receivedAt).toLocaleDateString()}
                </span>
              </Link>
              <Button
                size="sm"
                variant="ghost"
                disabled={remove.isPending}
                onClick={() => remove.mutate(message.messageId)}
              >
                Remove from list
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p>No messages in this list.</p>
      )}
    </>
  );
}

function CustomListForm({ list, onClose }: { list?: ManagedMailList; onClose: () => void }) {
  const [title, setTitle] = useState(list?.title ?? "");
  const [description, setDescription] = useState(list?.description ?? "");
  const [agentManaged, setAgentManaged] = useState(list?.agentManaged ?? true);
  const [enabled, setEnabled] = useState(list?.enabled ?? true);
  const [retention, setRetention] = useState<ManagedMailList["retention"]>(
    list?.retention ?? "30_days",
  );
  const cache = useQueryClient();
  const save = useFeedbackMutation({
    feedback: { action: "save the managed list", pending: "Saving list…", success: "List saved." },
    mutationFn: () => {
      const input = {
        title: title.trim(),
        description: description.trim(),
        agentManaged,
        enabled,
        retention,
      };
      return list ? api.updateManagedMailList(list.id, input) : api.createManagedMailList(input);
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: managedMailKey });
      onClose();
    },
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="grid gap-3 rounded-lg border p-4"
    >
      <label htmlFor="managed-list-name">
        List name
        <Input
          id="managed-list-name"
          required
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label htmlFor="managed-list-description">
        What belongs here?
        <Textarea
          id="managed-list-description"
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={agentManaged}
          onChange={(e) => setAgentManaged(e.target.checked)}
        />{" "}
        Allow agent management
      </label>
      <label htmlFor="managed-list-retention">
        Retention
        <NativeSelect
          id="managed-list-retention"
          aria-label="Retention"
          value={retention}
          onChange={(e) => setRetention(e.target.value as ManagedMailList["retention"])}
        >
          <NativeSelectOption value="30_days">30 days</NativeSelectOption>
          <NativeSelectOption value="permanent">Permanent</NativeSelectOption>
        </NativeSelect>
      </label>
      {list && (
        <label>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />{" "}
          Enable list
        </label>
      )}
      <div className="flex gap-2">
        <Button disabled={save.isPending || !title.trim()} type="submit">
          Save list
        </Button>
        <Button disabled={save.isPending} type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AddMessageToList({ messageId }: { messageId: string }) {
  const [open, setOpen] = useState(false);
  const cache = useQueryClient();
  const state = useQuery({
    queryKey: managedMailKey,
    queryFn: api.getManagedMailState,
    enabled: open,
  });
  const add = useFeedbackMutation({
    feedback: {
      action: "add the message to the list",
      pending: "Adding message…",
      success: "Message added to list.",
    },
    mutationFn: (id: string) => api.addManagedMailListMessage(id, messageId),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: managedMailKey });
      setOpen(false);
    },
  });
  return (
    <div>
      <Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
        Add to managed list
      </Button>
      {open && (
        <div className="flex flex-wrap gap-1">
          <QueryFeedback query={state} title="Couldn’t load managed lists." />
          {state.data?.lists
            .filter((list) => list.enabled)
            .map((list) => (
              <Button
                key={list.id}
                size="sm"
                variant="outline"
                disabled={add.isPending || list.messages.some((m) => m.messageId === messageId)}
                onClick={() => add.mutate(list.id)}
              >
                {list.title}
              </Button>
            ))}
          {state.data && !state.data.lists.some((list) => list.enabled) && (
            <Link to="/mail?managed=lists">Create a list</Link>
          )}
        </div>
      )}
    </div>
  );
}
