import { ApiClientError } from "@personal-os/api-client";
import {
  emailAddressSchema,
  type InvitationValidation,
  passwordSchema,
  registerInputSchema,
  waitlistPhoneSchema,
} from "@personal-os/domain";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, type TextInputInstance } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { radius, useTheme } from "../../theme";
import { AuthField } from "../auth/auth-field";
import type { BrowserSession } from "./browser-session";
import { takeInvitationLink } from "./invitation-link";
import { PrimaryButton, SessionFrame, SessionSwitch } from "./session-screens";

const codeLength = 8;

/**
 * The invitation as last checked: the code it was checked for and what the server said. One
 * emailed to someone from the waitlist also names them, and needs a phone code to redeem.
 */
type Invitation = {
  code: string;
  result: "valid" | "invalid" | "failed";
  waitlist?: InvitationValidation["waitlist"];
};

/** A phone code that was sent: it redeems only this invitation, from this number. */
type PhoneChallenge = { inviteCode: string; phone: string; token: string };

type FieldName =
  "inviteCode" | "displayName" | "email" | "phone" | "phoneCode" | "password" | "confirmation";

/** What the invitation field says about `code`, or undefined when there is nothing to correct. */
function invitationProblem(code: string, checked: Invitation | null): string | undefined {
  if (code.length !== codeLength) return "Enter all eight characters from your invitation.";
  if (checked?.code !== code) return undefined;
  if (checked.result === "invalid") return "This invitation is invalid or expired.";
  if (checked.result === "failed") return "Couldn’t check this invitation. Try again.";
  return undefined;
}

const emailTaken = "An account already uses this email. Sign in instead.";
/** What the server refused about one field, by the message it sent. */
const refusals: Readonly<Record<string, { field: FieldName; message: string }>> = {
  "This phone is already in use.": {
    field: "phone",
    message: "Another account uses this phone number. Enter a different number.",
  },
  "Check the verification code and try again.": {
    field: "phoneCode",
    message: "That code didn’t match. Check the code from your text message.",
  },
  "Request a new phone verification code.": {
    field: "phoneCode",
    message: "This code can no longer be used. Select Send another code.",
  },
};
function refusal(error: unknown): { field: FieldName; message: string } | undefined {
  if (!(error instanceof ApiClientError)) return undefined;
  if (Object.hasOwn(refusals, error.message)) return refusals[error.message];
  return error.status === 409 ? { field: "email", message: emailTaken } : undefined;
}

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
    : (refusal(error)?.message ??
      (error instanceof ApiClientError && error.status >= 400 && error.status < 500
        ? "Check your invitation and details, then try again."
        : "Check your connection and try again."));

const phoneFailure = (error: unknown) =>
  error instanceof ApiClientError && error.status === 429
    ? "Too many codes were requested. Try again in 15 minutes."
    : error instanceof ApiClientError && error.status === 503
      ? "Phone verification is unavailable right now. Try again later."
      : error instanceof ApiClientError && error.status >= 400 && error.status < 500
        ? "Check your invitation and phone number, then try again."
        : "Check your connection and try again.";

