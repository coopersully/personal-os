import { MAIL_MESSAGE_RESOURCE, scopedQueryKey } from "@personal-os/client-features/query";
import type { MailSetupAccount } from "@personal-os/domain";
import { skipToken, useQueries, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { actionToast } from "../../components/action-toast";
import { Action, Actions, Field, Section, SectionNote } from "../../components/forms/form-rows";
import { useAuth } from "../auth/context";
import { bindQueryClientSession } from "../auth/query-session";
import { messageMeta } from "./data";
import { type DraftForm, MAIL_BODY_LIMIT, parseRecipients } from "./draft-logic";

const snippetLimit = 24;
const templateLimit = 4000;
const previewLimit = 8000;
type Snippet = { name: string; text: string };
export type BodySelection = { start: number; end: number };
type Props = {
  store: NonNullable<ReturnType<typeof useComposerSnippets>>;
  from: string;
  form: DraftForm;
  selection: BodySelection | null;
  insert: (body: string) => () => boolean;
};

export function unfinishedSnippet(text: string) {
  return /\{\{\s*[\p{L}\p{N}_][\p{L}\p{N}\p{M}_. -]*\s*\}\}/u.test(text);
}

// Reject unfinished delimiters inside a snippet. Ordinary messages can quote
// code, so review asks only about paired, named fields there.
const incompletePreview = (text: string) => text.includes("{{") || text.includes("}}");

function resolveFields(text: string, form: DraftForm) {
  const { recipients, invalid } = parseRecipients(form.to);
  const to = recipients.length === 1 && !invalid.length ? recipients[0] : undefined;
  let result = "";
  let offset = 0;
  for (const match of text.matchAll(/\{\{\s*(name|email|subject)\s*\}\}/giu)) {
    const field = match[1]?.toLowerCase();
    const value =
      (field === "subject" ? form.subject.trim() : field === "name" ? to?.name : to?.address) ||
      match[0];
    if (result.length + match.index - offset + value.length > previewLimit) return null;
    result += text.slice(offset, match.index) + value;
    offset = match.index + match[0].length;
  }
  return result.length + text.length - offset > previewLimit ? null : result + text.slice(offset);
}

type Preview = Pick<Props, "selection" | "form" | "from"> & { source: Snippet; text: string };

/** Keep each connected sender's templates observed while the composer is open.
 * Zero GC applies as soon as the last composer leaves. Session revocation removes
 * the whole scope, including observed entries, even if the picker is still open. */
export function useComposerSnippets(
  owner: string | undefined,
  epoch: number,
  accounts: MailSetupAccount[],
  senderId: string,
) {
  const { session } = useAuth();
  const client = useQueryClient();
  const controller = bindQueryClientSession(client);
  const state = useSyncExternalStore(controller.subscribe, controller.state, controller.state);
  const scope = state.status === "active" && state.scope.accountId === owner ? state.scope : null;
  const keys = scope
    ? accounts.map(({ accountId }) =>
        scopedQueryKey("mail", "private-snippets", scope, epoch, accountId),
      )
    : [];
  useQueries({
    queries: keys.map(
      (queryKey) =>
        ({
          queryKey,
          queryFn: skipToken,
          enabled: false,
          meta: messageMeta,
          gcTime: MAIL_MESSAGE_RESOURCE.freshness.gcTimeMs,
          staleTime: MAIL_MESSAGE_RESOURCE.freshness.staleTimeMs,
        }) as const,
    ),
  });
  const queryKey = keys[accounts.findIndex((a) => a.accountId === senderId)];
  if (!queryKey || !scope) return null;
  const current = () => session.epoch() === epoch && controller.state() === state;
  const available = () =>
    current() &&
    client.getQueryCache().find({ queryKey })?.getObserversCount() &&
    client
      .getQueryData<MailSetupAccount[]>(["mail", owner, "accounts"])
      ?.some((a) => a.accountId === senderId);
  const read = () => client.getQueryData<Snippet[]>(queryKey) ?? [];
  const write = (entries: Snippet[]) =>
    available() ? client.setQueryData<Snippet[]>(queryKey, entries) : undefined;
  return { generation: state.generation, current, available, read, write };
}

export function PrivateSnippets({ store, form, from, selection, insert }: Props) {
  const { read, write } = store;
  const entries = read();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const live = useRef(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const current = () => live.current && store.available();
  const choose = (source: Snippet) => {
    if (!current() || !read().includes(source)) return;
    const rendered = resolveFields(source.text, form);
    if (rendered === null) return void actionToast("The preview is too long.").error();
    setCreating(false);
    setPreview({ form, from, selection, source, text: rendered });
  };
  const close = () => {
    setOpen(false);
    setCreating(false);
    setPreview(null);
    setName("");
    setText("");
  };
  const save = () => {
    if (!current()) return;
    const previous = read();
    const label = name.trim();
    if (!label || !text.trim() || text.length > templateLimit || previous.length >= snippetLimit)
      return;
    if (resolveFields(text, form) === null)
      return void actionToast("The preview is too long.").error();
    if (previous.some((entry) => entry.name.toLowerCase() === label.toLowerCase()))
      return void actionToast("Choose a different snippet name.").field("Snippet name");
    const saved = write([...previous, { name: label, text }])?.at(-1);
    if (!saved) return;
    setName("");
    setText("");
    choose(saved);
    let undone = false;
    actionToast("Snippet saved").undoable("Available while this composer is open.", () => {
      if (undone || !store.current()) return;
      undone = true;
      const entries = read();
      if (!entries.includes(saved) || !write(entries.filter((item) => item !== saved)))
        return void actionToast("The snippet is no longer available.").error();
      if (live.current) setPreview((active) => (active?.source === saved ? null : active));
      actionToast("Snippet removed").success();
    });
  };
  const latest = useRef({ form, selection, preview });
  latest.current = { form, selection, preview };
  if (!open)
    return (
      <Actions>
        <Action label="Snippets" onPress={() => setOpen(true)} />
      </Actions>
    );
  const active =
    preview &&
    preview.form === form &&
    preview.from === from &&
    preview.selection === selection &&
    entries.includes(preview.source)
      ? preview
      : null;
  const { start, end } = selection ?? { start: form.body.length, end: form.body.length };
  const apply = () => {
    if (
      !active ||
      !current() ||
      !read().includes(active.source) ||
      latest.current.preview !== active ||
      latest.current.selection !== selection ||
      latest.current.form !== form
    )
      return;
    if (!active.text.trim() || active.text.length > previewLimit || incompletePreview(active.text))
      return void actionToast("Fill in the snippet fields.").error();
    if (start < 0 || end < start || end > form.body.length) return;
    const body = form.body.slice(0, start) + active.text + form.body.slice(end);
    if (body.length > MAIL_BODY_LIMIT)
      return void actionToast("The message would be too long.").error();
    const undo = insert(body);
    close();
    let undone = false;
    actionToast("Snippet inserted").undoable("Review your message before sending.", () => {
      if (undone || !store.current()) return;
      undone = true;
      if (current() && undo()) actionToast("Insertion undone").success();
      else actionToast("The draft has changed.").error();
    });
  };
  return (
    <>
      <Section title="Private snippets">
        <SectionNote>From {from}</SectionNote>
        {creating ? (
          <>
            <Field
              compact={false}
              label="Snippet name"
              value={name}
              maxLength={60}
              onChangeText={setName}
            />
            <Field
              compact={false}
              multiline
              scrollEnabled={false}
              label="Snippet text"
              value={text}
              maxLength={templateLimit}
              onChangeText={setText}
            />
            <SectionNote>
              {
                "Use {{name}} or {{email}} for one recipient and {{subject}} for the subject. Add your own fields in double braces."
              }
            </SectionNote>
          </>
        ) : active ? (
          <>
            <Field
              compact={false}
              label="Snippet preview"
              maxLength={previewLimit}
              multiline
              scrollEnabled={false}
              value={active.text}
              onChangeText={(value) => setPreview({ ...active, text: value })}
            />
            <SectionNote>
              {"Edit the preview and replace any {{fields}} before inserting."}
            </SectionNote>
          </>
        ) : (
          <>
            <SectionNote>
              Keep up to 24 snippets for this account while composing. They clear when you close the
              last composer, reload or sign out.
            </SectionNote>
            {entries.map((entry) => (
              <Action
                key={entry.name}
                label={entry.name}
                accessibilityLabel={`Preview ${entry.name}`}
                onPress={() => choose(entry)}
              />
            ))}
          </>
        )}
      </Section>
      <Actions>
        <Action label="Close snippets" onPress={close} />
        {creating ? (
          <Action label="Save snippet" disabled={!name.trim() || !text.trim()} onPress={save} />
        ) : active ? (
          <Action
            label={start === end ? "Insert snippet" : "Replace selection"}
            disabled={!active.text.trim() || incompletePreview(active.text)}
            onPress={apply}
          />
        ) : (
          <Action
            label="New snippet"
            disabled={entries.length >= snippetLimit}
            onPress={() => setCreating(true)}
          />
        )}
      </Actions>
    </>
  );
}
