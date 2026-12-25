import type { CalendarAccount } from "@personal-os/api-client";
import { workspaceAccess } from "@personal-os/client-features/navigation";
import {
  type AccountSetupStep,
  type AccountSetupWorkspace,
  type ConnectorAuthorizationOutcome,
  connectICloudInputSchema,
  type UpdateAccountSetupInput,
  type User,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Href, router } from "expo-router";
import { type PropsWithChildren, type ReactNode, useEffect, useRef, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type TextInputInstance,
  View,
} from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Icon, type IconName } from "../../components/icons";
import { Placeholder } from "../../components/placeholder";
import { radius, spacing, useTheme } from "../../theme";
import { AuthField } from "../auth/auth-field";
import { useAuth } from "../auth/context";
import { useBankLink } from "../finances/bank-link";
import { canLinkBank } from "../finances/plaid-link";
import { confirm } from "../tasks/ui";
import { isDesktopHost, openDesktopUrl } from "./desktop-host";
import { shellNavigate } from "./navigate";
import {
  adjacentStep,
  connectionReturn,
  isReplay,
  readSetupReplay,
  setupExit,
  setupSteps,
  shownStep,
  withoutConnectionReturn,
  writeSetupReplay,
} from "./setup-steps";

const workspaceOptions: {
  value: AccountSetupWorkspace;
  label: string;
  description: string;
  icon: IconName;
}[] = [
  {
    value: "calendar",
    label: "Calendar",
    description: "See commitments across every calendar.",
    icon: "calendar",
  },
  {
    value: "tasks",
    label: "Tasks",
    description: "Capture and plan locally from the start.",
    icon: "tasks",
  },
  {
    value: "mail",
    label: "Mail",
    description: "Bring the conversations that need attention together.",
    icon: "mail",
  },
  {
    value: "finances",
    label: "Finances",
    description: "Track accounts, spending, and decisions.",
    icon: "finances",
  },
];
const workspaceLabel = (workspace: AccountSetupWorkspace) =>
  workspaceOptions.find((option) => option.value === workspace)?.label ?? workspace;

/** Opens a provider's authorization page: this tab in a browser, the system browser on a Mac. */
export function openProviderAuthorization(url: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password)
    throw new Error("The authorization address is invalid.");
  if (isDesktopHost()) return openDesktopUrl(url);
  window.location.assign(url);
}

const providerName = (provider: ConnectorAuthorizationOutcome["provider"]) =>
  provider === "google" ? "Google" : provider === "x" ? "X" : "Account provider";

/** The confirmed result of a connector callback, as one toast's title and description. */
export function connectionOutcome(outcome: ConnectorAuthorizationOutcome): {
  connected: boolean;
  title: string;
  description: string;
} {
  const provider = providerName(outcome.provider);
  switch (outcome.status) {
    case "connected":
      return {
        connected: true,
        title: `${provider} connected`,
        description: "nohmi will keep this account up to date automatically.",
      };
    case "cancelled":
      return {
        connected: false,
        title: "Connection cancelled",
        description: "Nothing changed. Try again whenever you’re ready.",
      };
    case "expired":
      return {
        connected: false,
        title: "Connection link expired",
        description: "For your security, connection links expire. Start again to continue.",
      };
    case "permission_incomplete":
      return {
        connected: false,
        title: "Google needs permission",
        description:
          "Calendar and Mail need the permissions shown by Google. Start again and allow each selected service.",
      };
    case "failed":
      return {
        connected: false,
        title: `${provider} couldn’t connect`,
        description: outcome.retryable
          ? "The provider was temporarily unavailable. Your existing connection was not changed."
          : "Your existing connection was not changed. Start again to finish securely.",
      };
    default:
      return {
        connected: false,
        title: "Restart the connection",
        description: "This is taking longer than expected. Start again to finish securely.",
      };
  }
}

/** Whether a step's account read has loaded, is loading, or failed. */
type ReadState = "loading" | "failed" | "loaded";
const readState = (query: { data: unknown; isError: boolean }): ReadState =>
  query.data !== undefined ? "loaded" : query.isError ? "failed" : "loading";

/**
 * A failed account read: one Sonner error with a Retry that re-reads only that list. Each new
 * failure shows it again, and it goes away once the read succeeds or the step is left.
 */
