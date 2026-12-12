import { ApiClientError } from "@personal-os/api-client";
import type { MailDraft, MailRecipientInput, MailSetupAccount } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  FloatingActionButton,
  FloatingActionRegion,
  FloatingActions,
} from "@/components/floating-actions";
import { MailIcon, PlugIcon, PlusIcon } from "@/components/icons";
import {
  ResponsiveDialog,
  ResponsiveDialogActions,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hasGlass } from "@/features/desktop/glass";
import { api } from "../../api.js";
import { useConfirmAction } from "../../components/confirm-action.js";
import { FeedbackForm } from "../../components/feedback-form.js";
import { classifyMutationError, type MutationFeedbackState } from "../../lib/feedback.js";

export type ComposeIntent = {
  accountId?: string;
  body?: string;
  draft?: MailDraft;
  subject?: string;
  threadId?: string;
  to?: string;
};

export function isRetrySafeMailSendFailure(error: unknown): boolean {
  if (!(error instanceof ApiClientError)) return false;
  if (typeof error.details !== "object" || error.details === null) return false;
  return "retrySafe" in error.details && error.details.retrySafe === true;
}

function recipients(value: string): MailRecipientInput[] {
  return value
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean)
    .map((address) => ({ address, name: null }));
}

function accountInitials(account: MailSetupAccount) {
  return account.label
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function FloatingMailComposer({
  accounts,
  accountsState = "ready",
  intent,
  onIntentHandled,
  onRetryAccounts,
}: {
  accounts: MailSetupAccount[];
  accountsState?: "error" | "loading" | "ready";
  intent?: ComposeIntent | null;
  onIntentHandled?: () => void;
  onRetryAccounts?: () => void;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const available = useMemo(
    () => accounts.filter((account) => account.sendCapability === "available"),
    [accounts],
  );
  const reconnectable = useMemo(
    () => accounts.filter((account) => account.sendCapability === "reconnect"),
    [accounts],
  );
  const { confirm: confirmDiscard, confirmation: discardConfirmation } = useConfirmAction();
  const [open, setOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("compose") !== "new") return;
    setOpen(true);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("compose");
        return next;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams]);
  const [accountId, setAccountId] = useState(available[0]?.accountId ?? "");
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [threadId, setThreadId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [operationFeedback, setOperationFeedback] = useState<MutationFeedbackState | null>(null);
  const [createUncertain, setCreateUncertain] = useState(false);
  const uncertainCreateRef = useRef(false);
  const [sendUncertain, setSendUncertain] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [confirmation, setConfirmation] = useState<MailDraft | null>(null);
  const [sending, setSending] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef<MailDraft | null>(null);
  const staleDraftIdRef = useRef<string | null>(null);
  const editVersionRef = useRef(0);
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());
  const saveTimeoutRef = useRef<number | null>(null);
  const restoreFocusRef = useRef(false);

  useEffect(() => {
    setAccountId((current) =>
      accounts.some((account) => account.accountId === current)
        ? current
        : (available[0]?.accountId ?? ""),
    );
  }, [accounts, available]);

  useEffect(() => {
    if (open && accountsState === "ready" && available.length) toRef.current?.focus();
    else if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      triggerRef.current?.focus();
    }
  }, [accountsState, available.length, open]);

  const reset = useCallback(() => {
    draftRef.current = null;
    staleDraftIdRef.current = null;
    editVersionRef.current = 0;
    setTo("");
    setCc("");
    setShowCc(false);
    setSubject("");
    setBody("");
    setThreadId(null);
    setDirty(false);
    setOperationFeedback(null);
    setSendUncertain(false);
    setCreateUncertain(false);
    uncertainCreateRef.current = false;
    setSaveState("idle");
  }, []);
  const close = async (skipSave = false) => {
    if (saveTimeoutRef.current !== null) {
      window.clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    if (!skipSave && (uncertainCreateRef.current || (dirty && sendUncertain))) {
      confirmDiscard({
        title: "Close this local copy?",
        description: sendUncertain
          ? "Sending may already have succeeded. Check Sent mail and reconcile Drafts first. Closing discards the edits held only in this composer. It does not delete a saved draft or send another message."
          : "A saved draft may already exist. Check Drafts first. Closing discards the message held in this composer, including any edits made after the failed save. It does not delete a saved draft.",
        actionLabel: "Discard local copy",
        returnFocus: triggerRef.current,
        onConfirm: () => {
          void close(true);
        },
      });
      return;
    }
    if (!skipSave && dirty && accountId && !sendUncertain) {
      setSaveState("saving");
      try {
        // Edits typed while closing are saved too; if they keep coming, the composer stays.
        if (!(await saveUntilSettled())) {
          toast.error("You’re still editing the open draft, so it’s still open. Try again.");
          return;
        }
      } catch (caught) {
        setOperationFeedback(
          classifyMutationError(caught, { action: "save the draft", form: true }),
        );
        setSaveState("idle");
        return;
      }
    }
    restoreFocusRef.current = true;
    setOpen(false);
    setConfirmation(null);
  };
  const openComposer = useCallback(
    (nextIntent?: ComposeIntent | null) => {
      reset();
      setAccountId((current) =>
        available.some((account) => account.accountId === current)
          ? current
          : (available[0]?.accountId ?? ""),
      );
      if (nextIntent) {
        const existing = nextIntent.draft;
        if (existing) draftRef.current = existing;
        if (existing?.sendStatus === "reconcile") {
          setSendUncertain(true);
          setOperationFeedback({
            kind: "uncertain",
            persistent: true,
            fields: {},
            message:
              "Couldn’t confirm whether this message was sent. Check Sent mail, then open Drafts and record Mark sent or Not sent before sending again.",
          });
        }
        const preferredAccountId = existing?.accountId ?? nextIntent.accountId;
        setAccountId(
          available.some((account) => account.accountId === preferredAccountId)
            ? (preferredAccountId ?? "")
            : (available[0]?.accountId ?? ""),
        );
        setTo(existing?.to.map((recipient) => recipient.address).join(", ") ?? nextIntent.to ?? "");
        setCc(existing?.cc.map((recipient) => recipient.address).join(", ") ?? "");
        setShowCc(Boolean(existing?.cc.length));
        setSubject(existing?.subject ?? nextIntent.subject ?? "");
        setBody(existing?.body ?? nextIntent.body ?? "");
        setThreadId(existing?.threadId ?? nextIntent.threadId ?? null);
        setSaveState(existing ? "saved" : "idle");
        const hasUnsavedIntent =
          !existing && Boolean(nextIntent.to || nextIntent.subject || nextIntent.body);
        editVersionRef.current = hasUnsavedIntent ? 1 : 0;
        setDirty(hasUnsavedIntent);
      }
      setOpen(true);
    },
    [available, reset],
  );

  /**
   * Opens another message (a linked reply, Reply or Forward) in place of the open one. Edits in
   * the open composer are saved first, as Close does; if they cannot be saved, or the person keeps
   * an unconfirmed local copy, the open composer and its edits stay.
   */
  const replaceWith = async (nextIntent: ComposeIntent) => {
    if (saveTimeoutRef.current !== null) {
      window.clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    if (!open || (!dirty && !uncertainCreateRef.current)) return openComposer(nextIntent);
    if (uncertainCreateRef.current || sendUncertain || !accountId) {
      confirmDiscard({
        title: "Replace this local copy?",
        description:
          "The open message couldn’t be saved as it is. Replacing it discards the edits held only in this composer. It does not delete a saved draft or send anything.",
        actionLabel: "Discard and open",
        returnFocus: triggerRef.current,
        onConfirm: () => openComposer(nextIntent),
      });
      return;
    }
    setSaveState("saving");
    let settled: boolean;
    try {
      settled = await saveUntilSettled();
    } catch {
      setSaveState("idle");
      toast.error("Couldn’t save the open draft, so it’s still open. Save it, then try again.");
      return;
    }
    // Typing kept changing the message while it saved; it stays open rather than lose those edits.
    if (!settled) {
      toast.error("You’re still editing the open draft, so it’s still open. Try again.");
      return;
    }
    openComposer(nextIntent);
  };
  const replaceRef = useRef(replaceWith);
  replaceRef.current = replaceWith;
  useEffect(() => {
    if (!intent) return;
    void replaceRef.current(intent);
    onIntentHandled?.();
  }, [intent, onIntentHandled]);

  const snapshot = useCallback(
    () => ({
      accountId,
      body,
      cc: recipients(cc),
      subject,
      threadId,
      to: recipients(to),
    }),
    [accountId, body, cc, subject, threadId, to],
  );
  const persist = useCallback((): Promise<MailDraft> => {
    const payload = snapshot();
    const requestedVersion = editVersionRef.current;
    const run = async () => {
      if (uncertainCreateRef.current) throw new Error("Draft creation needs reconciliation.");
      if (staleDraftIdRef.current) {
        const staleDraftId = staleDraftIdRef.current;
        const refreshed = (await api.listMailDrafts()).find(
          (candidate) => candidate.id === staleDraftId,
        );
        if (!refreshed) {
          throw new Error("The latest saved draft could not be recovered. Try again.");
        }
        draftRef.current = refreshed;
        staleDraftIdRef.current = null;
      }
      const existing = draftRef.current;
      let saved: MailDraft;
      try {
        saved = existing
          ? await api.updateMailDraft(existing.id, {
              ...payload,
              expectedUpdatedAt: existing.updatedAt,
            })
          : await api.createMailDraft(payload);
      } catch (caught) {
        if (
          !existing &&
          classifyMutationError(caught, { action: "save the draft", form: true }).kind ===
            "uncertain"
        ) {
          uncertainCreateRef.current = true;
          setCreateUncertain(true);
        }
        throw caught;
      }
      draftRef.current = saved;
      if (editVersionRef.current === requestedVersion) {
        setDirty(false);
        setSaveState("saved");
        setOperationFeedback(null);
      }
      void client
        .invalidateQueries({ queryKey: ["mail-drafts"] })
        .catch(() =>
          toast.error(
            "Draft saved, but the draft list couldn’t refresh. Refresh the page to see it.",
          ),
        );
      return saved;
    };
    const operation = persistQueueRef.current.then(run, run);
    persistQueueRef.current = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }, [client, snapshot]);

  // The latest render's save, so a save started after typing sends what was typed.
  const latestPersist = useRef(persist);
  latestPersist.current = persist;
  /**
   * Saves until what is saved is what is on screen: edits typed while a save runs are saved too.
   * False when the message kept changing, so the caller keeps the composer open.
   */
  const saveUntilSettled = async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const version = editVersionRef.current;
      await latestPersist.current();
      // Let edits typed during the save render, so the next save sees them.
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      if (editVersionRef.current === version) return true;
    }
    return false;
  };

  useEffect(() => {
    if (!open || !dirty || !accountId || sendUncertain || createUncertain) return;
    setSaveState("saving");
    const timeout = window.setTimeout(() => {
      saveTimeoutRef.current = null;
      void persist().catch((caught) => {
        setOperationFeedback(
          classifyMutationError(caught, { action: "save the draft", form: true }),
        );
        setSaveState("idle");
      });
    }, 650);
    saveTimeoutRef.current = timeout;
    return () => {
      window.clearTimeout(timeout);
      if (saveTimeoutRef.current === timeout) saveTimeoutRef.current = null;
    };
  }, [accountId, dirty, open, persist, sendUncertain, createUncertain]);

  const change = (setter: (value: string) => void, value: string) => {
    setter(value);
    editVersionRef.current += 1;
    setDirty(true);
  };
  const selectedAccount = available.find((account) => account.accountId === accountId);
  const soleAccount = available.length === 1 ? available[0] : undefined;
  const openConnections = async () => {
    if (saveTimeoutRef.current !== null) {
      window.clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    try {
      if (dirty && accountId) await persist();
      else await persistQueueRef.current;
      navigate("/settings?page=connections");
    } catch (caught) {
      setOperationFeedback(classifyMutationError(caught, { action: "save the draft", form: true }));
      setSaveState("idle");
    }
  };

  return (
    <>
      <FloatingActionRegion
        align="end"
        className="mail-floating-compose"
        data-state={open ? "open" : "closed"}
      >
        {!open ? (
          <FloatingActions aria-label="Mail actions">
            <FloatingActionButton
              label="Compose a message"
              macLabel="Compose"
              onClick={() => openComposer()}
              ref={triggerRef}
            >
              <PlusIcon aria-hidden="true" />
            </FloatingActionButton>
          </FloatingActions>
        ) : null}
      </FloatingActionRegion>
      <ResponsiveDialog
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !confirmation) void close();
        }}
        open={open}
      >
        <ResponsiveDialogContent
          className="mail-compose-dialog sm:max-w-[42rem]"
          showCloseButton={!confirmation}
        >
          <ResponsiveDialogHeader className="mail-floating-compose__header">
            <ResponsiveDialogTitle>New message</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="sr-only">
              Compose and save a mail draft before sending.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody className="mail-floating-compose__fields">
            <FeedbackForm
              id="mail-compose-form"
              feedback={operationFeedback}
              fieldNames={{ body: "message" }}
              validate={() => {
                const invalid = (value: string) =>
                  recipients(value).some(
                    ({ address }) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address),
                  );
                return {
                  ...(!recipients(to).length || invalid(to)
                    ? { to: "Enter recipient email addresses, separated by commas." }
                    : {}),
                  ...(invalid(cc)
                    ? { cc: "Enter valid email addresses, separated by commas." }
                    : {}),
                };
              }}
              onSubmit={(event) => {
                event.preventDefault();
                setSaveState("saving");
                void persist()
                  .then(setConfirmation)
                  .catch((caught) => {
                    setSaveState("idle");
                    setOperationFeedback(
                      classifyMutationError(caught, { action: "save the draft", form: true }),
                    );
                  });
              }}
            >
              {accountsState === "loading" ? (
                <Alert>
                  <MailIcon aria-hidden="true" />
                  <AlertTitle>Loading mail accounts…</AlertTitle>
                  <AlertDescription>
                    Checking which connected accounts can send this message.
                  </AlertDescription>
                </Alert>
              ) : accountsState === "error" ? (
                <Alert variant="destructive">
                  <PlugIcon aria-hidden="true" />
                  <AlertTitle>Mail accounts are unavailable</AlertTitle>
                  <AlertDescription>
                    Try loading your account connections again before composing.
                  </AlertDescription>
                  {onRetryAccounts ? (
                    <AlertAction>
                      <Button type="button" onClick={onRetryAccounts} size="sm">
                        Try again
                      </Button>
                    </AlertAction>
                  ) : null}
                </Alert>
              ) : !available.length ? (
                <Alert variant="warning">
                  <PlugIcon aria-hidden="true" />
                  <AlertTitle>
                    {reconnectable.length
                      ? "Reconnect an account to compose"
                      : "No account can send mail"}
                  </AlertTitle>
                  <AlertDescription>
                    {reconnectable.length
                      ? "None of your mail accounts can send right now. Existing drafts remain saved."
                      : "Add or update a mail account in Connections before composing a message."}
                  </AlertDescription>
                  <AlertAction>
                    <Button type="button" onClick={() => void openConnections()} size="sm">
                      {reconnectable.length === 1
                        ? "Reconnect account"
                        : reconnectable.length > 1
                          ? `Reconnect ${reconnectable.length} accounts`
                          : "Manage accounts"}
                    </Button>
                  </AlertAction>
                </Alert>
              ) : (
                <FieldGroup>
                  <Field orientation="horizontal">
                    <FieldLabel>From</FieldLabel>
                    {soleAccount ? (
                      <fieldset aria-label="From" className="mail-compose-sender">
                        <Avatar size="sm">
                          <AvatarFallback>{accountInitials(soleAccount)}</AvatarFallback>
                        </Avatar>
                        <span>
                          <strong>{soleAccount.label}</strong>
                          {soleAccount.email ? <small>{soleAccount.email}</small> : null}
                        </span>
                      </fieldset>
                    ) : (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            aria-label="From"
                            className="mail-compose-sender mail-compose-sender--button"
                            variant="secondary"
                          >
                            {selectedAccount ? (
                              <>
                                <Avatar size="sm">
                                  <AvatarFallback>
                                    {accountInitials(selectedAccount)}
                                  </AvatarFallback>
                                </Avatar>
                                <span>
                                  <strong>{selectedAccount.label}</strong>
                                  {selectedAccount.email ? (
                                    <small>{selectedAccount.email}</small>
                                  ) : null}
                                </span>
                              </>
                            ) : null}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="mail-compose-sender-menu">
                          <DropdownMenuLabel>Send from</DropdownMenuLabel>
                          <DropdownMenuRadioGroup
                            onValueChange={(value) => {
                              setAccountId(value);
                              editVersionRef.current += 1;
                              setDirty(true);
                            }}
                            value={accountId}
                          >
                            {available.map((account) => (
                              <DropdownMenuRadioItem
                                key={account.accountId}
                                value={account.accountId}
                              >
                                <span>
                                  {account.label}
                                  {account.email ? ` · ${account.email}` : ""}
                                </span>
                              </DropdownMenuRadioItem>
                            ))}
                          </DropdownMenuRadioGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </Field>
                  <Field orientation="horizontal">
                    <FieldLabel htmlFor="mail-compose-to">To</FieldLabel>
                    <div className="mail-floating-compose__recipient-field">
                      <Input
                        aria-label="To"
                        autoComplete="email"
                        id="mail-compose-to"
                        multiple
                        name="to"
                        onChange={(event) => change(setTo, event.target.value)}
                        placeholder="name@example.com"
                        ref={toRef}
                        spellCheck={false}
                        type="email"
                        value={to}
                      />
                      {!showCc ? (
                        <Button
                          onClick={() => setShowCc(true)}
                          size="xs"
                          type="button"
                          variant="ghost"
                        >
                          Cc
                        </Button>
                      ) : null}
                    </div>
                  </Field>
                  {showCc ? (
                    <Field orientation="horizontal">
                      <FieldLabel htmlFor="mail-compose-cc">Cc</FieldLabel>
                      <Input
                        aria-label="Cc"
                        autoComplete="email"
                        id="mail-compose-cc"
                        multiple
                        name="cc"
                        onChange={(event) => change(setCc, event.target.value)}
                        spellCheck={false}
                        type="email"
                        value={cc}
                      />
                    </Field>
                  ) : null}
                  <Field orientation="horizontal">
                    <FieldLabel htmlFor="mail-compose-subject">Subject</FieldLabel>
                    <Input
                      aria-label="Subject"
                      id="mail-compose-subject"
                      name="subject"
                      onChange={(event) => change(setSubject, event.target.value)}
                      value={subject}
                    />
                  </Field>
                  <Field className="mail-floating-compose__message">
                    <FieldLabel className="sr-only" htmlFor="mail-compose-message">
                      Message
                    </FieldLabel>
                    <Textarea
                      aria-label="Message"
                      id="mail-compose-message"
                      name="message"
                      onChange={(event) => change(setBody, event.target.value)}
                      placeholder="Write a message…"
                      value={body}
                    />
                  </Field>
                </FieldGroup>
              )}
              {createUncertain ? (
                <div role="status">
                  <p>
                    Automatic saving is paused. Check Drafts before trying again to avoid creating a
                    duplicate. If the draft exists, continue editing it there. Your entered message
                    is still here.
                  </p>
                  <Button asChild variant="secondary">
                    <a href="/mail?view=drafts" target="_blank" rel="noopener noreferrer">
                      Check Drafts in a new tab
                    </a>
                  </Button>
                  <Button
                    type="button"
                    disabled={saveState === "saving"}
                    onClick={() => {
                      uncertainCreateRef.current = false;
                      setCreateUncertain(false);
                      setSaveState("saving");
                      void persist().catch((caught) => {
                        setSaveState("idle");
                        setOperationFeedback(
                          classifyMutationError(caught, { action: "save the draft", form: true }),
                        );
                      });
                    }}
                  >
                    Retry saving after checking
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => void close()}>
                    Close local copy
                  </Button>
                </div>
              ) : null}
            </FeedbackForm>
          </ResponsiveDialogBody>
          {!(
            hasGlass() &&
            accountsState === "ready" &&
            !available.length &&
            !dirty &&
            saveState === "idle" &&
            !sendUncertain &&
            !createUncertain
          ) && (
            <ResponsiveDialogFooter className="mail-floating-compose__footer">
              <span aria-live="polite">
                {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : ""}
              </span>
              <ResponsiveDialogActions>
                <Button
                  disabled={
                    accountsState !== "ready" ||
                    !accountId ||
                    saveState === "saving" ||
                    sendUncertain ||
                    createUncertain
                  }
                  onClick={() => {
                    setSaveState("saving");
                    void persist()
                      .then(() => toast.success("Draft saved"))
                      .catch((caught) => {
                        setSaveState("idle");
                        setOperationFeedback(
                          classifyMutationError(caught, { action: "save the draft", form: true }),
                        );
                      });
                  }}
                  variant="secondary"
                >
                  Save draft
                </Button>
                <Button
                  disabled={
                    selectedAccount?.sendCapability !== "available" ||
                    sending ||
                    sendUncertain ||
                    createUncertain
                  }
                  form="mail-compose-form"
                  type="submit"
                >
                  Review and send
                </Button>
              </ResponsiveDialogActions>
            </ResponsiveDialogFooter>
          )}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
      <ResponsiveDialog
        onOpenChange={(next) => !next && setConfirmation(null)}
        open={Boolean(confirmation)}
      >
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Send this message?</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              This sends from {selectedAccount?.email ?? selectedAccount?.label} to {to}.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <div className="mail-floating-compose__confirmation">
              <MailIcon aria-hidden="true" />
              <div>
                <strong>{subject || "(No subject)"}</strong>
                <span>{to}</span>
              </div>
            </div>
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogActions>
              <Button onClick={() => setConfirmation(null)} variant="ghost">
                Keep editing
              </Button>
              <Button
                disabled={sending}
                onClick={() => {
                  if (!confirmation) return;
                  setSending(true);
                  void api
                    .sendMailDraft({
                      confirmedUpdatedAt: confirmation.updatedAt,
                      draftId: confirmation.id,
                    })
                    .then(async () => {
                      void client
                        .invalidateQueries({ queryKey: ["mail-drafts"] })
                        .catch(() =>
                          toast.error(
                            "Message sent, but the draft list couldn’t refresh. Refresh the page to see it.",
                          ),
                        );
                      setSending(false);
                      toast.success("Message sent");
                      void close(true);
                    })
                    .catch(async (caught) => {
                      void client
                        .invalidateQueries({ queryKey: ["mail-drafts"] })
                        .catch(() => undefined);
                      if (isRetrySafeMailSendFailure(caught)) {
                        staleDraftIdRef.current = confirmation.id;
                        try {
                          const refreshed = (await api.listMailDrafts()).find(
                            (candidate) => candidate.id === confirmation.id,
                          );
                          if (refreshed) {
                            draftRef.current = refreshed;
                            staleDraftIdRef.current = null;
                          }
                        } catch {
                          // Persistence remains blocked until a later retry refreshes durable authority.
                        }
                      }
                      const safeToRetry = isRetrySafeMailSendFailure(caught);
                      setSendUncertain(!safeToRetry);
                      setOperationFeedback(
                        safeToRetry
                          ? classifyMutationError(caught, {
                              action: "send the message",
                              form: true,
                              safeToRetry: true,
                            })
                          : {
                              kind: "uncertain",
                              persistent: true,
                              fields: {},
                              message:
                                "Couldn’t confirm whether this message was sent. Check Sent mail, then open Drafts and record Mark sent or Not sent before sending again.",
                            },
                      );
                      setSending(false);
                      setConfirmation(null);
                    });
                }}
              >
                Send message
              </Button>
            </ResponsiveDialogActions>
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
      {discardConfirmation}
    </>
  );
}
