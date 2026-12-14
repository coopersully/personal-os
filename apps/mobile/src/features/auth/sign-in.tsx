import { ApiClientError } from "@personal-os/api-client";
import { invitationCodeSchema, registerInputSchema } from "@personal-os/domain";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { GlassButton } from "../../components/glass-button";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";
import { useAuth } from "./context";
import { InvitationCode, PasswordStrength, Requirement } from "./registration-feedback";
import { WelcomeReveal } from "./welcome-reveal";

export function SignIn() {
  const theme = useTheme();
  const { session } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<"login" | "invite" | "details">("login");
  const registering = step === "details";
  const [visible, setVisible] = useState(false);
  const attempt = useRef(0);
  const [planningTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [name, setName] = useState("");
  const [invite, setInvite] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  function changeStep(next: typeof step) {
    attempt.current++;
    setBusy(false);
    setVisible(false);
    setPassword("");
    setConfirmation("");
    Keyboard.dismiss();
    setStep(next);
  }
  async function verifyInvite() {
    const code = invitationCodeSchema.safeParse(invite);
    const notice = actionToast("Check invitation");
    if (!code.success) {
      notice.error("Enter the eight characters from your invitation.");
      return;
    }
    if (busy) return;
    const generation = ++attempt.current;
    setBusy(true);
    const id = notice.loading("Checking your invitation…");
    try {
      const valid = await session.validateInvitation(code.data);
      if (generation !== attempt.current) {
        dismissToast(id);
        return;
      }
      if (!valid) {
        notice.error("This invitation is invalid or expired.", { id });
        return;
      }
      notice.success("Your invitation is valid.", { id });
      changeStep("details");
    } catch {
      if (generation === attempt.current)
        notice.error("Couldn’t check this invitation. Try again.", { id });
      else dismissToast(id);
    } finally {
      if (generation === attempt.current) setBusy(false);
    }
  }
  const registration = registering
    ? registerInputSchema.safeParse({
        displayName: name,
        email: email.trim(),
        password,
        inviteCode: invite.trim() || undefined,
        planningTimezone,
      })
    : undefined;
  const submitDisabled =
    busy || (registering && (!registration?.success || password !== confirmation));
  const run = async (recovery: boolean) => {
    if (busy) return;
    const label = recovery ? "Recover account" : registering ? "Create account" : "Sign in";
    const notice = actionToast(label);
    if (registration && !registration.success) {
      const issue = registration.error.issues[0];
      const field = issue?.path[0];
      notice.error(
        field === "displayName"
          ? "Enter your name (up to 80 characters)."
          : field === "email"
            ? "Enter a valid email address."
            : field === "inviteCode"
              ? "Use the eight letters and numbers from your invitation."
              : (issue?.message ?? "Check your details."),
      );
      return;
    }
    if (registering && confirmation !== password) {
      notice.error("Your passwords don’t match.");
      return;
    }
    if (!email.trim() || (!recovery && !password)) {
      notice.error(recovery ? "Enter your email address." : "Enter your email and password.");
      return;
    }
    setBusy(true);
    const id = notice.loading(
      recovery ? "Sending recovery email…" : registering ? "Creating account…" : "Signing in…",
    );
    try {
      if (recovery) {
        await session.recover(email.trim());
        notice.success("If an account exists, a recovery email is on its way.", { id });
      } else {
        if (registration?.success) await session.register(registration.data);
        else await session.login({ email: email.trim(), password });
        setPassword("");
        if (registration?.success)
          actionToast("Account created").success("You’re signed in.", { id });
        else dismissToast(id);
      }
    } catch (error) {
      const message =
        error instanceof ApiClientError && error.status === 401
          ? "Email or password is incorrect."
          : error instanceof ApiClientError && error.status === 429
            ? "Too many attempts. Please try again later."
            : "Couldn’t sign in. Check your connection and try again.";
      notice.error(
        recovery
          ? "Couldn’t send the recovery email. Please try again."
          : registering
            ? error instanceof ApiClientError
              ? error.message
              : "Couldn’t confirm account creation. Try signing in or check your connection."
            : message,
        {
          id,
        },
      );
    } finally {
      setBusy(false);
    }
  };
  const fieldStyle = [
    styles.input,
    { color: theme.ink, backgroundColor: theme.surface, borderColor: theme.line },
  ];
  const submit = step === "invite" ? "Continue" : registering ? "Create account" : "Sign in";
  const actions = (
    <View style={styles.actions}>
      {!registering && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => changeStep(step === "login" ? "invite" : "login")}
          style={[
            styles.button,
            {
              backgroundColor: theme.surface,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: theme.line,
            },
          ]}
        >
          <Text style={{ fontWeight: "600", fontSize: 16, color: theme.ink }}>
            {step === "login" ? "Create an account" : "Sign in"}
          </Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={submitDisabled}
        accessibilityState={{ disabled: submitDisabled }}
        onPress={() => (step === "invite" ? void verifyInvite() : void run(false))}
        style={[styles.button, { backgroundColor: "#005be6", opacity: submitDisabled ? 0.45 : 1 }]}
      >
        {busy ? (
          <ActivityIndicator color={"#ffffff"} />
        ) : (
          <Text
            style={{
              color: "#ffffff",
              fontWeight: "600",
              fontSize: 17,
            }}
          >
            {submit}
          </Text>
        )}
      </Pressable>
    </View>
  );
  return (
    <WelcomeReveal
      actions={actions}
      fullScreen={registering}
      onDismiss={() => {
        setVisible(false);
        if (step === "invite") {
          attempt.current++;
          setBusy(false);
        }
      }}
    >
      <View style={styles.form}>
        <View style={styles.formTitle}>
          {registering && (
            <GlassButton
              label="Back"
              icon="chevron"
              style={{ transform: [{ rotate: "180deg" }] }}
              disabled={busy}
              onPress={() => changeStep("invite")}
            />
          )}
          <Text accessibilityRole="header" style={[styles.heading, { color: theme.ink }]}>
            {step === "invite"
              ? "Your invitation"
              : registering
                ? "Welcome to nohmi"
                : "Welcome back"}
          </Text>
        </View>
        {step === "invite" ? (
          <>
            <Text style={{ color: theme.ink }}>Invitation code</Text>
            <InvitationCode value={invite} onChange={setInvite} disabled={busy} />
            <Text style={{ color: theme.secondary, fontSize: 14, lineHeight: 20 }}>
              nohmi is in early access. Enter your 8-character invite code here to create an
              account.
            </Text>
          </>
        ) : (
          <>
            {registering && (
              <>
                <Text style={{ color: theme.ink }}>Name</Text>
                <TextInput
                  accessibilityLabel="Name"
                  value={name}
                  onChangeText={setName}
                  editable={!busy}
                  autoComplete="name"
                  maxLength={80}
                  style={fieldStyle}
                />
              </>
            )}
            <Text style={{ color: theme.ink }}>Email</Text>
            <TextInput
              accessibilityLabel="Email"
              value={email}
              onChangeText={setEmail}
              editable={!busy}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              autoComplete="email"
              textContentType="username"
              returnKeyType="next"
              style={fieldStyle}
            />
            <View style={styles.passwordLabel}>
              <Text style={{ color: theme.ink }}>Password</Text>
              {step === "login" && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Forgot password?"
                  disabled={busy}
                  hitSlop={6}
                  onPress={() => void run(true)}
                  style={styles.forgot}
                >
                  <Text style={{ color: theme.information }}>Forgot?</Text>
                </Pressable>
              )}
            </View>
            <PasswordInput
              accessibilityLabel="Password"
              value={password}
              onChangeText={setPassword}
              editable={!busy}
              visible={visible}
              onToggle={() => setVisible((v) => !v)}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete={registering ? "new-password" : "current-password"}
              textContentType={registering ? "newPassword" : "password"}
              returnKeyType={registering ? "next" : "go"}
              onSubmitEditing={registering ? undefined : () => void run(false)}
              style={fieldStyle}
            />
            {registering && (
              <>
                <PasswordStrength password={password} />
                <Text style={{ color: theme.ink }}>Confirm password</Text>
                <PasswordInput
                  accessibilityLabel="Confirm password"
                  value={confirmation}
                  onChangeText={setConfirmation}
                  editable={!busy}
                  visible={visible}
                  onToggle={() => setVisible((v) => !v)}
                  autoComplete="new-password"
                  textContentType="newPassword"
                  onSubmitEditing={() => void run(false)}
                  returnKeyType="go"
                  style={fieldStyle}
                />
                <Requirement
                  label={
                    confirmation && confirmation !== password
                      ? "Passwords don’t match"
                      : "Passwords match"
                  }
                  met={!!password && password === confirmation}
                />
              </>
            )}
          </>
        )}
      </View>
    </WelcomeReveal>
  );
}
function PasswordInput({
  visible,
  onToggle,
  style,
  accessibilityLabel,
  ...input
}: TextInputProps & { visible: boolean; onToggle: () => void; accessibilityLabel: string }) {
  const theme = useTheme();
  return (
    <View style={{ marginBottom: 6 }}>
      <TextInput
        {...input}
        accessibilityLabel={accessibilityLabel}
        secureTextEntry={!visible}
        style={[style, { paddingRight: 54, marginBottom: 0 }]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${visible ? "Hide" : "Show"} ${accessibilityLabel.toLowerCase()}`}
        onPress={onToggle}
        style={styles.eye}
      >
        <Icon name={visible ? "hidePassword" : "showPassword"} size={20} color={theme.secondary} />
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  form: {
    width: "100%",
    maxWidth: 468,
    alignSelf: "center",
    paddingHorizontal: 28,
    paddingTop: 0,
    gap: 10,
  },
  actions: {
    width: "100%",
    maxWidth: 468,
    alignSelf: "center",
    paddingHorizontal: 28,
    paddingTop: 8,
    gap: 8,
  },
  passwordLabel: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  forgot: { minHeight: 32, minWidth: 44, alignItems: "flex-end", justifyContent: "center" },
  heading: { fontSize: 27, fontWeight: "600", letterSpacing: -1, flexShrink: 1 },
  formTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
    marginBottom: 8,
  },
  input: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 17,
    marginBottom: 6,
  },
  eye: {
    position: "absolute",
    top: 0,
    bottom: 0,
    right: 2,
    width: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  button: { minHeight: 50, borderRadius: 25, justifyContent: "center", alignItems: "center" },
});
