import { ApiClientError } from "@personal-os/api-client";
import { passwordSchema } from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { type PropsWithChildren, type ReactNode, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type TextInputInstance,
  View,
} from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { ToggleRow } from "../../components/forms/form-rows";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { Wordmark } from "../../components/wordmark";
import { radius, spacing, useTheme } from "../../theme";
import { AuthField } from "../auth/auth-field";
import { SignIn } from "../auth/sign-in";
import type { BrowserSession } from "./browser-session";
import { DesktopServerSettings } from "./desktop-window";
import { fillWindow } from "./fill-window";
import { shellNavigate } from "./navigate";
import { takePendingConnect } from "./pending-connect";
import { PolicyLinks } from "./policy-links";

/** The full-screen frame of every session screen: the nohmi wordmark over one short form. */
export function SessionFrame({
  title,
  description,
  footer,
  children,
}: PropsWithChildren<{ title: string; description?: string; footer?: ReactNode }>) {
  const t = useTheme();
  return (
    <KeyboardScrollView
      style={{ flex: 1, backgroundColor: t.canvas }}
      contentContainerStyle={styles.container}
    >
      <View style={styles.form}>
        <Wordmark />
        <Text accessibilityRole="header" style={[styles.title, { color: t.ink }]}>
          {title}
        </Text>
        {description ? (
          <Text style={[styles.description, { color: t.secondary }]}>{description}</Text>
        ) : null}
        {children}
      </View>
      {footer}
      <PolicyLinks />
    </KeyboardScrollView>
  );
}

export function PrimaryButton({
  label,
  busy,
  onPress,
}: {
  label: string;
  busy: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={[styles.button, { backgroundColor: t.ink, opacity: busy ? 0.6 : 1 }]}
    >
      {busy ? (
        <ActivityIndicator color={t.canvas} />
      ) : (
        <Text style={[styles.buttonLabel, { color: t.canvas }]}>{label}</Text>
      )}
    </Pressable>
  );
}

/** The session check before the account is known. */
export function SessionChecking() {
  const t = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: t.canvas }]}>
      <Wordmark />
      <ActivityIndicator accessibilityLabel="Opening nohmi" color={t.ink} />
    </View>
  );
}

/** Every reconnect attempt updates this one notice, so a later success clears an earlier failure. */
const reconnectNotice = "account-reconnect";

/**
 * The account-recovery surface (the web `AccountRecoveryDialog`): nohmi can't verify the account,
 * so nothing behind it is usable until a retry succeeds. Progress and failure are one Sonner toast.
 */
export function AccountRecovery({ retry }: { retry: () => Promise<void> }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  // Leaving without an attempt under way means the account settled another way, such as a sign-out
  // or a server change. An attempt can replace this screen while it runs, and settles its own notice.
  useEffect(
    () => () => {
      if (!running.current) dismissToast(reconnectNotice);
    },
    [],
  );
  const run = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    actionToast("Reconnecting to your account…").loading({ id: reconnectNotice });
    try {
      await retry();
      dismissToast(reconnectNotice);
    } catch {
      actionToast("Couldn’t reconnect to your account.").error({ id: reconnectNotice });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return (
    <View
      accessibilityRole="alert"
      accessibilityLabel="Reconnect to your account"
      style={[styles.overlay, { backgroundColor: t.canvas }]}
    >
      <View style={[styles.form, styles.recovery, { backgroundColor: t.surface }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: t.ink }]}>
          Reconnect to your account
        </Text>
        <Text style={[styles.description, { color: t.secondary }]}>
          nohmi can’t verify your account right now. Reconnect before continuing; your saved work
          stays in place.
        </Text>
        <PrimaryButton label="Try again" busy={busy} onPress={() => void run()} />
        <DesktopServerSettings />
      </View>
    </View>
  );
}

/**
 * A link between the signed-out screens. It adds a history entry, as the web's mode switch does,
 * so Back returns to the screen it left, and it keeps the query (the return target) on the way.
 */
export function SessionSwitch({ label, path }: { label: string; path: string }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => shellNavigate(`${path}${window.location.search}`)}
      style={styles.footer}
    >
      <Text style={{ color: t.secondary }}>{label}</Text>
    </Pressable>
  );
}

/** The iPhone sign-in form, with the web's way to redeem an invitation and its policy links. */
export function ShellSignIn() {
  const t = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      <SignIn />
      <SessionSwitch label="Have an invite? Create an account" path="/signup" />
      <DesktopServerSettings />
      <PolicyLinks />
    </View>
  );
}

