import { createLocalCalendarInputSchema } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { editorDismissOptions } from "../../components/editor-header";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { hasPictures } from "../../components/picture-chrome";
import { useRecordLook } from "../appearance/data";
import { LookButton } from "../appearance/look-editor";
import { useAuth } from "../auth/context";
import { NewCalendarPage, newCalendarColor } from "../calendar/new-calendar";
import { FormBody, Section, TitleField } from "../tasks/ui";
import { useSettingsAction } from "./data";

/** Creation stays explicit and revision-independent; opening or dismissing never writes. */
export function CalendarCreateScreen() {
  const { state } = useAuth();
  const cache = useQueryClient();
  const action = useSettingsAction();
  const [name, setName] = useState("");
  const look = useRecordLook("calendar", undefined);
  const dirty = !!name.trim() || look.drafted;
  const permitDismiss = useDirtyDismiss(dirty, action.pending);
  const canCreate = !!name.trim() && !!state.user?.planningTimezone;
  const create = () => {
    void action
      .run(async (api) => {
        const created = await api.createCalendar(
          createLocalCalendarInputSchema.parse({
            name,
            color: look.look.color ?? (hasPictures ? newCalendarColor : null),
            timezone: state.user?.planningTimezone,
          }),
        );
        await look.saveFor(created.id);
        await cache.invalidateQueries({ queryKey: ["settings"] });
        await cache.invalidateQueries({ queryKey: ["calendar"] });
      }, "Calendar created")
      .then((result) => {
        if (result.ok) {
          permitDismiss();
          router.back();
        }
      });
  };
  const header = (
    <Stack.Screen
      options={{
        title: "New calendar",
        ...editorDismissOptions({
          label: dirty ? "Cancel" : "Close",
          disabled: action.pending,
          onPress: () => router.back(),
        }),
      }}
    />
  );
  if (hasPictures)
    return (
      <>
        {header}
        <NewCalendarPage
          name={name}
          onName={setName}
          look={look}
          disabled={action.pending}
          canCreate={canCreate}
          onCreate={create}
        />
      </>
    );
  return (
    <View style={{ flex: 1 }}>
      {header}
      <FormBody>
        <Section>
          <TitleField
            label="Calendar name"
            leading={
              <LookButton
                record={look}
                name={name}
                fallback="calendar"
                shape="round"
                describe="Practices and matches."
                disabled={action.pending}
              />
            }
            value={name}
            onChangeText={setName}
            maxLength={120}
            editable={!action.pending}
            autoFocus
            placeholder="Personal projects"
          />
        </Section>
      </FormBody>
      <FormSaveSpace />
      <FormSave
        label="Create calendar"
        workspace="calendar"
        disabled={action.pending || !canCreate}
        onPress={create}
      />
    </View>
  );
}