function useReadRetry(
  query: { isError: boolean; errorUpdateCount: number; refetch: () => Promise<unknown> },
  id: string,
  title: string,
) {
  const refetch = useRef(query.refetch);
  refetch.current = query.refetch;
  const { isError, errorUpdateCount } = query;
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new failure shows the toast again.
  useEffect(() => {
    if (!isError) return;
    actionToast(title).error({
      id,
      description: "Check your connection, then retry.",
      duration: Number.POSITIVE_INFINITY,
      action: { label: "Retry", onClick: () => void refetch.current() },
    });
    return () => void dismissToast(id);
  }, [isError, errorUpdateCount, id, title]);
}

const pendingLimitMs = 30_000;
const pollMs = 1_000;

/**
 * The connector callback's return to `/setup` (D-12): one Sonner toast follows the attempt from
 * "confirming" to the outcome the server confirmed, then the address drops the callback's
 * parameters so a reload never repeats it. A pending attempt is re-read each second; after thirty
 * seconds, however long a request takes, the toast settles and later answers are ignored.
 */
function useConnectionReturn(
  search: string,
  onConnected: () => void,
  wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const { session } = useAuth();
  const handled = useRef(false);
  // The callback of the latest render, for an outcome that arrives after re-renders.
  const connected = useRef(onConnected);
  connected.current = onConnected;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the entry's callback result, once.
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const back = connectionReturn(search);
    const clean = withoutConnectionReturn(search);
    if (clean !== `/setup${search}`) router.replace(clean as Href);
    if (!back) return;
    if (back.kind === "restart") {
      actionToast("Restart the connection").error(
        "That connection link is no longer available. Start a new connection to continue.",
      );
      return;
    }
    let live = true;
    let settled = false;
    const id = actionToast("Confirming your connection…").loading(
      "Checking the secure result with nohmi.",
    );
    /** Settles the toast once; whatever arrives afterwards (a late answer) is ignored. */
    const settle = (show: () => void) => {
      if (settled || !live) return false;
      settled = true;
      clearTimeout(deadline);
      show();
      return true;
    };
    // The limit runs on its own clock, so a request that never answers cannot hold the toast.
    const deadline = setTimeout(
      () =>
        settle(() =>
          actionToast("Restart the connection").error({
            id,
            description: "This is taking longer than expected. Start the connection again.",
          }),
        ),
      pendingLimitMs,
    );
    void (async () => {
      try {
        let outcome = await session.api().getConnectorAuthorizationAttempt(back.id);
        while (!settled && live && outcome.status === "pending") {
          await wait(pollMs);
          if (settled || !live) return;
          outcome = await session.api().getConnectorAuthorizationAttempt(back.id);
        }
        const view = connectionOutcome(outcome);
        settle(() => {
          if (view.connected) {
            actionToast(view.title).success({ id, description: view.description });
            connected.current();
          } else actionToast(view.title).error({ id, description: view.description });
        });
      } catch {
        settle(() =>
          actionToast("Restart the connection").error({
            id,
            description:
              "nohmi couldn’t confirm that connection. Start again; your existing account was not changed.",
          }),
        );
      }
    })();
    return () => {
      // Leaving setup mid-check must not strand the loading toast.
      if (!settled) dismissToast(id);
      live = false;
      clearTimeout(deadline);
    };
  }, []);
}

/**
 * First-time account setup drawn by the Expo shell (the web `SetupPage`, NOH-156): choose the
 * workspaces, verify the email when Calendar or Mail needs it, connect Google, Apple and banks,
 * then open the account's home. Progress is saved on the server at each step, so a reload or a provider's
 * callback resumes where it left off. From Settings (`?replay=1`) a finished account replays it
 * and only its workspace choice is saved. Feedback is Sonner; a successful save is silent.
 */
