import { ApiClientError } from "@personal-os/api-client";
import {
  type ConnectImapInput,
  MAIL_SERVER_PRESETS,
  type MailServerPresetId,
  mailServerPreset,
} from "@personal-os/domain";
import { useState } from "react";
import { toast } from "sonner";
import { FeedbackForm } from "@/components/feedback-form";
import { ExternalLinkIcon } from "@/components/icons";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/settings-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { api } from "../../api.js";

const IMAP_TOAST = "imap-connection";

/** The server's own explanation (bad login, unreachable host) is more useful than a generic retry. */
function ownsServerError(error: unknown): boolean {
  return error instanceof ApiClientError && (error.status === 422 || error.status === 503);
}

function showServerError(error: unknown) {
  if (ownsServerError(error))
    toast.error((error as ApiClientError).message, {
      duration: Number.POSITIVE_INFINITY,
      id: IMAP_TOAST,
    });
}

function readInput(form: HTMLFormElement): ConnectImapInput {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? "").trim();
  const endpoint = (prefix: "imap" | "smtp") => ({
    host: text(`${prefix}Host`).toLowerCase(),
    port: Number(text(`${prefix}Port`)),
    security: text(`${prefix}Security`) === "starttls" ? ("starttls" as const) : ("tls" as const),
  });
  const username = text("username");
  return {
    appPassword: String(data.get("appPassword") ?? ""),
    email: text("email"),
    imap: endpoint("imap"),
    preset: text("preset") as MailServerPresetId,
    smtp: endpoint("smtp"),
    ...(username ? { username } : {}),
  };
}

function ServerFields({
  defaults,
  prefix,
  title,
}: {
  defaults: { host: string; port: number; security: "starttls" | "tls" };
  prefix: "imap" | "smtp";
  title: string;
}) {
  const ports = prefix === "imap" ? { starttls: 143, tls: 993 } : { starttls: 587, tls: 465 };
  return (
    <FieldSet>
      <FieldLegend variant="label">{title}</FieldLegend>
      <FieldGroup className="grid gap-3 sm:grid-cols-[1fr_6rem_9rem]">
        <Field>
          <FieldLabel htmlFor={`${prefix}-host`}>Server</FieldLabel>
          <Input
            autoCapitalize="none"
            defaultValue={defaults.host}
            id={`${prefix}-host`}
            name={`${prefix}Host`}
            placeholder={`${prefix}.example.com`}
            required
            spellCheck={false}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-port`}>Port</FieldLabel>
          <NativeSelect
            defaultValue={String(defaults.port)}
            id={`${prefix}-port`}
            name={`${prefix}Port`}
          >
            <NativeSelectOption value={String(ports.tls)}>{ports.tls}</NativeSelectOption>
            <NativeSelectOption value={String(ports.starttls)}>{ports.starttls}</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-security`}>Security</FieldLabel>
          <NativeSelect
            defaultValue={defaults.security}
            id={`${prefix}-security`}
            name={`${prefix}Security`}
          >
            <NativeSelectOption value="tls">TLS</NativeSelectOption>
            <NativeSelectOption value="starttls">STARTTLS</NativeSelectOption>
          </NativeSelect>
        </Field>
      </FieldGroup>
    </FieldSet>
  );
}

/**
 * Connects Fastmail, Yahoo or any IMAP/SMTP mailbox with an app password. The test and connect
 * results are Sonner toasts; the dialog shows only fields and their corrections.
 */
