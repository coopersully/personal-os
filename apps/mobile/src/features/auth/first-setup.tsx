import type { AccountSetupStep, AccountSetupWorkspace, User } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { Redirect, router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, Share, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { rowTone } from "../../components/forms/row-look";
import { Icon } from "../../components/icons";
import { RowPressable } from "../../components/row-pressable";
import { plainReason } from "../../lib/plain-reason";
import { useWorkspaceAccess } from "../../navigation/access";
import { useTheme, withAlpha } from "../../theme";
import { useBankLink } from "../finances/bank-link";
import { canLinkBank } from "../finances/plaid-link";
import { useAuth } from "./context";
import { setupDue } from "./first-setup-due";
import { leaveSetup } from "./first-setup-memory";
import { FootButton } from "./setup-buttons";
import { SetupPage, SetupRow, SetupRows } from "./setup-page";

type Page = "workspaces" | "connect" | "agent";
/** The browser saves finer steps than the phone shows, and either can carry on for the other. */
export const setupPage = (step: AccountSetupStep): Page =>
  step === "welcome" || step === "workspaces"
    ? "workspaces"
    : step === "ready"
      ? "agent"
      : "connect";

/**
 * First setup on iPhone: what to look after, what to connect, and an agent. Progress is saved to
 * the account after each page, so closing nohmi resumes here. No page waits for that save, so a
 * failed one never keeps the person in setup. It ends at "You’re set up".
 */
export function FirstSetupScreen() {
  const { state } = useAuth();
  const full = useWorkspaceAccess().full;
  const [due] = useState(() => full && setupDue(state.user));
  if (!due || !state.user) return <Redirect href="/" />;
  return <FirstSetup key={state.user.id} user={state.user} />;
}

function FirstSetup({ user }: { user: User }) {
  const { session } = useAuth();
  const [page, setPage] = useState<Page>(() => setupPage(user.setup.currentStep));
  const [selected, setSelected] = useState<readonly AccountSetupWorkspace[]>(
    user.setup.selectedWorkspaces.length
      ? user.setup.selectedWorkspaces
      : ["mail", "tasks", "calendar"],
  );
  // The account hears about each page in order, but no page waits for it: a save that fails is
  // made up for by the next one, and by the next launch once the person has left.
  const saves = useRef(Promise.resolve());
  const unsaved = useRef(false);
  const advance = (currentStep: AccountSetupStep, next: Page) => {
    const epoch = session.epoch();
    saves.current = saves.current.then(async () => {
      unsaved.current = true;
      try {
        const saved = await session.api().updateAccountSetup({
          action: "progress",
          currentStep,
          selectedWorkspaces: [...selected],
        });
        unsaved.current = false;
        session.acceptUserUpdate(saved, epoch);
      } catch {
        // Kept in `unsaved`.
      }
    });
    setPage(next);
  };
  const left = useRef(false);
  const leave = (action: "dismiss" | "complete") => {
    if (left.current) return;
    left.current = true;
    // On the phone at once, so closing nohmi while a save hangs does not bring setup back.
    void leaveSetup(session, user.id, action, async () => {
      await saves.current;
      return action === "complete" && unsaved.current ? [...selected] : undefined;
    });
    router.replace(action === "complete" ? "/today-set-up" : "/");
  };
  if (page === "workspaces")
    return (
      <PickWorkspaces
        selected={selected}
        onToggle={(workspace) =>
          setSelected((now) =>
            now.includes(workspace)
              ? now.filter((item) => item !== workspace)
              : [...now, workspace],
          )
        }
        onSkip={() => leave("dismiss")}
        onNext={() => advance("google", "connect")}
      />
    );
  if (page === "connect")
    return (
      <Connect
        user={user}
        selected={selected}
        onBack={() => setPage("workspaces")}
        onNext={() => advance("ready", "agent")}
      />
    );
  return <AddAgent onBack={() => setPage("connect")} onNext={() => leave("complete")} />;
}

const cards: {
  workspace: AccountSetupWorkspace;
  label: string;
  detail: string;
  sky: [string, string];
}[] = [
  { workspace: "mail", label: "Mail", detail: "Who needs a reply", sky: ["#8a0541", "#d4386f"] },
  {
    workspace: "tasks",
    label: "Tasks",
    detail: "To-dos, habits and goals",
    sky: ["#2b1069", "#6a35cf"],
  },
  {
    workspace: "calendar",
    label: "Calendar",
    detail: "Every calendar, once",
    sky: ["#08214f", "#2c67b8"],
  },
  {
    workspace: "finances",
    label: "Finances",
    detail: "Am I okay this week?",
    sky: ["#0c3626", "#23784f"],
  },
];

function PickWorkspaces({
  selected,
  onToggle,
  onSkip,
  onNext,
}: {
  selected: readonly AccountSetupWorkspace[];
  onToggle: (workspace: AccountSetupWorkspace) => void;
  onSkip: () => void;
  onNext: () => void;
}) {
  const t = useTheme();
  return (
    <SetupPage
      title="What should nohmi look after?"
      detail="Pick any. Each works on its own."
      foot={
        <>
          <FootButton label="Skip" onPress={onSkip} />
          <FootButton primary label="Continue" disabled={!selected.length} onPress={onNext} />
        </>
      }
    >
      {cards.map(({ workspace, label, detail, sky }) => {
        const on = selected.includes(workspace);
        const ink = on ? t.white : t.ink;
        return (
          <RowPressable
            key={workspace}
            accessibilityRole="checkbox"
            accessibilityLabel={`${label}. ${detail}`}
            accessibilityState={{ checked: on }}
            onPress={() => onToggle(workspace)}
            style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
          >
            <LinearGradient
              colors={on ? sky : [t.surface, t.surface]}
              start={{ x: 0, y: 0.2 }}
              end={{ x: 1, y: 0.8 }}
              style={{
                minHeight: 88,
                borderRadius: 24,
                flexDirection: "row",
                alignItems: "center",
                gap: 14,
                paddingHorizontal: 18,
                paddingVertical: 12,
              }}
            >
              <Icon name={workspace} size={26} color={ink} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: ink, fontSize: 20, fontWeight: "700" }}>{label}</Text>
                <Text style={{ color: ink, fontSize: 15, lineHeight: 20 }}>{detail}</Text>
              </View>
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  ...(on
                    ? { backgroundColor: t.white }
                    : { borderWidth: 2, borderColor: withAlpha(t.ink, 0.2) }),
                }}
              >
                {on && <Icon name="save" size={16} color="#202024" />}
              </View>
            </LinearGradient>
          </RowPressable>
        );
      })}
    </SetupPage>
  );
}

