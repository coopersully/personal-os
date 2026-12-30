import { ApiClientError } from "@personal-os/api-client";
import {
  confirmEmailCodeInputSchema,
  normalizeTextingPhoneNumber,
  type TextingVerificationChallenge,
  textingConsentVersion,
  type User,
} from "@personal-os/domain";
import { useRef, useState } from "react";
import { actionToast } from "../../components/action-toast";
import { plainReason } from "../../lib/plain-reason";
import { useAuth } from "../auth/context";
import { Letter, Texts } from "./art";
import { openDocument } from "./documents";
import {
  Hint,
  InlineLink,
  Page,
  Rows,
  SceneButton,
  SceneField,
  SwitchRow,
  TextButton,
} from "./parts";
import { Foot, useScene } from "./scene";

/** What the person knows how to fix goes under the field; the rest is said above the button. */
const codeProblem = (error: unknown) =>
  error instanceof ApiClientError && error.status === 429
    ? "Too many tries. Wait half an hour, or open the link in the email."
    : plainReason(error);

/** The code from the email. Opening the email's link on any device answers this page too. */
export function EmailCodeStep({ user, onNext }: { user: User; onNext: () => void }) {
  const { session } = useAuth();
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const [checking, setChecking] = useState(false);
  const check = async (typed: string) => {
    const parsed = confirmEmailCodeInputSchema.safeParse({ code: typed });
    if (!parsed.success) return setProblem("Type the six digits from the email.");
    if (checking) return;
    setChecking(true);
    const epoch = session.epoch();
    try {
      session.acceptUserUpdate(await session.api().confirmEmailCode(parsed.data), epoch);
      onNext();
    } catch (error) {
      setProblem(codeProblem(error));
    } finally {
      setChecking(false);
    }
  };
  const resend = async () => {
    const id = actionToast("Sending…").loading();
    try {
      await session.api().resendEmailVerification();
      setCode("");
      setProblem(undefined);
      actionToast("New code sent").unseen({ id, description: `Look in ${user.email}.` });
    } catch (error) {
      actionToast("Couldn’t send a code").error({ id, description: plainReason(error) });
    }
  };
  return (
    <>
      <Page
        title="Type the code we sent"
        detail={`It’s in ${user.email}. The code shows it’s really yours.`}
        art={<Letter code={code} />}
        sheetAt={432}
      >
        <SceneField
          label="Code"
          placeholder="000000"
          value={code}
          error={problem}
          onChangeText={(value) => {
            const digits = value.replace(/\D/g, "").slice(0, 6);
            setCode(digits);
            setProblem(undefined);
            if (digits.length === 6 && digits !== code) void check(digits);
          }}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          onSubmitEditing={() => void check(code)}
        />
        <TextButton label="Send a new code" onPress={() => void resend()} />
      </Page>
      <Foot>
        <SceneButton label="Later" quiet onPress={onNext} />
        <SceneButton
          label="Continue"
          disabled={checking || code.length !== 6}
          onPress={() => void check(code)}
        />
      </Foot>
    </>
  );
}

/** A number written the way people write theirs, in either country nohmi can text. */
export function readPhone(phone: string): { country: "US" | "CA"; e164: string } | null {
  for (const country of ["US", "CA"] as const)
    try {
      return normalizeTextingPhoneNumber({ country, phoneNumber: phone });
    } catch {
      // The other country may know it.
    }
  return null;
}

/** Turns texting on. The switch and its words are what the public SMS terms say a person sees. */
export function PhoneStep({
  onBack,
  onNext,
}: {
  onBack: (() => void) | undefined;
  onNext: () => void;
}) {
  const { session } = useAuth();
  const { scale } = useScene();
  const [phone, setPhone] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [challenge, setChallenge] = useState<TextingVerificationChallenge | null>(null);
  const [code, setCode] = useState("");
  const [codeWrong, setCodeWrong] = useState<string>();
  const checking = useRef(false);
  const send = async () => {
    const number = readPhone(phone);
    if (!number) return setProblem("Enter a US or Canadian mobile number, with its area code.");
    if (!agreed)
      return void actionToast("Turn on “Allow agent text messages” to get a code").error();
    const id = actionToast("Sending…").loading();
    try {
      setChallenge(
        await session.api().startTextingVerification({
          country: number.country,
          phoneNumber: phone.trim(),
          consentAccepted: true,
          consentVersion: textingConsentVersion,
        }),
      );
      setCode("");
      setCodeWrong(undefined);
      actionToast("Code sent").success({ id });
    } catch (error) {
      actionToast("Couldn’t text you a code").error({ id, description: plainReason(error) });
    }
  };
  const check = async (typed: string) => {
    if (!challenge || checking.current) return;
    if (!/^\d{4,10}$/.test(typed)) return setCodeWrong("Type the code from the text.");
    checking.current = true;
    const id = actionToast("Checking…").loading();
    try {
      const { state } = await session.api().checkTextingVerification(challenge.id, { code: typed });
      if (state === "active") {
        actionToast("Texting is on").success({ id });
        return onNext();
      }
      actionToast("Texting isn’t on").error({ id, description: "Send yourself a new code." });
    } catch (error) {
      actionToast("Couldn’t check the code").error({ id, description: plainReason(error) });
    } finally {
      checking.current = false;
    }
  };
  const document = (path: string, label: string) => (
    <InlineLink label={label} onPress={() => openDocument(path)} />
  );
  return (
    <>
      <Page
        title="Want to answer by text?"
        detail="nohmi can text you a question, and you reply."
        // On a small phone the words someone agrees to matter more than the drawing.
        art={scale > 0.85 && <Texts />}
        sheetAt={scale > 0.85 ? 400 : 0}
      >
        <SceneField
          label="Phone number"
          placeholder="(555) 555-0123"
          value={phone}
          error={problem}
          onChangeText={(value) => {
            setPhone(value);
            setProblem(undefined);
            setChallenge(null);
          }}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
        />
        {challenge && (
          <SceneField
            label="Code"
            placeholder="000000"
            value={code}
            error={codeWrong}
            autoFocus
            onChangeText={(value) => {
              const digits = value.replace(/\D/g, "").slice(0, 10);
              setCode(digits);
              setCodeWrong(undefined);
              // iOS fills the whole code in at once.
              if (digits.length === 6 && digits.length > code.length) void check(digits);
            }}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            onSubmitEditing={() => void check(code)}
          />
        )}
        <Rows>
          <SwitchRow
            title="Allow agent text messages"
            on={agreed}
            disabled={challenge !== null}
            onChange={setAgreed}
          />
        </Rows>
        <Hint>
          I agree to receive verification codes and conversational agent texts, reminders, workspace
          updates, and questions from nohmi at the number I provide. Message frequency varies.
          Message and data rates may apply. Reply STOP to unsubscribe or HELP for help. Consent is
          optional and is not a condition of purchase or of using nohmi. See the{" "}
          {document("privacy", "Privacy policy")}, {document("terms", "Terms of use")} and{" "}
          {document("sms", "SMS terms")}.
        </Hint>
        {challenge && <TextButton label="Send a new code" onPress={() => void send()} />}
      </Page>
      <Foot onBack={onBack}>
        <SceneButton label="Skip" quiet onPress={onNext} />
        {challenge ? (
          <SceneButton label="Continue" disabled={!code} onPress={() => void check(code)} />
        ) : (
          <SceneButton
            label="Text me a code"
            disabled={!phone.trim()}
            onPress={() => void send()}
          />
        )}
      </Foot>
    </>
  );
}
