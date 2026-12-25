import { DELETE_ACCOUNT_CONFIRMATION, deleteAccountInputSchema } from "@personal-os/domain";
import { Stack } from "expo-router";
import { useState } from "react";
import { actionToast } from "../../components/action-toast";
import { FormFeedback } from "../../components/feedback-places";
import { SectionNote } from "../../components/forms/section-content";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { useAuth } from "../auth/context";
import { Action, Field, FormBody, Section } from "../tasks/ui";
import { useSettingsAction } from "./data";

export function DeleteAccountScreen() {
  const { state, session } = useAuth();
  return state.user ? (
    <DeleteAccount key={`${state.user.id}:${session.epoch()}`} email={state.user.email} />
  ) : null;
}

function DeleteAccount({ email }: { email: string }) {
  const { session } = useAuth();
  const action = useSettingsAction();
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const allowLeaving = useDirtyDismiss(!!confirmation || !!password, action.pending);
  const input = deleteAccountInputSchema.safeParse({ confirmation, password });
  return (
    <FormBody>
      <Stack.Screen options={{ title: "Delete account" }} />
      <Section title="What happens">
        <SectionNote ink>
          {`Everything in ${email} is erased: mail, calendar, tasks, finances, memory, chats and automations. Projects you own disappear for the people you share them with.`}
        </SectionNote>
        <SectionNote ink>
          Every device and agent is signed out. nohmi asks your banks, Google and X to end its
          access, and keeps asking for 30 days if one doesn’t answer. You can also remove nohmi in
          your account there. Your own mail and events stay in Google or iCloud. If you made an app
          password for nohmi, remove it there.
        </SectionNote>
        <SectionNote ink>This can’t be undone.</SectionNote>
      </Section>
      <Section title="Confirm">
        <Field
          label={`Type “${DELETE_ACCOUNT_CONFIRMATION}”`}
          autoCapitalize="none"
          autoCorrect={false}
          value={confirmation}
          onChangeText={setConfirmation}
          editable={!action.pending}
        />
        <Field
          label="Password"
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          autoCorrect={false}
          value={password}
          onChangeText={setPassword}
          editable={!action.pending}
        />
      </Section>
      <FormFeedback>
        <Section>
          <Action
            label="Delete account"
            destructive
            disabled={!input.success || action.pending}
            onPress={() => {
              if (!input.success) return;
              void action
                .run(
                  (api) => api.deleteAccount(input.data),
                  { unseen: "Account deleted" },
                  "Deleting account…",
                )
                .then(async (result) => {
                  if (!result.ok) return;
                  allowLeaving();
                  await session.accountDeleted().catch(() => {
                    actionToast(
                      "Your account is deleted. Close nohmi to finish signing out.",
                    ).error();
                  });
                });
            }}
          />
        </Section>
      </FormFeedback>
    </FormBody>
  );
}