const day = 86_400_000;

function Connect({
  user,
  selected,
  onBack,
  onNext,
}: {
  user: User;
  selected: readonly AccountSetupWorkspace[];
  onBack: () => void;
  onNext: () => void;
}) {
  const t = useTheme();
  const { session } = useAuth();
  const services = (["mail", "calendar"] as const).filter((item) => selected.includes(item));
  const calendar = selected.includes("calendar");
  const money = selected.includes("finances");
  const accounts = useQuery({
    queryKey: ["setup", user.id, "connectors"],
    queryFn: () => session.api().listConnectors(),
    enabled: services.length > 0,
  });
  const banks = useQuery({
    queryKey: ["finances", user.id, "setup-accounts"],
    queryFn: async () => (await session.api().getFinanceOverview()).accounts,
    enabled: money,
  });
  const google = accounts.data?.some((account) => account.provider === "google") ?? false;
  const icloud = accounts.data?.some((account) => account.provider === "icloud") ?? false;
  const calendars = accounts.data?.some((account) => account.calendarEnabled) ?? false;
  const copies = useQuery({
    queryKey: ["setup", user.id, "copies"],
    queryFn: async () => {
      const from = new Date();
      const found = await session.api().listEventCopies({
        from: from.toISOString(),
        to: new Date(from.getTime() + 30 * day).toISOString(),
      });
      return found.reduce((total, event) => total + event.copies.length, 0);
    },
    enabled: calendar && calendars,
  });
  // Google is approved in the browser and iCloud on its own page, so coming back reads again.
  const reread = useRef<() => void>(() => {});
  reread.current = () => {
    if (services.length) void accounts.refetch();
    if (calendar && calendars) void copies.refetch();
  };
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => {
      if (next === "active") reread.current();
    });
    return () => listener.remove();
  }, []);
  const [opening, setOpening] = useState(false);
  const connectGoogle = async () => {
    if (opening) return;
    setOpening(true);
    const id = actionToast("Opening Google…").loading();
    try {
      const url = await session
        .api()
        .getGoogleAuthorizationUrl({ returnTo: "/settings?section=connections", services });
      if (new URL(url).protocol !== "https:")
        throw new Error("The authorization address is invalid.");
      await Linking.openURL(url);
      // Opening the browser is all that is known here; the row turns once the account is there.
      actionToast("Finish in your browser").message({
        id,
        description: "If it asks, tap Open nohmi to connect it.",
      });
    } catch (error) {
      actionToast("Couldn’t open Google").error({ id, description: plainReason(error) });
    } finally {
      setOpening(false);
    }
  };
  const verify = async () => {
    const id = actionToast("Checking your email…").loading();
    const epoch = session.epoch();
    try {
      const me = await session.api().getMe();
      session.acceptUserUpdate(me, epoch);
      if (me.emailVerified) return void actionToast("Email verified").success({ id });
      await session.api().resendEmailVerification();
      actionToast("Not verified yet").message({
        id,
        description: `We sent another link to ${me.email}.`,
      });
    } catch (error) {
      actionToast("Couldn’t check your email").error({ id, description: plainReason(error) });
    }
  };
  const verified = user.emailVerified;
  const unread = accounts.isError ? "Try again" : accounts.isPending ? "Checking" : null;
  return (
    <SetupPage
      title="Connect what you use"
      onBack={onBack}
      foot={
        <>
          <FootButton label="Later" onPress={onNext} />
          <FootButton primary label="Continue" onPress={onNext} />
        </>
      }
    >
      <SetupRows>
        {services.length > 0 && !verified && (
          <SetupRow
            key="verify"
            icon="mail"
            color={rowTone.gray}
            title="Verify your email"
            detail="Open the link we sent you first"
            value="Check"
            onPress={() => void verify()}
          />
        )}
        {services.length > 0 && (
          <SetupRow
            key="google"
            icon="mail"
            color={t.mail}
            title="Google"
            detail={
              services.length === 2
                ? "Mail and Calendar"
                : services[0] === "mail"
                  ? "Mail"
                  : "Calendar"
            }
            connected={google}
            value={unread ?? "Connect"}
            disabled={!verified || opening || accounts.isPending}
            onPress={() => (accounts.isError ? void accounts.refetch() : void connectGoogle())}
          />
        )}
        {calendar && (
          <SetupRow
            key="icloud"
            icon="calendar"
            color={t.calendar}
            title="iCloud Calendar"
            connected={icloud}
            value="Connect"
            disabled={!verified}
            onPress={() => router.push("/settings/connections")}
          />
        )}
        {money && <BankRow key="bank" connected={!!banks.data?.length} />}
        {!services.length && !money && (
          <SetupRow
            key="none"
            icon="tasks"
            color={t.tasks}
            title="Tasks"
            detail="Nothing to connect. It’s ready."
          />
        )}
      </SetupRows>
      {money && (
        <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 20 }}>
          nohmi never sees your bank password and can’t move money.
        </Text>
      )}
      {!!copies.data && (
        <SetupRows>
          <SetupRow
            icon="refresh"
            color={rowTone.done}
            title={copies.data === 1 ? "1 copy folded" : `${copies.data} copies folded`}
            detail="The same event was on two calendars"
          />
        </SetupRows>
      )}
    </SetupPage>
  );
}

