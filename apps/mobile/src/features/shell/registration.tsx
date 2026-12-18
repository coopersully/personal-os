import { ApiClientError } from "@personal-os/api-client";
import { emailAddressSchema, passwordSchema, registerInputSchema } from "@personal-os/domain";
import { useEffect, useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { AuthField } from "../auth/auth-field";
import type { BrowserSession } from "./browser-session";
import { PrimaryButton, SessionFrame, SessionSwitch } from "./session-screens";

const codeLength = 8;

/** The invitation as last checked: the code it was checked for and what the server said. */
type Invitation = { code: string; result: "valid" | "invalid" | "failed" };

/** What the invitation field says about `code`, or undefined when there is nothing to correct. */
function invitationProblem(code: string, checked: Invitation | null): string | undefined {
  if (code.length !== codeLength) return "Enter all eight characters from your invitation.";
  if (checked?.code !== code) return undefined;
  if (checked.result === "invalid") return "This invitation is invalid or expired.";
  if (checked.result === "failed") return "Couldn’t check this invitation. Try again.";
  return undefined;
}

const emailTaken = "An account already uses this email. Sign in instead.";
const isEmailTaken = (error: unknown) => error instanceof ApiClientError && error.status === 409;

/** The name the registration contract accepts, or why it doesn't. */
function nameProblem(value: string): string | undefined {
  if (!value.trim()) return "Enter your name.";
  const contract = registerInputSchema.shape.displayName;
  return contract.safeParse(value).success
    ? undefined
    : `Use ${contract.maxLength ?? 80} characters or fewer.`;
}

const failure = (error: unknown) =>
  error instanceof ApiClientError && error.status === 429
    ? "Too many attempts. Please try again later."
    : isEmailTaken(error)
      ? emailTaken
      : error instanceof ApiClientError && error.status >= 400 && error.status < 500
        ? "Check your invitation and details, then try again."
        : "Check your connection and try again.";

/**
 * Redeems an invitation: the web `/signup` screen drawn by the Expo shell. The code is checked
 * when the field is left and again before the account is created; corrections stay beside their
 * fields, and creating the account is one Sonner toast. A new account signs in at once, so the
 * shell then sends it to its return target and on to setup.
 */
export function RegisterScreen({ session }: { session: BrowserSession }) {
  const [inviteCode, setInviteCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [inviteVisited, setInviteVisited] = useState(false);
  // Once a submission is checked, every field error follows each correction until it clears.
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  // What the server said about a field, shown beside it until that field changes.
  const [emailRefused, setEmailRefused] = useState<string | undefined>();
  // Leaving the screen (for example back to sign-in) ends any submission still in flight.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const inputs = {
    inviteCode: useRef<TextInputInstance>(null),
    displayName: useRef<TextInputInstance>(null),
    email: useRef<TextInputInstance>(null),
    password: useRef<TextInputInstance>(null),
    confirmation: useRef<TextInputInstance>(null),
  };
  // The newest check wins; an older answer for a code since changed is dropped.
  const latest = useRef(0);
  const check = async (code: string): Promise<Invitation> => {
    const attempt = ++latest.current;
    let result: Invitation;
    try {
      result = { code, result: (await session.validateInvitation(code)) ? "valid" : "invalid" };
    } catch {
      result = { code, result: "failed" };
    }
    if (attempt === latest.current) setInvitation(result);
    return result;
  };
  const code = inviteCode.trim().toUpperCase();
  const problems = (current: Invitation | null) => ({
    inviteCode: invitationProblem(code, current),
    displayName: nameProblem(displayName),
    email: emailAddressSchema.safeParse(email.trim()).success
      ? undefined
      : "Enter an email address in the format name@example.com.",
    password: (() => {
      const valid = passwordSchema.safeParse(password);
      return valid.success
        ? undefined
        : (valid.error.issues[0]?.message ?? "Choose a stronger password.");
    })(),
    confirmation:
      confirmation.length > 0 && confirmation === password ? undefined : "Passwords must match.",
  });
  const shown = problems(invitation);
  const errors = {
    inviteCode: checked || inviteVisited ? shown.inviteCode : undefined,
    displayName: checked ? shown.displayName : undefined,
    email: (checked ? shown.email : undefined) ?? emailRefused,
    password: checked ? shown.password : undefined,
    confirmation: checked ? shown.confirmation : undefined,
  };
  const submit = async () => {
    if (busy) return;
    setChecked(true);
    // Corrections the form can name by itself are shown beside their fields, with no request.
    // A check that failed to reach the server is retried below rather than blocking here.
    const local = problems(invitation?.result === "failed" ? null : invitation);
    const first = (Object.keys(local) as (keyof typeof local)[]).find((key) => local[key]);
    if (first) return inputs[first].current?.focus();
    setBusy(true);
    const id = actionToast("Creating your account…").loading();
    try {
      const current =
        invitation?.code === code && invitation.result === "valid" ? invitation : await check(code);
      // An answer that arrives after the person left registration creates nothing.
      if (!alive.current) return void dismissToast(id);
      if (current.result !== "valid") {
        // The field now says why; the toast has nothing more to add.
        dismissToast(id);
        return inputs.inviteCode.current?.focus();
      }
      await session.register({
        displayName: displayName.trim(),
        email: email.trim(),
        inviteCode: code,
        password,
        planningTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      dismissToast(id);
    } catch (error) {
      if (!alive.current) return void dismissToast(id);
      if (isEmailTaken(error)) {
        setEmailRefused(emailTaken);
        inputs.email.current?.focus();
      }
      actionToast("Couldn’t create your account").error({ id, description: failure(error) });
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return (
    <SessionFrame
      title="Redeem your invite code"
      description="Welcome to the closed alpha. Thanks for trying nohmi—it’s early, experimental, and a little buggy."
      footer={<SessionSwitch label="Already have an account? Sign in" path="/login" />}
    >
      <AuthField
        ref={inputs.inviteCode}
        label="Invitation code"
        error={errors.inviteCode}
        value={inviteCode}
        onChangeText={(value) => {
          setInviteCode(value.replace(/\s+/g, "").slice(0, codeLength));
          setInviteVisited(false);
        }}
        onBlur={() => {
          setInviteVisited(true);
          const current = inviteCode.trim().toUpperCase();
          if (
            current.length === codeLength &&
            (invitation?.code !== current || invitation.result === "failed")
          )
            void check(current);
        }}
        editable={!busy}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        maxLength={codeLength}
        returnKeyType="next"
        onSubmitEditing={() => inputs.displayName.current?.focus()}
      />
      <AuthField
        ref={inputs.displayName}
        label="Name"
        error={errors.displayName}
        value={displayName}
        onChangeText={setDisplayName}
        editable={!busy}
        placeholder="Sam Rivera"
        autoComplete="name"
        textContentType="name"
        returnKeyType="next"
        onSubmitEditing={() => inputs.email.current?.focus()}
      />
      <AuthField
        ref={inputs.email}
        label="Email"
        error={errors.email}
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          setEmailRefused(undefined);
        }}
        editable={!busy}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => inputs.password.current?.focus()}
      />
      <AuthField
        ref={inputs.password}
        label="Password"
        error={errors.password}
        value={password}
        onChangeText={setPassword}
        editable={!busy}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="next"
        onSubmitEditing={() => inputs.confirmation.current?.focus()}
      />
      <AuthField
        ref={inputs.confirmation}
        label="Confirm password"
        error={errors.confirmation}
        value={confirmation}
        onChangeText={setConfirmation}
        editable={!busy}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <PrimaryButton label="Create account" busy={busy} onPress={() => void submit()} />
    </SessionFrame>
  );
}
