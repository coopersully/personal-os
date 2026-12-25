import {
  type AutomationHostSurface,
  adoptAutomationRequest,
  type CustomAutomationIcon,
} from "@personal-os/domain";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Field } from "../../components/forms/form-rows";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { useAuth } from "../auth/context";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { surfaceNames } from "./agent-activity";
import { connectedSurfaces, sendRequest } from "./agent-turn-on";
import {
  accessIn,
  automationGlyphs,
  automationPath,
  noAccess,
  starters,
  triggerOf,
  type When,
  whenIn,
} from "./automation-look";
import { AutomationSchedule } from "./automation-schedule";
import { useSettingsAction, useSettingsResource } from "./data";
import { PageButton, PageNote, PhonePage } from "./phone-page";

export function NewAutomationScreen() {
  const { state, session } = useAuth();
  return state.user ? (
    <NewAutomation
      key={`${state.user.id}:${session.epoch()}`}
      timeZone={state.user.planningTimezone ?? "UTC"}
    />
  ) : null;
}

/** First what it should do, in the person's words. Then when, and with what. */
function NewAutomation({ timeZone }: { timeZone: string }) {
  const action = useSettingsAction();
  const directory = useSettingsResource("agent-directory", (api) => api.listAgentAccounts());
  const { refetch } = directory;
  // Connecting happens on another page, so coming back reads whether it worked.
  useFocusEffect(useCallback(() => void refetch(), [refetch]));
  const connected = directory.data && connectedSurfaces(directory.data);
  const [request, setRequest] = useState("");
  const [icon, setIcon] = useState<CustomAutomationIcon>("bolt");
  const [when, setWhen] = useState<When>({ repeat: "day", time: "09:00", monthDay: 1 });
  const [access, setAccess] = useState(noAccess);
  const [picked, setPicked] = useState<AutomationHostSurface>();
  const [scheduling, setScheduling] = useState(false);
  // Their words fill in the next page only until they pick something there themselves.
  const [chosen, setChosen] = useState({ when: false, access: false });
  const leave = useDirtyDismiss(!!request.trim(), action.pending);
  const surface =
    picked ??
    (connected?.has("codex_desktop") && !connected.has("claude_code_routine")
      ? "codex_desktop"
      : "claude_code_routine");
  const app = surfaceNames[surface];
  const ready = !connected || connected.has(surface);

  const create = async () => {
    const made = await action.run((api) =>
      api.createCustomAutomation({
        request: request.trim(),
        icon,
        hostSurface: surface,
        trigger: triggerOf(when, timeZone),
        access,
      }),
    );
    if (!made.ok) return;
    leave();
    // The next page waits for the app, so coming back from Claude lands there.
    router.replace(automationPath(made.value.automation.id));
    if (surface === "claude_code_routine" && made.value.request)
      await sendRequest(surface, made.value.request);
  };

  if (!scheduling)
    return (
      <PhonePage
        footer={
          <PageButton
            primary
            label="Next"
            disabled={!request.trim()}
            onPress={() => {
              if (!chosen.when) setWhen((current) => ({ ...current, ...whenIn(request) }));
              if (!chosen.access) setAccess({ ...noAccess, ...accessIn(request) });
              setScheduling(true);
            }}
          />
        }
      >
        <Stack.Screen options={{ title: "New automation" }} />
        <PageTitle title="What should it do?" />
        <RowGroup>
          <Field
            label="In your own words"
            compact={false}
            multiline
            maxLength={2_000}
            value={request}
            placeholder="Look at what I finished this week, write a short journal entry, and add it to Journal in Notion."
            style={{ minHeight: 110 }}
            onChangeText={setRequest}
          />
        </RowGroup>
        <SectionTitle title="Or start from one of these" />
        <RowGroup>
          {starters.map((idea) => (
            <PageRow
              key={idea.title}
              leading={<RowTile icon={automationGlyphs[idea.icon]} color={rowTone.orange} />}
              title={idea.title}
              onPress={() => {
                setRequest(idea.request);
                setIcon(idea.icon);
                setWhen((current) => ({ ...current, ...idea.when }));
                setAccess({ ...noAccess, ...idea.access });
                setChosen({ when: false, access: true });
              }}
            />
          ))}
        </RowGroup>
        <RowGroup>
          <PageRow
            leading={<RowTile icon="agent" color={rowTone.gray} />}
            title="Add one I already run"
            detail={ready ? `${app} asks which, then lists it here` : `Connect ${app} first`}
            onPress={() =>
              ready
                ? void sendRequest(surface, adoptAutomationRequest)
                : router.push("/settings/agents/setup")
            }
          />
        </RowGroup>
      </PhonePage>
    );
  return (
    <PhonePage
      footer={
        <>
          <PageButton label="Back" disabled={action.pending} onPress={() => setScheduling(false)} />
          {ready ? (
            <PageButton
              primary
              label={`Set up in ${app}`}
              disabled={action.pending || !directory.isFetched || !when.time}
              onPress={() => void create()}
            />
          ) : (
            <PageButton
              primary
              label={`Connect ${app}`}
              onPress={() => router.push("/settings/agents/setup")}
            />
          )}
        </>
      }
    >
      <Stack.Screen options={{ title: "New automation" }} />
      <PageTitle title="When, and with what?" />
      <AutomationSchedule
        when={when}
        onWhen={(next) => {
          setChosen((current) => ({ ...current, when: true }));
          setWhen(next);
        }}
        surface={surface}
        onSurface={setPicked}
        access={access}
        onAccess={(next) => {
          setChosen((current) => ({ ...current, access: true }));
          setAccess(next);
        }}
        timeZone={timeZone}
        disabled={action.pending}
      />
      {!ready && (
        <PageNote
          text={`${app} isn’t connected to nohmi yet. You do that once, and everything uses it.`}
        />
      )}
      {ready && surface === "codex_desktop" && (
        <PageNote text="Codex runs only while your computer and the Codex app are on." />
      )}
    </PhonePage>
  );
}