function BankRow({ connected }: { connected: boolean }) {
  const t = useTheme();
  const link = useBankLink();
  return (
    <SetupRow
      icon="finances"
      color={t.finances}
      title="Your bank"
      detail="Through Plaid"
      connected={connected}
      value={canLinkBank() ? "Connect" : "On iPhone"}
      disabled={link.pending || !canLinkBank()}
      onPress={() => void link.start()}
    />
  );
}

const hosts = [
  { id: "claude", label: "Claude", icon: "memory", color: rowTone.orange, button: "Use Claude" },
  { id: "codex", label: "Codex", icon: "bolt", color: rowTone.gray, button: "Use Codex" },
  {
    id: "other",
    label: "Another agent",
    icon: "add",
    color: rowTone.gray,
    button: "Share message",
  },
] as const;

function AddAgent({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const { session } = useAuth();
  const [chosen, setChosen] = useState<(typeof hosts)[number]["id"]>("claude");
  const [sharing, setSharing] = useState(false);
  const host = hosts.find(({ id }) => id === chosen) ?? hosts[0];
  // Going back while the message is being written must not finish setup from the page before.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  /** One message to paste into a new chat. nohmi never opens the agent's account itself. */
  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const { mcpUrl, skill } = await session.api().getAgentConnectionGuide();
      if (!shown.current) return;
      const result = await Share.share({
        message: `Help me connect nohmi here. Tell me where to add it as a custom connector with this address: ${mcpUrl}\n\nOnce I’ve signed in and it’s connected: ${skill.setupPrompt}`,
      });
      if (result.action !== Share.dismissedAction && shown.current) onNext();
    } catch (error) {
      actionToast("Couldn’t share the message").error(plainReason(error));
    } finally {
      setSharing(false);
    }
  };
  return (
    <SetupPage
      title="Add your agent"
      onBack={onBack}
      detail="It works in your own Claude or Codex. Everything it does has undo."
      foot={
        <>
          <FootButton label="Not now" disabled={sharing} onPress={onNext} />
          <FootButton primary label={host.button} disabled={sharing} onPress={() => void share()} />
        </>
      }
    >
      <SetupRows>
        {hosts.map(({ id, label, icon, color }) => (
          <SetupRow
            key={id}
            icon={icon}
            color={color}
            title={label}
            detail={id === chosen ? "Paste one message into a new chat" : undefined}
            chosen={id === chosen}
            onPress={() => setChosen(id)}
          />
        ))}
      </SetupRows>
    </SetupPage>
  );
}
