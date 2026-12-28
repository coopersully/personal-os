import type { TaskTemplate } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { Stack } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { AppToaster } from "../../components/app-toaster";
import { editorDismissOptions, editorOppositeActionsOptions } from "../../components/editor-header";
import { DetailsBody } from "../../components/forms/details-body";
import { leaveTo } from "../../navigation/leave-to";
import { spacing, touchTarget, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { useTaskApi, useTaskResources } from "./data";
import { DateField } from "./date-field";
import { FormSave, FormSaveSpace } from "./form-save";
import { SearchableChoice } from "./searchable-choice";
import { useTemplateActions, useTemplates } from "./template-data";
import { templateItemDue, templateTaskCount, undoneMessage } from "./template-logic";
import { Action, FormBody, NavigationRow, Section, State, TitleField } from "./ui";

/** Pick a template, then check its dates and create the Project. */
export function TaskTemplatesScreen() {
  const t = useTheme();
  const query = useTemplates();
  const [chosen, setChosen] = useState<TaskTemplate | null>(null);
  // A reread that no longer lists the template must not discard the project being set up.
  const template = query.data?.find((item) => item.id === chosen?.id) ?? chosen;
  if (template)
    return <UseTemplate key={template.id} template={template} onBack={() => setChosen(null)} />;
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: "Templates",
          ...editorOppositeActionsOptions("Template actions", [], t),
          ...editorDismissOptions({ label: "Close", onPress: () => leaveTo("/tasks") }),
        }}
      />
      <DetailsBody refreshScope={["tasks"]}>
        {query.data?.length ? (
          <Section>
            {query.data.map((item) => (
              <NavigationRow
                key={item.id}
                label={`${item.name} · ${templateTaskCount(item)}`}
                icon="target"
                onPress={() => setChosen(item)}
              />
            ))}
          </Section>
        ) : (
          <State
            loading={query.isPending}
            retry={query.isError ? () => void query.refetch() : undefined}
            empty="Open a project’s details and choose Save as template to reuse it."
          />
        )}
      </DetailsBody>
      <AppToaster editor />
    </View>
  );
}

function UseTemplate({ template, onBack }: { template: TaskTemplate; onBack: () => void }) {
  const t = useTheme();
  const api = useTaskApi();
  const { state } = useAuth();
  const zone = state.user?.planningTimezone ?? "UTC";
  const action = useTemplateActions();
  const resources = useTaskResources();
  // One id for this copy, so a retry never makes a second Project.
  const [copyId] = useState(randomUUID);
  const [name, setName] = useState(template.name);
  const [picked, setPicked] = useState("");
  const [date, setDate] = useState<string | null>(null);
  const lists = (resources.lists.data ?? []).filter(
    (row) => row.availability === "active" && !row.deletedAt,
  );
  const listId = picked || (lists.find((row) => row.kind === "inbox") ?? lists[0])?.id || "";
  const typed = name.trim();
  const create = () =>
    void action.run(
      "Creating…",
      () => api.copyTaskTemplate(template.id, { id: copyId, listId, name: typed, date }),
      () => leaveTo("/tasks"),
      undefined,
      (copy) => ({ message: `${copy.name} created` }),
      (copy) => api.undoTaskTemplateCopy(copy.id),
      undoneMessage,
    );
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: "New project",
          ...editorDismissOptions({
            label: "Templates",
            disabled: action.pending,
            onPress: onBack,
          }),
          ...editorOppositeActionsOptions(
            "Template actions",
            [
              {
                id: "rename",
                label: "Rename template to match",
                icon: "edit" as const,
                disabled: action.pending || !typed || typed === template.name,
                onPress: () =>
                  void action.change(
                    template,
                    { name: typed },
                    { name: template.name },
                    `Template renamed to ${typed}`,
                  ),
              },
              {
                id: "delete",
                label: "Delete template",
                icon: "trash" as const,
                destructive: true,
                disabled: action.pending,
                onPress: () =>
                  void action.change(
                    template,
                    { deleted: true },
                    { deleted: false },
                    `${template.name} template deleted`,
                    onBack,
                  ),
              },
            ],
            t,
          ),
        }}
      />
      <FormBody>
        <Section>
          <TitleField label="Project name" value={name} onChangeText={setName} maxLength={240} />
          <SearchableChoice
            entity="list"
            label="List"
            value={listId}
            options={lists.map((row) => ({ value: row.id, label: row.name }))}
            onChange={setPicked}
          />
          {template.anchor && (
            <DateField
              dateOnly
              label={template.anchor === "end" ? "Finish date" : "Start date"}
              value={date}
              onChange={setDate}
            />
          )}
        </Section>
        <Section title={templateTaskCount(template)}>
          {template.tasks.map((item, index) => (
            <View
              // Two tasks may share a title, and a removal always redraws the list from the server.
              // biome-ignore lint/suspicious/noArrayIndexKey: template tasks have no id of their own
              key={`${template.revision}:${index}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.md,
                minHeight: touchTarget,
                paddingLeft: spacing.lg,
              }}
            >
              <View style={{ flex: 1, minWidth: 0, paddingVertical: spacing.sm }}>
                <Text style={{ color: t.ink, fontSize: 17 }}>{item.title}</Text>
                <Text style={{ color: t.secondary, fontSize: 13 }}>
                  {templateItemDue(item, template.anchor, date, zone)}
                </Text>
              </View>
              <Action
                label="Remove"
                accessibilityLabel={`Remove ${item.title} from the template`}
                disabled={action.pending}
                onPress={() =>
                  void action.change(
                    template,
                    { tasks: template.tasks.filter((_, position) => position !== index) },
                    { tasks: template.tasks },
                    `${item.title} removed from the template`,
                  )
                }
              />
            </View>
          ))}
        </Section>
      </FormBody>
      <FormSaveSpace always />
      <FormSave
        label="Create project"
        disabled={action.pending || !typed || !listId}
        onPress={create}
      />
      <AppToaster editor />
    </View>
  );
}