export function AccountSetupScreen({ user, search }: { user: User; search: string }) {
  const { session } = useAuth();
  const client = useQueryClient();
  const access = workspaceAccess(user);
  const choose = access.full;
  const [replaying] = useState(() => isReplay(user, search));
  const [replayStep, setReplayStep] = useState<AccountSetupStep>(() => {
    const saved = readSetupReplay(user.id);
    return new URLSearchParams(search).get("replay") !== "1" &&
      saved &&
      setupSteps(user.setup.selectedWorkspaces, false, choose).includes(saved)
      ? saved
      : "welcome";
  });
  useEffect(() => {
    if (replaying) writeSetupReplay(user.id, replayStep);
  }, [replaying, replayStep, user.id]);
  const [selected, setSelected] = useState<AccountSetupWorkspace[]>(
    user.setup.selectedWorkspaces.filter(access.includes),
  );
  const [pending, setPending] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const providers = selected.includes("calendar") || selected.includes("mail");
  const saved = replaying ? replayStep : user.setup.currentStep;
  // An older app can save a step for a workspace this account does not have.
  const reachable = choose || setupSteps(selected, false, false).includes(saved);
  const step = shownStep(reachable ? saved : "welcome", selected, user.emailVerified);
  const steps = setupSteps(selected, user.emailVerified, choose);
  const connectors = useQuery({
    queryKey: ["setup", user.id, "connectors"],
    enabled: providers && ["google", "icloud", "ready"].includes(step),
    queryFn: () => session.api().listConnectors(),
  });
  const finances = useQuery({
    queryKey: ["setup", user.id, "finance-accounts"],
    enabled: selected.includes("finances") && ["finances", "ready"].includes(step),
    queryFn: async () => (await session.api().getFinanceOverview()).accounts,
  });
  useReadRetry(connectors, "setup-connectors-read", "Couldn’t load connected accounts");
  useReadRetry(finances, "setup-finance-read", "Couldn’t load financial institutions");
  useConnectionReturn(
    search,
    () => void client.invalidateQueries({ queryKey: ["setup", user.id, "connectors"] }),
  );

  // Leave only once the saved account says setup is over, or the shell would send it back.
  const finished = user.setup.status === "complete" || user.setup.status === "dismissed";
  useEffect(() => {
    if (!leaving || !finished) return;
    if (replaying) writeSetupReplay(user.id, null);
    shellNavigate(leaving, { replace: true });
  }, [leaving, finished, replaying, user.id]);

  const save = async (input: UpdateAccountSetupInput) => {
    setPending(true);
    const epoch = session.epoch();
    try {
      // A save that lands after the account changed is not this account's progress.
      return session.acceptUserUpdate(await session.api().updateAccountSetup(input), epoch);
    } catch {
      actionToast("Couldn’t save setup").error("Check your connection and try again.");
      return false;
    } finally {
      setPending(false);
    }
  };
  const progress = async (next: AccountSetupStep, workspaces = selected) => {
    if (replaying) {
      if (await save({ action: "preferences", selectedWorkspaces: workspaces }))
        setReplayStep(next);
    } else await save({ action: "progress", currentStep: next, selectedWorkspaces: workspaces });
  };
  const leave = async (destination?: string) => {
    const target = setupExit(replaying, destination, access);
    const saved = replaying
      ? await save({ action: "preferences", selectedWorkspaces: selected })
      : await save({ action: destination === undefined ? "dismiss" : "complete" });
    if (saved) setLeaving(target);
  };
  const exit = () => {
    if (replaying) {
      writeSetupReplay(user.id, null);
      shellNavigate(setupExit(true, undefined, access), { replace: true });
    } else void leave();
  };
  const checkVerification = async () => {
    setPending(true);
    const epoch = session.epoch();
    const id = actionToast("Checking your email…").loading();
    try {
      const me = await session.api().getMe();
      session.acceptUserUpdate(me, epoch);
      if (me.emailVerified) {
        actionToast("Email verified").success({ id });
        setPending(false);
        await progress("google");
      } else
        actionToast("Still waiting for verification").error({
          id,
          description: "Open the link in your inbox, then check again.",
        });
    } catch {
      actionToast("Couldn’t check your email").error({
        id,
        description: "Check your connection and try again.",
        duration: Number.POSITIVE_INFINITY,
      });
    } finally {
      setPending(false);
    }
  };
  const google = (connectors.data ?? []).filter((account) => account.provider === "google");
  const icloud = (connectors.data ?? []).filter((account) => account.provider === "icloud");
  const financeAccounts = finances.data ?? [];
  /** Continue past a provider step, asking first when nothing was connected there. */
  const continuePast = (count: number, question: string) => {
    const next = adjacentStep(step, selected, true, 1, choose);
    if (count > 0) return void progress(next);
    confirm(question, "You can connect one later in Settings.", () => void progress(next));
  };
  const back =
    step === "welcome"
      ? undefined
      : () => void progress(adjacentStep(step, selected, user.emailVerified, -1, choose));
  const forward =
    step === "ready"
      ? undefined
      : () => {
          if (step === "verify_email") return void checkVerification();
          if (step === "google")
            return continuePast(
              google.length,
              "You haven’t added a Google account. Continue without one?",
            );
          if (step === "icloud")
            return continuePast(
              icloud.length,
              "You haven’t added an Apple account. Continue without one?",
            );
          if (step === "finances")
            return continuePast(
              financeAccounts.length,
              "You haven’t added a financial institution. Continue without one?",
            );
          void progress(adjacentStep(step, selected, user.emailVerified, 1, choose));
        };
  return (
    <SetupFrame
      current={Math.max(0, steps.indexOf(step)) + 1}
      total={steps.length}
      pending={pending || leaving !== null}
      exit={exit}
      back={back}
      forward={forward}
      continueDisabled={
        (step === "workspaces" && selected.length === 0) ||
        // Until a provider step's accounts load, Continue cannot claim nothing was connected.
        ((step === "google" || step === "icloud") && connectors.data === undefined) ||
        (step === "finances" && finances.data === undefined)
      }
    >
      {step === "welcome" ? (
        <StepHeading
          title={`Hi, ${user.displayName.trim().split(/\s+/)[0] || "there"}.`}
          description="Let’s connect the parts of your life you want in one place."
        >
          <Item title="You choose the sources">
            Connect only the accounts and services you want.
          </Item>
          <Item title="You stay in control">No agent gets access during setup.</Item>
        </StepHeading>
      ) : null}
      {step === "workspaces" ? (
        <StepHeading
          title="What should nohmi help with?"
          description="You can always add more later."
        >
          {workspaceOptions.map((option) => (
            <Choice
              key={option.value}
              label={option.label}
              description={option.description}
              icon={option.icon}
              checked={selected.includes(option.value)}
              onToggle={(checked) =>
                setSelected((current) =>
                  checked
                    ? workspaceOptions
                        .map((item) => item.value)
                        .filter((value) => value === option.value || current.includes(value))
                    : current.filter((value) => value !== option.value),
                )
              }
            />
          ))}
        </StepHeading>
      ) : null}
      {step === "verify_email" ? <VerifyEmailStep email={user.email} /> : null}
      {step === "google" ? (
        <GoogleStep accounts={google} workspaces={selected} state={readState(connectors)} />
      ) : null}
      {step === "icloud" ? (
        <ICloudStep
          accounts={icloud}
          workspaces={selected}
          state={readState(connectors)}
          refresh={() => client.invalidateQueries({ queryKey: ["setup", user.id, "connectors"] })}
        />
      ) : null}
      {step === "finances" ? (
        <FinancesStep
          accounts={financeAccounts.map((account) => ({
            id: account.id,
            label: account.name,
            detail: account.institution ?? "",
          }))}
          state={readState(finances)}
          refresh={() =>
            client.invalidateQueries({ queryKey: ["setup", user.id, "finance-accounts"] })
          }
        />
      ) : null}
      {step === "ready" ? (
        <StepHeading
          title="Your workspace is ready."
          description="Start using nohmi now. Connections and setup stay available in Settings."
        >
          <Item title="Workspaces">
            {selected.map(workspaceLabel).join(", ") || "Local workspace"}
          </Item>
          <Item title="Connected sources">
            {(() => {
              const count = (connectors.data?.length ?? 0) + financeAccounts.length;
              return count
                ? `${count} account${count === 1 ? "" : "s"} connected`
                : "None yet—you can connect them later";
            })()}
          </Item>
          <Item title="Connected agents">
            Ready when you connect nohmi from an MCP-compatible agent host.
          </Item>
          <Button
            label={access.full ? "Open today" : "Open Finances"}
            disabled={pending || leaving !== null}
            onPress={() => void leave(access.home)}
          />
          <Button
            label="Connect an agent"
            secondary
            disabled={pending || leaving !== null}
            onPress={() => void leave("/settings?page=connections&subpage=agent-connections")}
          />
        </StepHeading>
      ) : null}
    </SetupFrame>
  );
}