/** Asks for a phone code. Quieter than Create account, which stays the form's one primary button. */
function CodeButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.codeButton, { backgroundColor: t.surface, opacity: disabled ? 0.6 : 1 }]}
    >
      <Text style={[styles.codeLabel, { color: t.ink }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * Redeems an invitation: the web `/signup` screen drawn by the Expo shell. The code is checked
 * when the field is left and again before the account is created; corrections stay beside their
 * fields, and creating the account is one Sonner toast. A new account signs in at once, so the
 * shell then sends it to its return target and on to setup. An invitation emailed to someone from
 * the waitlist arrives with its code, name and email filled in, and is redeemed with a phone code
 * (docs/engineering/public-documentation.md, "Waitlist and invitations").
 */
export function RegisterScreen({ session }: { session: BrowserSession }) {
  const [inviteCode, setInviteCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [challenge, setChallenge] = useState<PhoneChallenge | null>(null);
  const [sending, setSending] = useState(false);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [inviteVisited, setInviteVisited] = useState(false);
  // Once a submission is checked, every field error follows each correction until it clears.
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  // What the server said about a field, shown beside it until that field changes.
  const [refused, setRefused] = useState<Partial<Record<FieldName, string>>>({});
  const accept = (...fields: FieldName[]) =>
    setRefused((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([field]) => !fields.includes(field as FieldName)),
      ),
    );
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
    phone: useRef<TextInputInstance>(null),
    phoneCode: useRef<TextInputInstance>(null),
    password: useRef<TextInputInstance>(null),
    confirmation: useRef<TextInputInstance>(null),
  };
  // The newest check wins; an older answer for a code since changed is dropped.
  const latest = useRef(0);
  const check = async (code: string): Promise<Invitation> => {
    const attempt = ++latest.current;
    let result: Invitation;
    try {
      const { valid, waitlist } = await session.invitationDetails(code);
      result = { code, result: valid ? "valid" : "invalid", ...(waitlist ? { waitlist } : {}) };
    } catch {
      result = { code, result: "failed" };
    }
    if (attempt === latest.current) setInvitation(result);
    return result;
  };
  const checkLinked = useRef(check);
  checkLinked.current = check;
  useEffect(() => {
    // The link can also arrive while this screen is open, which changes only the fragment.
    const open = () => {
      const linked = takeInvitationLink();
      if (!linked) return;
      setInviteCode(linked);
      setInviteVisited(true);
      void checkLinked.current(linked);
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  const code = inviteCode.trim().toUpperCase();
  // The API redeems an emailed invitation only for the address it was sent to.
  const invited = invitation?.code === code ? invitation.waitlist : undefined;
  const validPhone = waitlistPhoneSchema.safeParse(phone);
  const sent =
    challenge?.inviteCode === code && challenge.phone === validPhone.data ? challenge : null;
  const problems = (current: Invitation | null): Record<FieldName, string | undefined> => ({
    inviteCode: invitationProblem(code, current),
    displayName: invited ? undefined : nameProblem(displayName),
    email:
      invited || emailAddressSchema.safeParse(email.trim()).success
        ? undefined
        : "Enter an email address in the format name@example.com.",
    phone: !invited
      ? undefined
      : !validPhone.success
        ? validPhone.error.issues[0]?.message
        : sent
          ? undefined
          : "Request a code for your phone number.",
    phoneCode:
      !sent || /^\d{4,10}$/.test(phoneCode) ? undefined : "Enter the code from your text message.",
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
    email: (checked ? shown.email : undefined) ?? refused.email,
    phone: (checked ? shown.phone : undefined) ?? refused.phone,
    phoneCode: (checked ? shown.phoneCode : undefined) ?? refused.phoneCode,
    password: checked ? shown.password : undefined,
    confirmation: checked ? shown.confirmation : undefined,
  };
  const sendCode = async () => {
    if (sending || busy) return;
    if (!validPhone.success) {
      setRefused({ phone: validPhone.error.issues[0]?.message ?? "Enter a valid phone number." });
      return inputs.phone.current?.focus();
    }
    setSending(true);
    const id = actionToast("Sending code…").loading();
    try {
      const { challenge: token } = await session.verifyInvitationPhone(code, validPhone.data);
      if (!alive.current) return void dismissToast(id);
      setChallenge({ inviteCode: code, phone: validPhone.data, token });
      setPhoneCode("");
      accept("phone", "phoneCode");
      actionToast("Code sent").success({ id });
    } catch (error) {
      if (!alive.current) return void dismissToast(id);
      actionToast("Couldn’t send a verification code").error({
        id,
        description: phoneFailure(error),
      });
    } finally {
      if (alive.current) setSending(false);
    }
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
      if (current.waitlist && !sent) {
        // This check found an emailed invitation, so the form now asks for its phone code.
        dismissToast(id);
        return;
      }
      await session.register({
        displayName: current.waitlist?.displayName ?? displayName.trim(),
        email: current.waitlist?.email ?? email.trim(),
        inviteCode: code,
        ...(current.waitlist && sent ? { phoneChallenge: sent.token, phoneCode } : {}),
        password,
        planningTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      dismissToast(id);
    } catch (error) {
      if (!alive.current) return void dismissToast(id);
      const correction = refusal(error);
      if (correction) {
        setRefused({ [correction.field]: correction.message });
        inputs[correction.field].current?.focus();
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
        value={invited?.displayName ?? displayName}
        onChangeText={setDisplayName}
        editable={!busy && !invited}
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
        value={invited?.email ?? email}
        onChangeText={(value) => {
          setEmail(value);
          accept("email");
        }}
        editable={!busy && !invited}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => (invited ? inputs.phone : inputs.password).current?.focus()}
      />
      {invited ? (
        <>
          <AuthField
            ref={inputs.phone}
            label="Phone number"
            error={errors.phone}
            value={phone}
            onChangeText={(value) => {
              setPhone(value);
              accept("phone", "phoneCode");
            }}
            editable={!busy && !sending}
            placeholder="+1 202 555 0123"
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            maxLength={40}
            returnKeyType="send"
            onSubmitEditing={() => void sendCode()}
          />
          <CodeButton
            label={sent ? "Send another code" : "Text me a code"}
            disabled={busy || sending}
            onPress={() => void sendCode()}
          />
          {sent ? (
            <AuthField
              ref={inputs.phoneCode}
              label="Verification code"
              error={errors.phoneCode}
              value={phoneCode}
              onChangeText={(value) => {
                setPhoneCode(value.trim());
                accept("phoneCode");
              }}
              editable={!busy}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={10}
              returnKeyType="next"
              onSubmitEditing={() => inputs.password.current?.focus()}
            />
          ) : null}
        </>
      ) : null}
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

const styles = StyleSheet.create({
  codeButton: {
    minHeight: 50,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  codeLabel: { fontSize: 17, fontWeight: "600" },
});
