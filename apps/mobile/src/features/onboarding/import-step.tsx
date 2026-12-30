import {
  type AccountSetupWorkspace,
  connectICloudInputSchema,
  type User,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Linking, type TextInputInstance } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { plainReason } from "../../lib/plain-reason";
import { useAuth } from "../auth/context";
import { useBankLink } from "../finances/bank-link";
import { canLinkBank } from "../finances/plaid-link";
import { ProviderMark } from "../settings/provider-mark";
import { Tray } from "./art";
import { openAppleAccount, openGoogle } from "./open-provider";
import { Hint, Page, Rows, SceneButton, SceneField, SourceRow, TextButton } from "./parts";
import { Foot } from "./scene";
import {
  accountLine,
  arrivals,
  googleOf,
  icloudOf,
  remindersLine,
  type Sources,
  setupSourcesKey,
} from "./sources";

type Service = "mail" | "calendar";
const serviceNames = { mail: "Mail", calendar: "Calendar" } as const;
const named = (services: readonly Service[]) =>
  services.map((service) => serviceNames[service]).join(" and ");
const servicesOf = (kept: readonly AccountSetupWorkspace[]) =>
  (["mail", "calendar"] as const).filter((service) => kept.includes(service));

/** Whether the import page has anything to offer for these workspaces on this device. */
export const canImport = (kept: readonly AccountSetupWorkspace[], reminders: boolean) =>
  servicesOf(kept).length > 0 ||
  (kept.includes("tasks") && reminders) ||
  (kept.includes("finances") && canLinkBank());

/** Every place the person's things are in now. Each row works by itself, and none holds the page. */
export function ImportStep({
  user,
  kept,
  sources,
  onConfirmEmail,
  onAdjust,
  onBack,
  onNext,
}: {
  user: User;
  kept: readonly AccountSetupWorkspace[];
  sources: Sources;
  onConfirmEmail: () => void;
  onAdjust: (() => void) | undefined;
  onBack: (() => void) | undefined;
  onNext: () => void;
}) {
  const { session } = useAuth();
  const services = servicesOf(kept);
  const [apple, setApple] = useState(false);
  const [asking, setAsking] = useState(false);
  const { connectors, reminders } = sources;
  const google = googleOf(sources)[0];
  const icloud = icloudOf(sources)[0];
  const money = kept.includes("finances");
  if (apple) return <AppleAccount services={services} user={user} onDone={() => setApple(false)} />;

  const connectGoogle = async () => {
    if (asking) return;
    setAsking(true);
    const id = actionToast("Opening Google…").loading();
    try {
      await openGoogle((returnTo) =>
        session.api().getGoogleAuthorizationUrl({ returnTo, services: [...services] }),
      );
      // Opening the browser is all that is known here. The row changes once the account is there.
      actionToast("Finish with Google").message({
        id,
        description: "The account shows up here once Google has said yes.",
      });
    } catch (error) {
      actionToast("Couldn’t open Google").error({ id, description: plainReason(error) });
    } finally {
      setAsking(false);
    }
  };
  const reading = connectors.isPending;
  const unread = connectors.isError;
  const copy = reminders?.copy;
  return (
    <>
      <Page
        title="Bring your things in"
        detail="Tap each one you use. Go on while they load."
        art={<Tray arrivals={arrivals(sources, kept)} />}
        sheetAt={344}
      >
        <Rows>
          {services.length > 0 && !user.emailVerified && (
            <SourceRow
              key="email"
              mark={<Icon name="mail" size={24} color="#202024" />}
              title="Confirm your email first"
              detail="Google and iCloud wait for it"
              state="idle"
              action="Confirm"
              onPress={onConfirmEmail}
            />
          )}
          {services.length > 0 && (
            <SourceRow
              key="google"
              mark={<ProviderMark brand="google" decorative onLight />}
              title="Google"
              detail={
                google
                  ? accountLine(google)
                  : unread
                    ? "Couldn’t check. Try again."
                    : named(services)
              }
              state={google ? "done" : "idle"}
              action={unread ? "Check" : "Connect"}
              disabled={!user.emailVerified || asking || reading}
              onPress={() => (unread ? void connectors.refetch() : void connectGoogle())}
              onAdjust={onAdjust}
            />
          )}
          {services.length > 0 && (
            <SourceRow
              key="icloud"
              mark={<ProviderMark brand="icloud" decorative onLight />}
              title="iCloud"
              detail={icloud ? accountLine(icloud) : named(services)}
              state={icloud ? "done" : "idle"}
              disabled={!user.emailVerified || reading || unread}
              onPress={() => setApple(true)}
              onAdjust={onAdjust}
            />
          )}
          {kept.includes("tasks") && reminders && copy && (
            <SourceRow
              key="reminders"
              mark={<Icon name="views" size={24} color="#4318a0" />}
              title="Reminders"
              detail={remindersLine(copy)}
              state={
                copy.status === "copied"
                  ? "done"
                  : copy.status === "reading" || copy.status === "copying"
                    ? "busy"
                    : "idle"
              }
              action={
                copy.status === "denied"
                  ? "Settings"
                  : copy.status === "failed"
                    ? "Try again"
                    : "Copy"
              }
              onPress={() =>
                copy.status === "denied" ? void Linking.openSettings() : reminders.start()
              }
            />
          )}
          {money && canLinkBank() && <BankRow key="bank" sources={sources} onAdjust={onAdjust} />}
        </Rows>
        {money && (
          <Hint>
            {canLinkBank()
              ? "nohmi never sees your bank password and can’t move money."
              : "Your bank connects in nohmi on your iPhone."}
          </Hint>
        )}
      </Page>
      <Foot onBack={onBack}>
        <SceneButton label="Continue" onPress={onNext} />
      </Foot>
    </>
  );
}

