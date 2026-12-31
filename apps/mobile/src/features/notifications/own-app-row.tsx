import { workspaceAppNames } from "@personal-os/domain";
import { SectionNote } from "../../components/forms/section-content";
import type { WorkspaceApp } from "../../navigation/workspace-app";
import { Action, Section } from "../tasks/ui";
import { openOwnAppSettings } from "./own-apps";

/** Where nohmi's own switch was, for a workspace whose app on this iPhone shows its alerts. */
export function OwnAppRow({ title, app }: { title: string; app: WorkspaceApp }) {
  const name = workspaceAppNames[app];
  return (
    <Section title={title}>
      <SectionNote>{`These alerts come from ${name}.`}</SectionNote>
      <Action label={`Open ${name} settings`} onPress={() => openOwnAppSettings(app)} />
    </Section>
  );
}
