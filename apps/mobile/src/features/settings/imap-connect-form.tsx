import {
  type ConnectImapInput,
  connectImapInputSchema,
  MAIL_SERVER_PRESETS,
  type MailServerPresetId,
  mailServerPreset,
} from "@personal-os/domain";
import { useState } from "react";
import { Linking } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SectionFootnote } from "../../components/forms/section-content";
import { showInvalid } from "../../components/forms/show-invalid";
import { Modal } from "../../components/modal";
import { SheetHeader } from "../../components/sheet-header";
import { useTheme } from "../../theme";
import { SearchableChoice } from "../tasks/searchable-choice";
import { Action, confirm, Field, FormBody, Section } from "../tasks/ui";
import { useSettingsAction } from "./data";
import { SettingsActionRow } from "./settings-row";

type Endpoint = ConnectImapInput["imap"];

const presetOptions = [
  ...MAIL_SERVER_PRESETS.map((preset) => ({ label: preset.label, value: preset.id })),
  { label: "Other IMAP server", value: "custom" },
] as const;

const securityOptions = [
  { label: "TLS", value: "tls" },
  { label: "STARTTLS", value: "starttls" },
] as const;

function EndpointFields({
  disabled,
  endpoint,
  onChange,
  title,
}: {
  disabled: boolean;
  endpoint: Endpoint;
  onChange: (endpoint: Endpoint) => void;
  title: string;
}) {
  return (
    <Section title={title}>
      <Field
        label="Server"
        placeholder="mail.example.com"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        value={endpoint.host}
        onChangeText={(host) => onChange({ ...endpoint, host: host.trim().toLowerCase() })}
        editable={!disabled}
      />
      <Field
        label="Port"
        keyboardType="number-pad"
        value={String(endpoint.port || "")}
        onChangeText={(port) => onChange({ ...endpoint, port: Number(port) || 0 })}
        editable={!disabled}
      />
      <SearchableChoice
        label="Security"
        value={endpoint.security}
        options={securityOptions}
        onChange={(security) =>
          onChange({ ...endpoint, security: security as Endpoint["security"] })
        }
        disabled={disabled}
      />
    </Section>
  );
}

/**
 * Connects Fastmail, Yahoo or any IMAP/SMTP mailbox with an app password. Test and connect
 * outcomes are Sonner toasts; the sheet holds only the fields.
 */
export function ImapConnectForm({
  initialEmail = "",
  onClose,
  onConnected,
}: {
  initialEmail?: string;
  onClose: () => void;
  onConnected: () => void;
}) {
  const t = useTheme();
  const action = useSettingsAction();
  const [presetId, setPresetId] = useState<MailServerPresetId>("fastmail");
  const [email, setEmail] = useState(initialEmail);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [custom, setCustom] = useState<{ imap: Endpoint; smtp: Endpoint }>({
    imap: { host: "", port: 993, security: "tls" },
    smtp: { host: "", port: 465, security: "tls" },
  });
  const preset = mailServerPreset(presetId);
  const servers = preset ?? custom;

  const parse = () => {
    const parsed = connectImapInputSchema.safeParse({
      appPassword: password,
      email: email.trim(),
      imap: servers.imap,
      preset: presetId,
      smtp: servers.smtp,
      ...(username.trim() ? { username: username.trim() } : {}),
    });
    if (!parsed.success) {
      showInvalid(
        parsed.error,
        { email: "Email", username: "Username", appPassword: "App password" },
        "Check the mailbox settings.",
      );
      return null;
    }
    return parsed.data;
  };
  const close = () => {
    if (action.pending) return;
    if (password || (email && email !== initialEmail))
      confirm("Discard mailbox setup?", "Your unsaved credentials will be cleared.", () => {
        setPassword("");
        onClose();
      });
    else onClose();
  };
  const ready = !!email && !!password && !action.pending;

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal={false}
      onRequestClose={close}
    >
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader
          title="Add a mailbox"
          label={email || password ? "Cancel" : "Close"}
          onClose={close}
        />
        <FormBody>
          <Section>
            <SearchableChoice
              label="Provider"
              icon="mail"
              value={presetId}
              options={presetOptions}
              onChange={(value) => setPresetId(value as MailServerPresetId)}
              disabled={action.pending}
            />
            <Field
              icon="mail"
              label="Email"
              placeholder="alex@fastmail.com"
              keyboardType="email-address"
              autoCapitalize="none"
              value={email}
              onChangeText={setEmail}
              editable={!action.pending}
            />
            <Field
              label="Username"
              placeholder="Same as email"
              autoCapitalize="none"
              autoCorrect={false}
              value={username}
              onChangeText={setUsername}
              editable={!action.pending}
            />
            <Field
              label="App password"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              value={password}
              onChangeText={setPassword}
              editable={!action.pending}
            />
            {preset && (
              <SettingsActionRow
                label={`Create a ${preset.label} app password`}
                onPress={() => void Linking.openURL(preset.appPasswordHelpUrl)}
              />
            )}
          </Section>
          {!preset && (
            <>
              <EndpointFields
                title="Incoming mail (IMAP)"
                endpoint={custom.imap}
                onChange={(imap) => setCustom((current) => ({ ...current, imap }))}
                disabled={action.pending}
              />
              <EndpointFields
                title="Outgoing mail (SMTP)"
                endpoint={custom.smtp}
                onChange={(smtp) => setCustom((current) => ({ ...current, smtp }))}
                disabled={action.pending}
              />
            </>
          )}
          <Section>
            <Action
              label="Test connection"
              disabled={!ready}
              onPress={() => {
                const input = parse();
                if (!input) return;
                void action.run(
                  (api) => api.testImapConnection(input),
                  "Signed in to IMAP and SMTP",
                  "Testing mail server…",
                );
              }}
            />
            <Action
              label="Connect mailbox"
              disabled={!ready}
              onPress={() => {
                const input = parse();
                if (!input) return;
                void action
                  .run((api) => api.connectImap(input), "Mailbox connected", "Connecting mailbox…")
                  .then((result) => {
                    if (result.ok) {
                      setPassword("");
                      onConnected();
                    }
                  });
              }}
            />
          </Section>
          <SectionFootnote>
            nohmi signs in to your mail server before saving. Use an app password from your
            provider, not your account password. Mail only; calendars are not connected.
          </SectionFootnote>
        </FormBody>
      </SafeAreaView>
    </Modal>
  );
}