function BankRow({
  sources: { banks },
  onAdjust,
}: {
  sources: Sources;
  onAdjust: (() => void) | undefined;
}) {
  const link = useBankLink();
  const accounts = banks.data ?? [];
  const first = accounts[0];
  return (
    <SourceRow
      mark={<Icon name="finances" size={24} color="#17603f" />}
      title="Your bank"
      detail={
        first
          ? `${first.institution ?? first.name}, ${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}`
          : "Read only, through Plaid"
      }
      state={first ? "done" : "idle"}
      disabled={link.pending}
      onPress={() => void link.start().then(() => banks.refetch())}
      onAdjust={onAdjust}
    />
  );
}

/** iCloud has no sign-in page for other apps, only a password Apple makes for nohmi alone. */
function AppleAccount({
  services,
  user,
  onDone,
}: {
  services: readonly Service[];
  user: User;
  onDone: () => void;
}) {
  const { session } = useAuth();
  const client = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [checked, setChecked] = useState(false);
  const emailInput = useRef<TextInputInstance>(null);
  const passwordInput = useRef<TextInputInstance>(null);
  const parsed = connectICloudInputSchema.safeParse({
    email: email.trim(),
    appSpecificPassword: password,
    calendar: services.includes("calendar"),
    mail: services.includes("mail"),
  });
  const wrong = (field: "email" | "appSpecificPassword") =>
    checked && !parsed.success && parsed.error.issues.some((issue) => issue.path[0] === field);
  const connect = async () => {
    setChecked(true);
    if (!parsed.success) {
      // The first field that is wrong, in the page's order.
      const email = parsed.error.issues.some(({ path }) => path[0] === "email");
      return (email ? emailInput : passwordInput).current?.focus();
    }
    const id = actionToast("Connecting…").loading();
    try {
      await session.api().connectICloud(parsed.data);
      await client.invalidateQueries({ queryKey: setupSourcesKey(user.id) });
      actionToast("iCloud connected").success({ id });
      onDone();
    } catch (error) {
      actionToast("Couldn’t connect iCloud").error({
        id,
        description:
          error instanceof TypeError
            ? plainReason(error)
            : "Check the email and the app-specific password, then try again.",
      });
    }
  };
  return (
    <>
      <Page
        key="apple"
        title="Connect iCloud"
        detail="Apple makes a password only for nohmi, so yours stays yours. You can end it any time at Apple."
        sheetAt={300}
      >
        <SceneField
          ref={emailInput}
          label="Apple Account email"
          placeholder="name@icloud.com"
          value={email}
          error={wrong("email") ? "Enter the email of your Apple Account." : undefined}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="off"
          returnKeyType="next"
          onSubmitEditing={() => passwordInput.current?.focus()}
        />
        <SceneField
          ref={passwordInput}
          label="App-specific password"
          placeholder="xxxx-xxxx-xxxx-xxxx"
          value={password}
          error={
            wrong("appSpecificPassword")
              ? "Enter the app-specific password you created with Apple."
              : undefined
          }
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="go"
          onSubmitEditing={() => void connect()}
        />
        <TextButton label="Create one at Apple" onPress={openAppleAccount} />
        <Hint>Apple calls it an app-specific password. It’s under Sign-In and Security.</Hint>
      </Page>
      <Foot onBack={onDone}>
        <SceneButton label="Connect iCloud" onPress={() => void connect()} />
      </Foot>
    </>
  );
}