function SetupFrame({
  current,
  total,
  pending,
  exit,
  back,
  forward,
  continueDisabled,
  children,
}: PropsWithChildren<{
  current: number;
  total: number;
  pending: boolean;
  exit: () => void;
  back: (() => void) | undefined;
  forward: (() => void) | undefined;
  continueDisabled: boolean;
}>) {
  const t = useTheme();
  return (
    <View style={[styles.shell, { backgroundColor: t.canvas }]}>
      <View style={styles.header}>
        <View
          accessibilityRole="progressbar"
          accessibilityLabel="Setup progress"
          accessibilityValue={{ min: 1, max: total, now: current }}
          style={[styles.track, { backgroundColor: t.line }]}
        >
          <View
            style={[styles.fill, { backgroundColor: t.ink, width: `${(current / total) * 100}%` }]}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Exit setup"
          disabled={pending}
          onPress={exit}
          style={styles.exit}
        >
          <Text style={{ color: t.secondary }}>Exit setup</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.stage}>
        <View style={styles.column}>{children}</View>
      </ScrollView>
      {back || forward ? (
        <View role="navigation" aria-label="Setup navigation" style={styles.navigation}>
          {back ? <Button label="Back" secondary disabled={pending} onPress={back} /> : <View />}
          {forward ? (
            <Button label="Continue" disabled={pending || continueDisabled} onPress={forward} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function StepHeading({
  title,
  description,
  children,
}: PropsWithChildren<{ title: string; description: ReactNode }>) {
  const t = useTheme();
  return (
    <View style={styles.step}>
      <Text accessibilityRole="header" style={[styles.title, { color: t.ink }]}>
        {title}
      </Text>
      <Text style={[styles.description, { color: t.secondary }]}>{description}</Text>
      {children}
    </View>
  );
}

function Item({ title, children }: PropsWithChildren<{ title: string }>) {
  const t = useTheme();
  return (
    <View style={[styles.item, { backgroundColor: t.surface }]}>
      <Text style={[styles.itemTitle, { color: t.ink }]}>{title}</Text>
      <Text style={{ color: t.secondary }}>{children}</Text>
    </View>
  );
}

function Choice({
  label,
  description,
  icon,
  checked,
  onToggle,
}: {
  label: string;
  description: string;
  icon?: IconName;
  checked: boolean;
  onToggle: (checked: boolean) => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityHint={description}
      // React Native Web renders `aria-checked`, not `accessibilityState`.
      aria-checked={checked}
      onPress={() => onToggle(!checked)}
      style={[
        styles.item,
        styles.choice,
        { backgroundColor: t.surface, borderColor: checked ? t.ink : "transparent" },
      ]}
    >
      {icon ? <Icon name={icon} color={t.ink} /> : null}
      <View style={{ flex: 1, gap: spacing.xs }}>
        <Text style={[styles.itemTitle, { color: t.ink }]}>{label}</Text>
        <Text style={{ color: t.secondary }}>{description}</Text>
      </View>
      {checked ? <Icon name="check" color={t.ink} /> : null}
    </Pressable>
  );
}

function Button({
  label,
  onPress,
  disabled = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        { backgroundColor: secondary ? t.surface : t.ink, opacity: disabled ? 0.5 : 1 },
      ]}
    >
      <Text style={[styles.buttonLabel, { color: secondary ? t.ink : t.canvas }]}>{label}</Text>
    </Pressable>
  );
}

function AccountList({
  accounts,
  state,
  empty,
}: {
  accounts: { id: string; label: string; detail: string }[];
  state: ReadState;
  empty: string;
}) {
  const t = useTheme();
  if (state === "loading") return <Placeholder label="Loading accounts" />;
  // A failed read is reported by its Retry toast; it never reads as "nothing connected".
  if (state === "failed") return null;
  if (!accounts.length) return <Text style={{ color: t.secondary }}>{empty}</Text>;
  return (
    <View style={{ gap: spacing.sm }}>
      {accounts.map((account) => (
        <Item key={account.id} title={account.label}>
          {account.detail}
        </Item>
      ))}
    </View>
  );
}

const connectorRows = (accounts: CalendarAccount[]) =>
  accounts.map((account) => ({
    id: account.id,
    label: account.email ?? account.label,
    detail:
      [account.calendarEnabled ? "Calendar" : null, account.mailEnabled ? "Mail" : null]
        .filter(Boolean)
        .join(" · ") || "Connected",
  }));

function ServiceChoices({
  calendar,
  mail,
  setCalendar,
  setMail,
}: {
  calendar: boolean;
  mail: boolean;
  setCalendar: (value: boolean) => void;
  setMail: (value: boolean) => void;
}) {
  return (
    <View role="group" aria-label="Services to connect" style={{ gap: spacing.sm }}>
      <Choice
        label="Calendar"
        description="Read and edit the calendars you select."
        icon="calendar"
        checked={calendar}
        onToggle={setCalendar}
      />
      <Choice
        label="Mail"
        description="Read, organize, draft, and send mail."
        icon="mail"
        checked={mail}
        onToggle={setMail}
      />
    </View>
  );
}

function VerifyEmailStep({ email }: { email: string }) {
  const { session } = useAuth();
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    setBusy(true);
    const id = actionToast("Sending another email…").loading();
    try {
      await session.api().resendEmailVerification();
      actionToast("Email sent").success({ id, description: `Open the link sent to ${email}.` });
    } catch {
      actionToast("Couldn’t send the email").error({
        id,
        description: "Check your connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <StepHeading title="Verify your email" description={`Open the link sent to ${email}.`}>
      <Item title="Check your inbox">
        Verify this address before connecting Google or Apple accounts.
      </Item>
      <Button label="Send another email" secondary disabled={busy} onPress={() => void resend()} />
    </StepHeading>
  );
}

function GoogleStep({
  accounts,
  workspaces,
  state,
}: {
  accounts: CalendarAccount[];
  workspaces: AccountSetupWorkspace[];
  state: ReadState;
}) {
  const { session } = useAuth();
  const [calendar, setCalendar] = useState(workspaces.includes("calendar"));
  const [mail, setMail] = useState(workspaces.includes("mail"));
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    const id = actionToast("Opening Google…").loading();
    try {
      const url = await session.api().getGoogleAuthorizationUrl({
        returnTo: "/setup",
        services: [
          ...(calendar ? (["calendar"] as const) : []),
          ...(mail ? (["mail"] as const) : []),
        ],
      });
      await openProviderAuthorization(url);
      actionToast("Finish in Google").message({
        id,
        description: "nohmi confirms the connection when Google sends you back.",
      });
    } catch {
      actionToast("Couldn’t open Google").error({
        id,
        description: "Check your connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <StepHeading
      title="Connect your Google accounts"
      description="Choose what each account contributes. Add as many as you use."
    >
      <AccountList
        accounts={connectorRows(accounts)}
        state={state}
        empty="No Google accounts connected"
      />
      <ServiceChoices calendar={calendar} mail={mail} setCalendar={setCalendar} setMail={setMail} />
      <Button
        label={accounts.length ? "Add another Google account" : "Connect Google"}
        disabled={busy || (!calendar && !mail)}
        onPress={() => void connect()}
      />
    </StepHeading>
  );
}

function ICloudStep({
  accounts,
  workspaces,
  state,
  refresh,
}: {
  accounts: CalendarAccount[];
  workspaces: AccountSetupWorkspace[];
  state: ReadState;
  refresh: () => Promise<unknown>;
}) {
  const t = useTheme();
  const { session } = useAuth();
  const [calendar, setCalendar] = useState(workspaces.includes("calendar"));
  const [mail, setMail] = useState(workspaces.includes("mail"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const emailInput = useRef<TextInputInstance>(null);
  const passwordInput = useRef<TextInputInstance>(null);
  const parsed = connectICloudInputSchema.safeParse({
    appSpecificPassword: password,
    calendar,
    email: email.trim(),
    mail,
  });
  const issue = (field: "email" | "appSpecificPassword") =>
    parsed.success ? undefined : parsed.error.issues.find((item) => item.path[0] === field);
  const emailError =
    checked && issue("email") ? "Enter the email of your Apple Account." : undefined;
  const passwordError =
    checked && issue("appSpecificPassword")
      ? "Enter the app-specific password you created with Apple."
      : undefined;
  const connect = async () => {
    if (busy) return;
    setChecked(true);
    if (!parsed.success) {
      if (issue("email")) return emailInput.current?.focus();
      return passwordInput.current?.focus();
    }
    setBusy(true);
    const id = actionToast("Connecting Apple…").loading();
    try {
      await session.api().connectICloud(parsed.data);
      actionToast("Apple account connected").success({ id });
      setEmail("");
      setPassword("");
      setChecked(false);
      await refresh();
    } catch {
      actionToast("Couldn’t connect Apple").error({
        id,
        description: "Check the email and app-specific password, then try again.",
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <StepHeading
      title="Connect your Apple accounts"
      description="Use an app-specific password for Calendar, Mail, or both."
    >
      <AccountList
        accounts={connectorRows(accounts)}
        state={state}
        empty="No Apple accounts connected"
      />
      <AuthField
        ref={emailInput}
        label="Apple Account email"
        error={emailError}
        value={email}
        onChangeText={setEmail}
        editable={!busy}
        placeholder="name@icloud.com"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="off"
        returnKeyType="next"
        onSubmitEditing={() => passwordInput.current?.focus()}
      />
      <AuthField
        ref={passwordInput}
        label="App-specific password"
        error={passwordError}
        value={password}
        onChangeText={setPassword}
        editable={!busy}
        placeholder="xxxx-xxxx-xxxx-xxxx"
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        returnKeyType="go"
        onSubmitEditing={() => void connect()}
      />
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Create one with Apple"
        onPress={() => {
          const url = "https://account.apple.com/account/manage";
          void (isDesktopHost() ? openDesktopUrl(url) : Linking.openURL(url)).catch(() =>
            actionToast("Open page").error("Couldn’t open the page in your browser. Try again."),
          );
        }}
      >
        <Text style={{ color: t.secondary }}>Create one with Apple</Text>
      </Pressable>
      <ServiceChoices calendar={calendar} mail={mail} setCalendar={setCalendar} setMail={setMail} />
      <Button
        label={accounts.length ? "Add another Apple account" : "Connect Apple"}
        disabled={busy || (!calendar && !mail)}
        onPress={() => void connect()}
      />
    </StepHeading>
  );
}

function FinancesStep({
  accounts,
  state,
  refresh,
}: {
  accounts: { id: string; label: string; detail: string }[];
  state: ReadState;
  refresh: () => Promise<unknown>;
}) {
  return (
    <StepHeading
      title="Connect the accounts you track"
      description="Plaid provides read-only account and transaction data."
    >
      <AccountList accounts={accounts} state={state} empty="No financial institutions connected" />
      {canLinkBank() ? (
        <ConnectBankButton refresh={refresh} />
      ) : (
        <Item title="Connect a bank later">
          Bank connections aren’t available on this screen yet. Continue, then connect a bank from
          Finances.
        </Item>
      )}
    </StepHeading>
  );
}

function ConnectBankButton({ refresh }: { refresh: () => Promise<unknown> }) {
  const link = useBankLink();
  const started = useRef(false);
  useEffect(() => {
    // The link reports its own outcome; refresh the list once an attempt settles.
    if (started.current && !link.pending) void refresh();
    started.current = link.pending;
  }, [link.pending, refresh]);
  return (
    <Button label="Connect with Plaid" disabled={link.pending} onPress={() => void link.start()} />
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
  },
  track: { flex: 1, height: 4, borderRadius: radius.pill, overflow: "hidden" },
  fill: { height: "100%" },
  exit: { paddingVertical: spacing.sm },
  stage: { flexGrow: 1, padding: spacing.xl, justifyContent: "center" },
  column: { width: "100%", maxWidth: 560, alignSelf: "center" },
  step: { gap: spacing.md },
  title: { fontSize: 28, fontWeight: "700" },
  description: { fontSize: 17, marginBottom: spacing.sm },
  item: { borderRadius: radius.menu, padding: spacing.lg, gap: spacing.xs },
  itemTitle: { fontSize: 17, fontWeight: "600" },
  choice: { flexDirection: "row", alignItems: "center", gap: spacing.md, borderWidth: 2 },
  button: {
    minHeight: 50,
    // Shared buttons use pill radii (docs/design/system.md).
    borderRadius: radius.pill,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: spacing.xl,
  },
  buttonLabel: { fontWeight: "600", fontSize: 17 },
  navigation: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: spacing.xl,
  },
});
