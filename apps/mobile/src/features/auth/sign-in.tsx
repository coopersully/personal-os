import { ApiClientError } from "@personal-os/api-client";
import { emailAddressSchema } from "@personal-os/domain";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  type TextInputInstance,
  View,
} from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { Wordmark } from "../../components/wordmark";
import { radius, spacing, useTheme } from "../../theme";
import { AuthField } from "./auth-field";
import { useAuth } from "./context";

/** `top` is the room a control over the page needs, such as the way back to Welcome. */
export function SignIn({ top = 0 }: { top?: number }) {
  const theme = useTheme();
  const { session } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // Which submission was last checked; its field errors then follow every correction.
  const [checked, setChecked] = useState<"sign-in" | "recovery" | null>(null);
  const emailInput = useRef<TextInputInstance>(null);
  const passwordInput = useRef<TextInputInstance>(null);
  const missingEmail = (value: string) =>
    !value.trim()
      ? "Enter your email."
      : emailAddressSchema.safeParse(value.trim()).success
        ? undefined
        : "Enter a whole email address, like you@example.com.";
  const missingPassword = (value: string, recovery: boolean) =>
    recovery || value ? undefined : "Enter your password.";
  const emailError = checked ? missingEmail(email) : undefined;
  const passwordError = checked ? missingPassword(password, checked === "recovery") : undefined;
  const run = async (recovery: boolean) => {
    if (busy) return;
    setChecked(recovery ? "recovery" : "sign-in");
    if (missingEmail(email)) return emailInput.current?.focus();
    if (missingPassword(password, recovery)) return passwordInput.current?.focus();
    setBusy(true);
    const id = actionToast(recovery ? "Sending recovery email…" : "Signing in…").loading();
    try {
      if (recovery) {
        await session.recover(email.trim());
        actionToast("If an account exists, a recovery email is on its way.").unseen({ id });
      } else {
        await session.login({ email: email.trim(), password });
        setPassword("");
        dismissToast(id);
      }
    } catch (error) {
      const message =
        error instanceof ApiClientError && error.status === 401
          ? "Email or password is incorrect."
          : error instanceof ApiClientError && error.status === 429
            ? "Too many attempts. Wait a few minutes. If that doesn’t work, reset your password."
            : "Couldn’t sign in. Check your connection and try again.";
      actionToast(recovery ? "Couldn’t send the recovery email. Please try again." : message).error(
        {
          id,
        },
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.canvas }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <KeyboardScrollView
        automaticallyAdjustKeyboardInsets={false}
        contentContainerStyle={[styles.container, top > 0 && { paddingTop: top }]}
      >
        <View style={styles.form}>
          <Wordmark header />
          <Text style={[styles.subtitle, { color: theme.secondary }]}>Sign in to your account</Text>
          <AuthField
            ref={emailInput}
            label="Email"
            error={emailError}
            value={email}
            onChangeText={setEmail}
            editable={!busy}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="username"
            returnKeyType="next"
            onSubmitEditing={() => passwordInput.current?.focus()}
          />
          <AuthField
            ref={passwordInput}
            label="Password"
            error={passwordError}
            value={password}
            onChangeText={setPassword}
            editable={!busy}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={() => void run(false)}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void run(false)}
            style={[styles.button, { backgroundColor: theme.ink }]}
          >
            {busy ? (
              <ActivityIndicator color={theme.canvas} />
            ) : (
              <Text style={{ color: theme.canvas, fontWeight: "600", fontSize: 17 }}>Sign in</Text>
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void run(true)}
            style={styles.button}
          >
            <Text style={{ color: theme.secondary }}>Forgot password?</Text>
          </Pressable>
        </View>
      </KeyboardScrollView>
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: "center", padding: spacing.xl },
  form: { width: "100%", maxWidth: 420, alignSelf: "center", gap: spacing.md },
  subtitle: { fontSize: 18, marginBottom: spacing.xl },
  button: {
    minHeight: 50,
    // Shared buttons use pill radii (docs/design/system.md).
    borderRadius: radius.pill,
    justifyContent: "center",
    alignItems: "center",
    marginTop: spacing.sm,
  },
});