export function ImapConnectDialog({
  onConnected,
  onOpenChange,
  open,
}: {
  onConnected: () => Promise<unknown> | undefined;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [presetId, setPresetId] = useState<MailServerPresetId>("fastmail");
  const preset = mailServerPreset(presetId);
  const test = useFeedbackMutation({
    feedback: {
      action: "test this mail server",
      ownsError: ownsServerError,
      pending: "Signing in to the mail server",
      safeToRetry: true,
      success: "Signed in to IMAP and SMTP",
      successDescription: "Nothing was saved. Connect the account to start syncing.",
    },
    mutationFn: (input: ConnectImapInput) => api.testImapConnection(input),
    onError: showServerError,
    onMutate: () => {
      toast.dismiss(IMAP_TOAST);
    },
  });
  const connect = useFeedbackMutation({
    feedback: {
      action: "connect this mailbox",
      form: true,
      ownsError: ownsServerError,
      pending: "Connecting mailbox",
      safeToRetry: true,
      success: "Mailbox connected",
      successDescription: "Mail will appear after the first sync.",
    },
    mutationFn: (input: ConnectImapInput) => api.connectImap(input),
    onError: showServerError,
    onMutate: () => {
      toast.dismiss(IMAP_TOAST);
    },
    onSuccess: async () => {
      onOpenChange(false);
      await onConnected();
    },
  });
  const busy = test.isPending || connect.isPending;
  const defaults = preset ?? {
    imap: { host: "", port: 993, security: "tls" as const },
    smtp: { host: "", port: 465, security: "tls" as const },
  };
  return (
    <ResponsiveDialog
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      open={open}
    >
      <ResponsiveDialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Add a mailbox</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Connect Fastmail, Yahoo or any IMAP mailbox with an app password. Mail only.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <FeedbackForm
          className="flex flex-col gap-4"
          feedback={connect.feedback}
          fieldNames={{ imap: "imapHost", smtp: "smtpHost" }}
          onSubmit={(event) => {
            event.preventDefault();
            const submitter = (event.nativeEvent as SubmitEvent).submitter;
            const input = readInput(event.currentTarget);
            if (submitter?.getAttribute("value") === "test") test.mutate(input);
            else connect.mutate(input);
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="imap-preset">Provider</FieldLabel>
              <NativeSelect
                id="imap-preset"
                name="preset"
                onChange={(event) => setPresetId(event.target.value as MailServerPresetId)}
                value={presetId}
              >
                {MAIL_SERVER_PRESETS.map((option) => (
                  <NativeSelectOption key={option.id} value={option.id}>
                    {option.label}
                  </NativeSelectOption>
                ))}
                <NativeSelectOption value="custom">Other IMAP server</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="imap-email">Email address</FieldLabel>
              <Input autoComplete="email" id="imap-email" name="email" required type="email" />
            </Field>
            <Field>
              <FieldLabel htmlFor="imap-username">Username</FieldLabel>
              <Input
                autoCapitalize="none"
                autoComplete="username"
                id="imap-username"
                name="username"
                placeholder="Same as email address"
                spellCheck={false}
              />
              <FieldDescription>
                Only if your provider signs in with a different name.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="imap-app-password">App password</FieldLabel>
              <Input
                autoComplete="off"
                id="imap-app-password"
                name="appPassword"
                required
                type="password"
              />
              <FieldDescription>
                {preset ? (
                  <a href={preset.appPasswordHelpUrl} rel="noreferrer" target="_blank">
                    Create a {preset.label} app password{" "}
                    <ExternalLinkIcon aria-hidden="true" className="inline size-[13px]" />
                  </a>
                ) : (
                  "Use an app password from your provider, not your account password."
                )}
              </FieldDescription>
            </Field>
          </FieldGroup>
          {/* Keyed by preset so switching providers resets the server defaults. */}
          <div className="flex flex-col gap-4" hidden={presetId !== "custom"} key={presetId}>
            <ServerFields defaults={defaults.imap} prefix="imap" title="Incoming mail (IMAP)" />
            <ServerFields defaults={defaults.smtp} prefix="smtp" title="Outgoing mail (SMTP)" />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              disabled={busy}
              onClick={() => onOpenChange(false)}
              type="button"
              variant="ghost"
            >
              Cancel
            </Button>
            <Button disabled={busy} name="intent" type="submit" value="test" variant="secondary">
              Test connection
            </Button>
            <Button disabled={busy} name="intent" type="submit" value="connect">
              Connect mailbox
            </Button>
          </div>
        </FeedbackForm>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
