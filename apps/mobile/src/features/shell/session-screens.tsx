import { ApiClientError } from "@personal-os/api-client";
import { passwordSchema } from "@personal-os/domain";
import { router } from "expo-router";
import { type PropsWithChildren, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { toast } from "sonner-native";
import { useTheme } from "../../theme";
import { SignIn } from "../auth/sign-in";
import type { BrowserSession } from "./browser-session";
import { handOff } from "./handoff";

/** The full-screen frame of every session screen: the nohmi wordmark over one short form. */
function SessionFrame({
  title,
  description,
  children,
}: PropsWithChildren<{ title: string; description?: string }>) {
  const t = useTheme();
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ flex: 1, backgroundColor: t.canvas }}
      contentContainerStyle={styles.container}
    >
      <View style={styles.form}>
        <Text style={[styles.brand, { color: t.ink }]}>nohmi</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: t.ink }]}>
          {title}
        </Text>
        {description ? (
          <Text style={[styles.description, { color: t.secondary }]}>{description}</Text>
        ) : null}
        {children}
      </View>
    </ScrollView>
  );
}

function PrimaryButton({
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
      <Text style={[styles.brand, { color: t.ink }]}>nohmi</Text>
      <ActivityIndicator accessibilityLabel="Opening nohmi" color={t.ink} />
    </View>
  );
}

/**
 * The account-recovery surface (the web `AccountRecoveryDialog`): nohmi can't verify the account,
 * so nothing behind it is usable until a retry succeeds. Progress and failure are one Sonner toast.
 */
export function AccountRecovery({ retry }: { retry: () => Promise<void> }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    const id = toast.loading("Reconnecting to your account…");
    try {
      await retry();
      toast.dismiss(id);
    } catch {
      toast.error("Couldn’t reconnect to your account.", {
        id,
        duration: Number.POSITIVE_INFINITY,
      });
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
      </View>
    </View>
  );
}

/** The iPhone sign-in form, with the web's way to redeem an invitation. */
export function ShellSignIn() {
  const t = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      <SignIn />
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Have an invite? Create an account"
        onPress={() => handOff(`/signup${window.location.search}`, { push: true })}
        style={styles.footer}
      >
        <Text style={{ color: t.secondary }}>Have an invite? Create an account</Text>
      </Pressable>
    </View>
  );
}

const failure = (error: unknown, fallback: string) =>
  error instanceof ApiClientError && error.status === 429
    ? "Too many attempts. Please try again later."
    : error instanceof ApiClientError && (error.status === 400 || error.status === 410)
      ? "This link is invalid or has expired."
      : fallback;

/** Confirms the email of the account a verification link names, then opens Today. */
export function VerifyEmailScreen({ token, session }: { token: string; session: BrowserSession }) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    const id = toast.loading("Confirming your email…");
    try {
      await session.confirmEmail(token);
      toast.success("Email confirmed", { id });
      router.replace("/today");
    } catch (error) {
      toast.error("Couldn’t confirm your email", {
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
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy) return;
    const valid = passwordSchema.safeParse(password);
    if (!valid.success) {
      toast.error("Choose a stronger password", { description: valid.error.issues[0]?.message });
      return;
    }
    if (password !== confirmation) {
      toast.error("Passwords must match");
      return;
    }
    setBusy(true);
    const id = toast.loading("Resetting your password…");
    try {
      await session.resetPassword(token, password);
      setPassword("");
      setConfirmation("");
      toast.success("Password reset", { id, description: "Sign in with your new password." });
      router.replace("/login");
    } catch (error) {
      toast.error("Couldn’t reset your password", {
        id,
        description: failure(error, "Check your connection and try again."),
      });
    } finally {
      setBusy(false);
    }
  };
  const input = [styles.input, { color: t.ink, backgroundColor: t.surface }];
  return (
    <SessionFrame title="Choose a new password">
      <Text style={{ color: t.ink }}>New password</Text>
      <TextInput
        accessibilityLabel="New password"
        value={password}
        onChangeText={setPassword}
        editable={!busy}
        secureTextEntry
        autoComplete="new-password"
        style={input}
      />
      <Text style={{ color: t.ink }}>Confirm password</Text>
      <TextInput
        accessibilityLabel="Confirm password"
        value={confirmation}
        onChangeText={setConfirmation}
        editable={!busy}
        secureTextEntry
        autoComplete="new-password"
        onSubmitEditing={() => void submit()}
        style={input}
      />
      <PrimaryButton label="Reset password" busy={busy} onPress={() => void submit()} />
    </SessionFrame>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: "center", padding: 24 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20 },
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 100,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  form: { width: "100%", maxWidth: 420, alignSelf: "center", gap: 12 },
  recovery: { borderRadius: 24, padding: 24 },
  brand: { fontSize: 36, fontWeight: "700" },
  title: { fontSize: 22, fontWeight: "600" },
  description: { fontSize: 16, marginBottom: 12 },
  input: { height: 52, borderRadius: 14, paddingHorizontal: 16, fontSize: 17 },
  button: {
    minHeight: 50,
    borderRadius: 25,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 8,
  },
  buttonLabel: { fontWeight: "600", fontSize: 17 },
  footer: { alignItems: "center", paddingVertical: 16 },
});
