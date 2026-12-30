import { ApiClientError } from "@personal-os/api-client";
import {
  emailAddressSchema,
  type InvitationValidation,
  PASSWORD_MIN_LENGTH,
  passwordSchema,
  type RegisterInput,
  registerInputSchema,
  waitlistPhoneSchema,
} from "@personal-os/domain";
import { useEffect, useRef, useState } from "react";
import { Platform, type TextInputInstance } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Letter, Texts } from "./art";
import { bandOrder } from "./band-layout";
import { openDocument } from "./documents";
import { forgetDraft, makingAccount, setupOpened, useDraft, writeDraft } from "./draft";
import { greeting } from "./flow";
import { listenForInvitation } from "./invitation";
import {
  Enter,
  Hint,
  InlineLink,
  Notice,
  Page,
  SceneButton,
  SceneField,
  TextButton,
} from "./parts";
import { Foot, Scene } from "./scene";

/** The session calls that need no account yet, the same on the phone and in the browser. */
export type SignUpSession = {
  invitationDetails: (inviteCode: string) => Promise<InvitationValidation>;
  verifyInvitationPhone: (inviteCode: string, phone: string) => Promise<{ challenge: string }>;
  register: (input: RegisterInput) => Promise<void>;
};
type Step = "welcome" | "invite" | "proof" | "name" | "account";
type Waitlist = NonNullable<InvitationValidation["waitlist"]>;
type Proof = { phone: string; challenge: string; code: string };

const codeLength = 8;
/** About how many questions follow, so progress does not jump when they start. */
const after = Platform.OS === "web" ? 6 : 9;
const nameLength = 80;

/** What went wrong at the server, for the page that can fix it or for above the button. */
const refusals: Readonly<Record<string, { step: Step; message: string }>> = {
  "This phone is already in use.": {
    step: "proof",
    message: "Another account uses this phone number. Enter a different number.",
  },
  "Check the verification code and try again.": {
    step: "proof",
    message: "That code didn’t match. Check the code from your text message.",
  },
  "Request a new phone verification code.": {
    step: "proof",
    message: "This code can no longer be used. Send a new one.",
  },
};
export function registerProblem(error: unknown): { step: Step; message: string } | string {
  if (!(error instanceof ApiClientError)) return "Check your connection and try again.";
  if (error.status === 429) return "Too many attempts. Please try again later.";
  if (Object.hasOwn(refusals, error.message))
    return refusals[error.message] as { step: Step; message: string };
  if (error.status === 409)
    return { step: "account", message: "An account already uses this email. Sign in instead." };
  return error.status < 500
    ? "Check your invitation and details, then try again."
    : "Check your connection and try again.";
}
const phoneProblem = (error: unknown) =>
  error instanceof ApiClientError && error.status === 429
    ? "Too many codes were requested. Try again in 15 minutes."
    : error instanceof ApiClientError && error.status === 503
      ? "Phone verification is unavailable right now. Try again later."
      : error instanceof ApiClientError && error.status < 500
        ? "Check your invitation and phone number, then try again."
        : "Check your connection and try again.";

/** What nohmi calls someone who skipped their name: the start of their email. */
export function nameFromEmail(email: string) {
  const word = (email.split("@")[0] ?? "").split(/[^\p{L}]+/u).find(Boolean) ?? "";
  return word ? word.charAt(0).toUpperCase() + word.slice(1, nameLength) : "Friend";
}