const failure = (error: unknown, fallback: string) =>
  error instanceof ApiClientError && error.status === 429
    ? "Too many attempts. Please try again later."
    : error instanceof ApiClientError && (error.status === 400 || error.status === 410)
      ? "This link is invalid or has expired."
      : fallback;

/** Confirms the email a verification link names, then opens Today or the app connection it held up. */
export function VerifyEmailScreen({ token, session }: { token: string; session: BrowserSession }) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    const id = actionToast("Confirming your email…").loading();
    try {
      await session.confirmEmail(token);
      actionToast("Email confirmed").unseen({ id });
      router.replace((takePendingConnect() ?? "/today") as Href);
    } catch (error) {
      actionToast("Couldn’t confirm your email").error({
        id,
        description: failure(error, "Check your connection and try again."),
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <SessionFrame
      title="Confirm your email"
      description="Confirm the email address for this nohmi account."
    >
      <PrimaryButton label="Confirm email" busy={busy} onPress={() => void confirm()} />
    </SessionFrame>
  );
}

/** Sets a new password from a reset link; every session ends, so sign-in follows. */
export function ResetPasswordScreen({
  token,
  session,
}: {
  token: string;
  session: BrowserSession;
}) {
  const t = useTheme();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [disconnectAgents, setDisconnectAgents] = useState(false);
  const [busy, setBusy] = useState(false);
  // Once a submission is checked, both field errors follow every correction until they clear.
  const [checked, setChecked] = useState(false);
  const passwordInput = useRef<TextInputInstance>(null);
  const confirmationInput = useRef<TextInputInstance>(null);
  const weakness = (value: string) => {
    const valid = passwordSchema.safeParse(value);
    return valid.success
      ? undefined
      : (valid.error.issues[0]?.message ?? "Choose a stronger password.");
  };
  const mismatch = (value: string, repeated: string) =>
    value === repeated ? undefined : "Passwords must match.";
  const passwordError = checked ? weakness(password) : undefined;
  const confirmationError = checked ? mismatch(password, confirmation) : undefined;
  const submit = async () => {
    if (busy) return;
    setChecked(true);
    if (weakness(password)) return passwordInput.current?.focus();
    if (mismatch(password, confirmation)) return confirmationInput.current?.focus();
    setBusy(true);
    const id = actionToast("Resetting your password…").loading();
    try {
      await session.resetPassword(token, password, disconnectAgents);
      setPassword("");
      setConfirmation("");
      actionToast("Password reset").unseen({ id, description: "Sign in with your new password." });
      router.replace("/login");
    } catch (error) {
      actionToast("Couldn’t reset your password").error({
        id,
        description: failure(error, "Check your connection and try again."),
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <SessionFrame title="Choose a new password">
      <AuthField
        ref={passwordInput}
        label="New password"
        error={passwordError}
        value={password}
        onChangeText={setPassword}
        editable={!busy}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="next"
        onSubmitEditing={() => confirmationInput.current?.focus()}
      />
      <AuthField
        ref={confirmationInput}
        label="Confirm password"
        error={confirmationError}
        value={confirmation}
        onChangeText={setConfirmation}
        editable={!busy}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <View style={{ borderRadius: radius.menu, backgroundColor: t.surface }}>
        <ToggleRow
          label="Disconnect my agents"
          detail="Turn on if someone else got into your account. Agents and automations stop until you connect them again."
          value={disconnectAgents}
          onChange={setDisconnectAgents}
          disabled={busy}
        />
      </View>
      <PrimaryButton label="Reset password" busy={busy} onPress={() => void submit()} />
    </SessionFrame>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: "center", padding: spacing.xl },
  center: { ...fillWindow, alignItems: "center", justifyContent: "center", gap: spacing.page },
  overlay: {
    ...fillWindow,
    zIndex: 100,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  form: { width: "100%", maxWidth: 420, alignSelf: "center", gap: spacing.md },
  recovery: { borderRadius: radius.panel, padding: spacing.xl },
  title: { fontSize: 22, fontWeight: "600" },
  description: { fontSize: 16, marginBottom: spacing.md },
  button: {
    minHeight: 50,
    // Shared buttons use pill radii (docs/design/system.md).
    borderRadius: radius.pill,
    justifyContent: "center",
    alignItems: "center",
    marginTop: spacing.sm,
  },
  buttonLabel: { fontWeight: "600", fontSize: 17 },
  footer: { alignItems: "center", paddingVertical: spacing.lg },
});
