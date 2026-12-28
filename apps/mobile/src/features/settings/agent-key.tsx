import {
  type AccessScope,
  type AgentAccessArea,
  type AgentAccessChoice,
  type AgentAccessLevel,
  accessScopeSchema,
  agentAccessArea,
  agentAccessAreas,
  changedAccessScopes,
  createAccessTokenInputSchema,
} from "@personal-os/domain";
import { router } from "expo-router";
import { useState } from "react";
import { Field, ToggleRow } from "../../components/forms/form-rows";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { useWorkspaceAccess } from "../../navigation/access";
import { leaveTo } from "../../navigation/leave-to";
import { useAuth } from "../auth/context";
import { PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { AccessRow } from "./access-row";
import { appPath } from "./connected-apps";
import { CopyLine } from "./copy-line";
import { useSettingsAction, useSettingsResource } from "./data";
import { useConnectedApps } from "./overview-data";
import { PageBar, PageButton, PageNote, PhonePage } from "./phone-page";

const everyLevel: readonly AgentAccessLevel[] = ["off", "read", "change"];

/** What a new key may do. Acting without asking is a permission of its own for each area. */
export function keyScopes(choice: AgentAccessChoice, actsAlone: boolean): AccessScope[] {
  const scopes = changedAccessScopes([], choice);
  if (!actsAlone) return scopes;
  return accessScopeSchema.options.filter(
    (scope) =>
      scopes.includes(scope) ||
      (scope.endsWith(":execute") && choice[agentAccessArea(scope)] === "change"),
  );
}
const canActAlone = (choice: AgentAccessChoice) =>
  keyScopes(choice, true).length > keyScopes(choice, false).length;

export function AgentKeyScreen() {
  const { state, session } = useAuth();
  return state.user ? <NewKey key={`${state.user.id}:${session.epoch()}`} /> : null;
}

/** A private key for something that can't sign in: its name, its reach, then the key once. */
function NewKey() {
  const access = useWorkspaceAccess();
  const action = useSettingsAction();
  const list = useConnectedApps();
  const guide = useSettingsResource("agent-guide", (api) => api.getAgentConnectionGuide());
  const [name, setName] = useState("");
  const [choice, setChoice] = useState<AgentAccessChoice>({});
  const [actsAlone, setActsAlone] = useState(false);
  const [made, setMade] = useState<{ id: string; token: string } | null>(null);
  const clean = name.trim();
  const scopes = keyScopes(choice, actsAlone);
  useDirtyDismiss(!!made || !!clean || scopes.length > 0, action.pending);
  if (made)
    return (
      <PhonePage
        footer={
          <PageButton primary label="I saved it" onPress={() => router.replace(appPath(made.id))} />
        }
      >
        <PageBar title="Your key" />
        <PageTitle title="Copy it now, it shows once" />
        <RowGroup>
          <CopyLine label="key" text={made.token} />
        </RowGroup>
        <PageNote text="Anyone who has it can do what you just allowed. Lost it? End it and make another." />
        {guide.data && (
          <>
            <SectionTitle title="Where it goes" />
            <RowGroup>
              <CopyLine label="address" text={guide.data.mcpUrl} />
            </RowGroup>
            <PageNote text="Send the key to this address as a Bearer token." />
          </>
        )}
      </PhonePage>
    );
  const areas = agentAccessAreas.filter((area: AgentAccessArea) =>
    area === "memory" || area === "today" || area === "texting"
      ? access.full
      : access.includes(area),
  );
  const create = async () => {
    const result = await action.run(
      async (api) => {
        const created = await api.createAccessToken(
          createAccessTokenInputSchema.parse({ name: clean, scopes }),
        );
        void list.refetch();
        return created;
      },
      undefined,
      "Making it…",
    );
    if (result.ok) setMade({ id: result.value.id, token: result.value.token });
  };
  return (
    <PhonePage
      footer={
        <>
          <PageButton
            label="Cancel"
            disabled={action.pending}
            onPress={() => leaveTo("/settings/agents")}
          />
          <PageButton
            primary
            label="Make the key"
            disabled={!clean || !scopes.length || action.pending}
            onPress={() => void create()}
          />
        </>
      }
    >
      <PageBar title="New key" />
      <PageTitle title="What is the key for?" />
      <RowGroup>
        <Field
          label="Name"
          value={name}
          onChangeText={setName}
          maxLength={80}
          placeholder="Backup script"
          editable={!action.pending}
        />
      </RowGroup>
      <SectionTitle title="What it can do" />
      <RowGroup>
        {areas.map((area) => (
          <AccessRow
            key={area}
            area={area}
            offered={everyLevel}
            value={choice[area] ?? "off"}
            disabled={action.pending}
            onChange={(level) => setChoice((current) => ({ ...current, [area]: level }))}
          />
        ))}
      </RowGroup>
      {canActAlone(choice) && (
        <RowGroup>
          <ToggleRow
            label="Can act without asking"
            detail="Only while you also let agents skip asking, in When they ask you"
            value={actsAlone}
            disabled={action.pending}
            onChange={setActsAlone}
          />
        </RowGroup>
      )}
    </PhonePage>
  );
}
