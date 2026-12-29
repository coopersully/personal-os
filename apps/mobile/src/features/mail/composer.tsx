import type { MailDraft } from "@personal-os/domain";
import { useEffect, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { actionToast } from "../../components/action-toast";
import { EnumChoice } from "../../components/forms/enum-choice";
import {
  Action,
  Actions,
  Field,
  FormBody,
  Section,
  SectionNote,
} from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { useUnsavedWarning } from "../../components/forms/use-unsaved-warning";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { byDisplayName } from "../../lib/display-order";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { confirm } from "../tasks/ui";
import { mailAvailability, senderLabel } from "./account-identity";
import { MailAvailability } from "./availability";
import { CompactComposer } from "./composer-fields";
import { ComposerFrame } from "./composer-frame";
import type { ComposerGuard } from "./composer-guard";
import { useMail, useMailAccounts } from "./data";
import {
  type ComposeStart,
  type DraftForm,
  draftInput,
  draftStage,
  formFromDraft,
  saveProblem,
  sendProblem,
} from "./draft-logic";
import { type SendResult, sendUnconfirmed, type UnconfirmedSave, useDraftWrites } from "./drafts";
import { holdSend } from "./held-send";
import {
  type BodySelection,
  PrivateSnippets,
  unfinishedSnippet,
  useComposerSnippets,
} from "./private-snippets";

const same = (a: DraftForm, b: DraftForm) =>
  a.accountId === b.accountId &&
  a.to === b.to &&
  a.cc === b.cc &&
  a.subject === b.subject &&
  a.body === b.body;

function deliveryNotice(stage: ReturnType<typeof draftStage> | "gone", unknown: boolean) {
  if (stage === "sent") return "This message was sent.";
  if (stage === "gone")
    return "This draft is no longer available. Check Sent mail to see whether it was sent.";
  if (stage === "sending" && !unknown) return "This message is being sent.";
  return "nohmi doesn’t know whether this message was sent. Look in Sent mail in your mail app before doing anything else.";
}

/**
 * Writes, reviews and sends one message: a new message, a reply, a forward or a saved draft,
 * in a native sheet on iPhone and inline in the browser. Sending takes two deliberate steps:
 * the draft is saved, then shown back exactly as the API holds it, and only Send message on that
 * review sends it, at the revision reviewed. A newer revision saved on another device never
 * replaces what is typed here. A send the API cannot confirm locks the message until the person
 * has checked what happened; nothing is ever sent again on its own.
 */
export function MailComposer({
  start,
  close,
  onGuard,
}: {
  start: ComposeStart;
  close: () => void;
  /**
   * Receives this composer's guarded close while it is open, so whatever would remove it (another
   * conversation, an address change) asks first exactly as Close does; `null` once it is gone.
   */
  onGuard?: (guard: ComposerGuard | null) => void;
}) {
  const t = useTheme();
  const accounts = useMailAccounts().data ?? [];
  const writes = useDraftWrites();
  // The form this composer opened with; a parent re-rendering never moves the baseline.
  const [opened] = useState(start.form);
  const [form, setForm] = useState(opened);
  const [draft, setDraft] = useState<MailDraft | null>(start.draft ?? null);
  // What the API last confirmed, so Close knows whether anything typed would be lost.
  const [saved, setSaved] = useState(start.draft ? start.form : null);
  const [conflict, setConflict] = useState(false);
  const [reviewing, setReviewing] = useState(!!start.review);
  // Delivery is not known: set by an unconfirmed send, cleared only by a check or a record.
  // It starts from what this device remembers, so reopening a draft cannot skip the check.
  const { owner, epoch } = useMail();
  const { session } = useAuth();
  const [openedBy] = useState({ owner, epoch });
  const literalBody = useRef<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [selection, setSelection] = useState<BodySelection | null>(null);
  const select = (next: BodySelection) =>
    setSelection((prev) => (prev?.start === next.start && prev?.end === next.end ? prev : next));
  const [unknown, setUnknown] = useState(
    () => !!start.draft && sendUnconfirmed(owner, start.draft.id),
  );
  const unconfirmed = useRef<UnconfirmedSave | undefined>(undefined);
  // A delivery check can finish while the only copy of our edits is still in this composer.
  const [finished, setFinished] = useState<"sent" | "gone">();
  const stage = finished ?? (draft ? draftStage(draft) : "editable");
  const locked = unknown || stage !== "editable";
  const dirty = !same(form, saved ?? opened);
  useUnsavedWarning(dirty || writes.pending);
  const edit = (change: Partial<DraftForm>) => {
    if (change.body !== undefined) setSelection(null);
    setForm((current) => ({ ...current, ...change }));
  };
  const latest = useRef({ form, draft, reviewing, locked, pending: writes.pending });
  latest.current = { form, draft, reviewing, locked, pending: writes.pending };
  const insert = (body: string) => {
    const inserted = { ...form, body };
    setForm(inserted);
    setSelection(null);
    return () => {
      const state = latest.current;
      if (
        state.form !== inserted ||
        state.draft !== draft ||
        state.pending ||
        state.locked ||
        state.reviewing
      )
        return false;
      setForm(form);
      setSelection(null);
      return true;
    };
  };

  const adopt = (record: MailDraft) => {
    const next = formFromDraft(record);
    setConflict(false);
    unconfirmed.current = undefined;
    setDraft(record);
    setForm(next);
    setSelection(null);
    setSaved(next);
  };
  /**
   * The remote revision determines which actions are safe. Keep the local text independently,
   * even when the other device has already started sending its version.
   */
  const rebase = (record: MailDraft) => {
    setConflict(true);
    setDraft(record);
    setSaved(formFromDraft(record));
  };
  const save = async () => {
    const result = await writes.save(draftInput(form), draft, unconfirmed.current);
    if (!result) return null;
    unconfirmed.current = result.ok ? undefined : (result.unconfirmed ?? unconfirmed.current);
    if (!result.ok) {
      if (result.conflict) rebase(result.conflict);
      // The create settled even though the text typed since was not saved onto it: edit it now.
      else if (result.created) {
        setDraft(result.created);
        setSaved(formFromDraft(result.created));
      }
      return null;
    }
    adopt(result.draft);
    return result.draft;
  };
  const settle = (result: SendResult | undefined) => {
    if (!result) return;
    setReviewing(false);
    if (result.state === "sent" || result.state === "gone") {
      if (dirty) return setFinished(result.state);
      return close();
    }
    if (result.draft) {
      if (dirty) rebase(result.draft);
      else adopt(result.draft);
    }
    setUnknown(result.state === "unknown");
  };
  const guard: ComposerGuard = (proceed, decline) => {
    if (writes.pending) return decline?.();
    if (!dirty) return proceed();
    const ask = ["Discard changes?", "What you typed since the last save will be lost."] as const;
    if (decline) confirm(...ask, proceed, true, decline);
    else confirm(...ask, proceed, true);
  };
  const phone = Platform.OS === "ios";
  /** A save on the way out failed, so leaving again asks instead of trying forever. */
  const unsaved = useRef(false);
  /** On iPhone closing keeps what was typed as a draft; anything it cannot keep is asked about. */
  const leave = () => {
    const kept =
      phone &&
      dirty &&
      !locked &&
      !conflict &&
      !unsaved.current &&
      !writes.pending &&
      !saveProblem(form);
    if (!kept) return guard(close);
    void save().then((record) => {
      unsaved.current = !record;
      if (record && mounted.current) close();
    });
  };
  const latestGuard = useRef(guard);
  latestGuard.current = guard;
  // biome-ignore lint/correctness/useExhaustiveDependencies: registered once per composer.
  useEffect(() => {
    if (!onGuard) return;
    onGuard((proceed, decline) => latestGuard.current(proceed, decline));
    return () => onGuard(null);
  }, []);

  const discardDraft = () => {
    if (conflict) return;
    // Nothing saved yet: there is only the text here to drop.
    if (!draft) return guard(close);
    confirm(
      "Discard this draft?",
      "The draft is deleted. This can’t be undone.",
      () =>
        void writes.discard(draft, rebase).then((gone) => {
          if (gone) close();
        }),
      true,
    );
  };
  /** Sends what the person wrote: saved first, then held for ten seconds with Undo. */
  const sendWritten = (record: MailDraft) => {
    if (!mounted.current || session.epoch() !== epoch) return;
    // A send that never settled is checked before anything else can go out.
    if (sendUnconfirmed(owner, record.id)) return setUnknown(true);
    holdSend(
      record,
      () => writes.send(record),
      () => session.epoch() === epoch,
    );
    close();
  };
  const sendReviewed = () => {
    if (!owner || !draft || !canSend || session.epoch() !== epoch) return;
    if (unfinishedSnippet(draft.body) && draft.body !== literalBody.current)
      return void actionToast("Check the saved snippet fields.").error();
    if (phone) return sendWritten(draft);
    void writes.send(draft).then(settle);
  };
  const reviewDraft = () => {
    if (!owner || !canSend || session.epoch() !== epoch) return;
    const problem = sendProblem(form);
    if (problem) return void actionToast(problem).error();
    const review = () => {
      if (
        !mounted.current ||
        session.epoch() !== epoch ||
        latest.current.form !== form ||
        latest.current.draft !== draft ||
        latest.current.pending ||
        latest.current.locked ||
        latest.current.reviewing
      )
        return;
      literalBody.current = unfinishedSnippet(form.body) ? form.body : null;
      // Review shows the saved record, so what is confirmed is what is sent.
      const ready = phone ? sendWritten : () => setReviewing(true);
      if (draft && !dirty) return ready(draft);
      void save().then((record) => {
        if (record) ready(record);
      });
    };
    if (unfinishedSnippet(form.body))
      confirm(
        "Keep the double braces?",
        "Your message has unfilled fields. Continue only if you want to send those fields exactly as written.",
        review,
      );
    else review();
  };
  const saveDraft = () => {
    const problem = saveProblem(form);
    if (problem) actionToast(problem).error();
    else void save();
  };
  // A review or a locked message shows the saved record, sender included, not the form.
  const shown = draft && (reviewing || locked) ? formFromDraft(draft) : form;
  const account = accounts.find((candidate) => candidate.accountId === shown.accountId);
  const canSend = !locked && !conflict && !!account && mailAvailability(account).send;
  const from = account ? senderLabel(account) : "This account is not connected";
  const store = useComposerSnippets(owner, epoch, accounts, form.accountId);
  if (owner && (openedBy.owner !== owner || openedBy.epoch !== epoch)) return null;
  const snippets =
    store &&
    account &&
    !locked &&
    !reviewing &&
    !writes.pending &&
    start.form.threadId === opened.threadId &&
    (!start.draft || start.draft.id === draft?.id) ? (
      <PrivateSnippets
        key={JSON.stringify([
          store.generation,
          epoch,
          form.accountId,
          draft?.id,
          draft?.updatedAt,
          start.draft?.updatedAt,
          from,
        ])}
        store={store}
        from={from}
        form={form}
        selection={selection}
        insert={insert}
      />
    ) : null;
  const line = (label: string, value: string) => (
    <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: 2 }}>
      <Text style={{ color: t.secondary, fontSize: 13 }}>{label}</Text>
      <Text selectable style={{ color: t.ink, fontSize: 17, lineHeight: 23 }}>
        {value}
      </Text>
    </View>
  );
  const preview = (version: DraftForm) => {
    const sender = accounts.find((candidate) => candidate.accountId === version.accountId);
    return (
      <Section>
        {line("From", sender ? senderLabel(sender) : "This account is not connected")}
        {line("To", version.to || "No recipients")}
        {!!version.cc && line("Cc", version.cc)}
        {line("Subject", version.subject || "No subject")}
        {line("Message", version.body || "No message text")}
      </Section>
    );
  };
  return (
    <ComposerFrame
      title={reviewing ? "Review message" : start.title}
      dismissible={!dirty && !writes.pending}
      onRequestClose={leave}
    >
      <SettingsAccentProvider workspace="mail">
        <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }}>
          {phone && !reviewing && !locked && !conflict ? (
            <CompactComposer
              title={start.title}
              form={form}
              edit={edit}
              from={from}
              accounts={accounts}
              owner={owner}
              pending={writes.pending}
              close={leave}
              save={saveDraft}
              send={reviewDraft}
              discard={draft || dirty ? discardDraft : undefined}
            />
          ) : (
            <>
              <SheetHeader
                title={reviewing ? "Review message" : start.title}
                label={dirty ? "Cancel" : "Close"}
                disabled={writes.pending}
                onClose={leave}
              />
              <FormBody>
                {!locked && account && <MailAvailability accounts={accounts} sender={account} />}
                {reviewing || locked ? (
                  <>
                    {preview(shown)}
                    {locked ? (
                      <>
                        <Section>
                          <SectionNote warning>{deliveryNotice(stage, unknown)}</SectionNote>
                        </Section>
                        {dirty && (
                          <>
                            <SectionNote warning>
                              Your edits below are unsaved. Copy what you need before closing.
                            </SectionNote>
                            {preview(form)}
                          </>
                        )}
                        {stage !== "sent" && stage !== "gone" && (
                          <Actions>
                            <Action
                              label="Check again"
                              disabled={writes.pending || !draft}
                              onPress={() => draft && void writes.check(draft).then(settle)}
                            />
                            {stage === "editable" && !dirty && draft && (
                              // The record reads unsent but another send cannot be made safe. Deleting
                              // the draft sends nothing and is the one way out that never can.
                              <Action
                                label="Discard draft"
                                destructive
                                disabled={writes.pending}
                                onPress={() =>
                                  confirm(
                                    "Discard this message?",
                                    "It may already have been sent. Discarding deletes the draft from nohmi and can’t be undone. It does not unsend anything.",
                                    () =>
                                      void writes.discard(draft).then((gone) => {
                                        if (gone) close();
                                      }),
                                    true,
                                  )
                                }
                              />
                            )}
                            {stage === "review" && draft && (
                              <>
                                <Action
                                  label="It was not sent"
                                  disabled={writes.pending}
                                  onPress={() =>
                                    void writes.reconcile(draft, "not_sent").then(settle)
                                  }
                                />
                                <Action
                                  label="It was sent"
                                  disabled={writes.pending}
                                  onPress={() => void writes.reconcile(draft, "sent").then(settle)}
                                />
                              </>
                            )}
                          </Actions>
                        )}
                      </>
                    ) : (
                      <Actions>
                        <Action
                          label="Keep editing"
                          disabled={writes.pending}
                          onPress={() => setReviewing(false)}
                        />
                      </Actions>
                    )}
                  </>
                ) : (
                  <>
                    {conflict && draft && saved && (
                      <>
                        <SectionNote warning>
                          Saved on another device. Keep this version or save your edits below to
                          replace it.
                        </SectionNote>
                        {preview(saved)}
                        <Actions>
                          <Action
                            label="Use saved version"
                            disabled={writes.pending}
                            onPress={() => guard(() => adopt(draft))}
                          />
                        </Actions>
                      </>
                    )}
                    <Section>
                      {accounts.length > 1 && !form.threadId ? (
                        <EnumChoice
                          label="From"
                          icon="mail"
                          value={form.accountId}
                          options={byDisplayName(
                            accounts,
                            (account) => account.email ?? account.label,
                          ).map((candidate) => ({
                            value: candidate.accountId,
                            label: senderLabel(candidate),
                          }))}
                          disabled={writes.pending}
                          onChange={(accountId) => edit({ accountId })}
                        />
                      ) : (
                        line("From", from)
                      )}
                      <Field
                        label="To"
                        compact={false}
                        value={form.to}
                        onChangeText={(to) => edit({ to })}
                        placeholder="name@example.com"
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        editable={!writes.pending}
                      />
                      <Field
                        label="Cc"
                        compact={false}
                        value={form.cc}
                        onChangeText={(cc) => edit({ cc })}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        editable={!writes.pending}
                      />
                      <Field
                        label="Subject"
                        compact={false}
                        value={form.subject}
                        onChangeText={(subject) => edit({ subject })}
                        maxLength={998}
                        editable={!writes.pending}
                      />
                    </Section>
                    <Section>
                      <Field
                        label="Message"
                        compact={false}
                        multiline
                        scrollEnabled={false}
                        value={form.body}
                        onChangeText={(body) => edit({ body })}
                        onSelectionChange={({ nativeEvent }) => select(nativeEvent.selection)}
                        editable={!writes.pending}
                        style={{ minHeight: 200 }}
                      />
                    </Section>
                    {snippets}
                    <Actions>
                      {draft && (
                        <Action
                          label="Discard draft"
                          destructive
                          disabled={writes.pending || conflict}
                          onPress={discardDraft}
                        />
                      )}
                      <Action label="Save draft" disabled={writes.pending} onPress={saveDraft} />
                      <Action
                        label="Review and send"
                        disabled={writes.pending || !canSend}
                        onPress={reviewDraft}
                      />
                    </Actions>
                  </>
                )}
                {reviewing && !locked && <View style={{ height: 80 }} />}
              </FormBody>
              {reviewing && !locked && <FormSaveSpace />}
              {reviewing && !locked && (
                <FormSave
                  label="Send message"
                  disabled={writes.pending || !draft || !canSend}
                  onPress={sendReviewed}
                />
              )}
            </>
          )}
        </SafeAreaView>
      </SettingsAccentProvider>
    </ComposerFrame>
  );
}