/** Making an account, one question at a time. Only the last page sends anything but the invite. */
export function SignUp({
  session,
  welcome,
  onSignIn,
}: {
  session: SignUpSession;
  /** The phone opens on the welcome page. The browser's own site is that page. */
  welcome: boolean;
  onSignIn: () => void;
}) {
  const draft = useDraft();
  const [step, setStep] = useState<Step>(welcome ? "welcome" : "invite");
  const [waitlist, setWaitlist] = useState<Waitlist | null>(null);
  const [proof, setProof] = useState<Proof>({ phone: "", challenge: "", code: "" });
  const [refused, setRefused] = useState<{ step: Step; message: string } | null>(null);
  const problem = refused?.step === step ? refused.message : undefined;
  const go = (next: Step) => {
    setRefused(null);
    setStep(next);
  };
  const asked: Step[] = waitlist ? ["invite", "proof", "account"] : ["invite", "name", "account"];
  const at = asked.indexOf(step) + 1;

  const create = async (email: string, password: string) => {
    const id = actionToast("Creating…").loading();
    makingAccount(asked.length);
    try {
      await session.register({
        displayName: waitlist?.displayName ?? (draft.name.trim() || nameFromEmail(email)),
        email,
        inviteCode: draft.invite,
        ...(waitlist && { phoneChallenge: proof.challenge, phoneCode: proof.code }),
        password,
        planningTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      forgetDraft();
      actionToast("Account created").success({ id });
    } catch (error) {
      setupOpened();
      const said = registerProblem(error);
      if (typeof said === "string")
        return void actionToast("Couldn’t create your account").error({ id, description: said });
      // Its own page says why, under the field that can fix it.
      actionToast(said.message).success({ id });
      setStep(said.step);
      setRefused(said);
    }
  };

  return (
    <Scene
      page={step}
      at={at}
      total={asked.length + after}
      bands={{ mode: step === "welcome" ? "pile" : "away", kept: bandOrder }}
    >
      {step === "welcome" && (
        <>
          <Page
            title="Your mail, tasks, calendar and money, looked after"
            detail="You look when something needs you."
            wordsAt={500}
          />
          <Foot>
            <SceneButton wide label="Get started" onPress={() => go("invite")} />
            <SceneButton wide bare label="I have an account" onPress={onSignIn} />
          </Foot>
        </>
      )}
      {step === "invite" && (
        <InviteStep
          session={session}
          code={draft.invite}
          onBack={welcome ? () => go("welcome") : undefined}
          onSignIn={welcome ? undefined : onSignIn}
          onNext={(found) => {
            setWaitlist(found ?? null);
            go(found ? "proof" : "name");
          }}
        />
      )}
      {step === "proof" && waitlist && (
        <ProofStep
          session={session}
          invite={draft.invite}
          name={waitlist.displayName}
          proof={proof}
          problem={problem}
          onProof={(change) => {
            setRefused(null);
            setProof((now) => ({ ...now, ...change }));
          }}
          onBack={() => go("invite")}
          onNext={() => go("account")}
        />
      )}
      {step === "name" && (
        <NameStep name={draft.name} onBack={() => go("invite")} onNext={() => go("account")} />
      )}
      {step === "account" && (
        <AccountStep
          email={waitlist?.email ?? draft.email}
          fixed={waitlist !== null}
          problem={problem}
          onEmail={(email) => {
            setRefused(null);
            writeDraft({ email });
          }}
          onBack={() => go(waitlist ? "proof" : "name")}
          onCreate={create}
        />
      )}
    </Scene>
  );
}

function InviteStep({
  session,
  code,
  onBack,
  onSignIn,
  onNext,
}: {
  session: SignUpSession;
  code: string;
  onBack: (() => void) | undefined;
  onSignIn: (() => void) | undefined;
  onNext: (waitlist: InvitationValidation["waitlist"]) => void;
}) {
  const [problem, setProblem] = useState<string>();
  const checking = useRef(false);
  const check = async (typed: string) => {
    if (typed.length !== codeLength)
      return setProblem("Enter all eight characters from your invitation.");
    if (checking.current) return;
    checking.current = true;
    const id = actionToast("Checking…").loading();
    try {
      const { valid, waitlist } = await session.invitationDetails(typed);
      actionToast("Invitation checked").success({ id });
      if (valid) return onNext(waitlist);
      setProblem("This invitation is invalid or expired.");
    } catch {
      actionToast("Couldn’t check your invitation").error({
        id,
        description: "Check your connection and try again.",
      });
    } finally {
      checking.current = false;
    }
  };
  const latest = useRef(check);
  latest.current = check;
  // An emailed link brings its code, also while this page is already open.
  useEffect(
    () =>
      listenForInvitation((linked) => {
        writeDraft({ invite: linked });
        void latest.current(linked);
      }),
    [],
  );
  return (
    <>
      <Page
        title="Got your invite?"
        detail="nohmi is invite-only for now. Your code is in the message that invited you."
        sheetAt={300}
      >
        <SceneField
          label="Invitation code"
          placeholder="8 letters and numbers"
          value={code}
          error={problem}
          onChangeText={(value) => {
            const next = value.replace(/\s+/g, "").toUpperCase().slice(0, codeLength);
            writeDraft({ invite: next });
            setProblem(undefined);
          }}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="next"
          onSubmitEditing={() => void check(code)}
        />
        {onSignIn && <TextButton label="Already have an account? Sign in" onPress={onSignIn} />}
      </Page>
      <Foot onBack={onBack}>
        <SceneButton label="Continue" disabled={!code} onPress={() => void check(code)} />
      </Foot>
    </>
  );
}

/** An invitation sent to someone from the waitlist opens only for their own phone. */
function ProofStep({
  session,
  invite,
  name,
  proof,
  problem,
  onProof,
  onBack,
  onNext,
}: {
  session: SignUpSession;
  invite: string;
  name: string;
  proof: Proof;
  problem: string | undefined;
  onProof: (change: Partial<Proof>) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [wrong, setWrong] = useState<string>();
  const send = async () => {
    const phone = waitlistPhoneSchema.safeParse(proof.phone);
    if (!phone.success)
      return setWrong(phone.error.issues[0]?.message ?? "Enter a valid phone number.");
    const id = actionToast("Sending…").loading();
    try {
      const { challenge } = await session.verifyInvitationPhone(invite, phone.data);
      onProof({ challenge, code: "" });
      actionToast("Code sent").success({ id });
    } catch (error) {
      actionToast("Couldn’t text you a code").error({ id, description: phoneProblem(error) });
    }
  };
  const sent = !!proof.challenge;
  const whole = /^\d{4,10}$/.test(proof.code);
  return (
    <>
      <Page
        title={`Is this you, ${name.split(/\s+/)[0]}?`}
        detail="A code to your phone shows this invite is in the right hands. nohmi texts nothing else unless you turn that on."
        art={<Texts />}
        sheetAt={440}
      >
        <SceneField
          label="Phone number"
          placeholder="+1 202 555 0123"
          value={proof.phone}
          error={wrong ?? (sent ? undefined : problem)}
          onChangeText={(phone) => {
            setWrong(undefined);
            onProof({ phone, challenge: "", code: "" });
          }}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          maxLength={40}
        />
        {sent && (
          <>
            <SceneField
              label="Code"
              placeholder="000000"
              value={proof.code}
              error={problem}
              autoFocus
              onChangeText={(value) => onProof({ code: value.replace(/\D/g, "").slice(0, 10) })}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              onSubmitEditing={() => whole && onNext()}
            />
            <TextButton label="Send a new code" onPress={() => void send()} />
          </>
        )}
      </Page>
      <Foot onBack={onBack}>
        {sent ? (
          <SceneButton label="Continue" disabled={!whole} onPress={onNext} />
        ) : (
          <SceneButton
            label="Text me a code"
            disabled={!proof.phone.trim()}
            onPress={() => void send()}
          />
        )}
      </Foot>
    </>
  );
}

function NameStep({
  name,
  onBack,
  onNext,
}: {
  name: string;
  onBack: () => void;
  onNext: () => void;
}) {
  const named = !!name.trim();
  return (
    <>
      <Page
        title="What should nohmi call you?"
        detail="Just so it can greet you. Change it any time."
        art={
          <Enter drop order={1} style={{ marginTop: 34 }}>
            <Notice
              icon="today"
              title={greeting(name)}
              detail="Two things need you today."
              when="7:30"
            />
          </Enter>
        }
        sheetAt={380}
      >
        <SceneField
          label="First name"
          placeholder="Your name"
          value={name}
          onChangeText={(value) => writeDraft({ name: value })}
          autoComplete="name"
          textContentType="givenName"
          maxLength={registerInputSchema.shape.displayName.maxLength ?? nameLength}
          returnKeyType="next"
          onSubmitEditing={onNext}
        />
      </Page>
      <Foot onBack={onBack}>
        {!named && <SceneButton label="Skip" quiet onPress={onNext} />}
        <SceneButton label="Continue" disabled={!named} onPress={onNext} />
      </Foot>
    </>
  );
}

function AccountStep({
  email,
  fixed,
  problem,
  onEmail,
  onBack,
  onCreate,
}: {
  email: string;
  /** The invitation was sent to this address and opens for no other. */
  fixed: boolean;
  problem: string | undefined;
  onEmail: (email: string) => void;
  onBack: () => void;
  onCreate: (email: string, password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState("");
  const [checked, setChecked] = useState(false);
  const emailInput = useRef<TextInputInstance>(null);
  const passwordInput = useRef<TextInputInstance>(null);
  const address = emailAddressSchema.safeParse(email.trim());
  const secret = passwordSchema.safeParse(password);
  const create = async () => {
    setChecked(true);
    if (!address.success) return emailInput.current?.focus();
    if (!secret.success) return passwordInput.current?.focus();
    await onCreate(address.data, password);
  };
  return (
    <>
      <Page
        title="How do you want to sign in?"
        detail="Your email is your account. We send a code to check it’s yours."
        art={<Letter />}
        sheetAt={432}
      >
        <SceneField
          ref={emailInput}
          label="Email"
          placeholder="you@example.com"
          value={email}
          editable={!fixed}
          error={
            problem ??
            (checked && !address.success
              ? "Enter an email address in the format name@example.com."
              : undefined)
          }
          onChangeText={onEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="username"
          returnKeyType="next"
          onSubmitEditing={() => passwordInput.current?.focus()}
        />
        <SceneField
          ref={passwordInput}
          label="Password"
          placeholder={`${PASSWORD_MIN_LENGTH} characters or more`}
          value={password}
          error={
            checked && !secret.success
              ? (secret.error.issues[0]?.message ?? "Choose a stronger password.")
              : undefined
          }
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={() => void create()}
        />
        <Hint>
          Creating an account means you agree to the{" "}
          <InlineLink label="Terms of use" onPress={() => openDocument("terms")} /> and{" "}
          <InlineLink label="Privacy policy" onPress={() => openDocument("privacy")} />.
        </Hint>
      </Page>
      <Foot onBack={onBack}>
        <SceneButton label="Create account" onPress={() => void create()} />
      </Foot>
    </>
  );
}
