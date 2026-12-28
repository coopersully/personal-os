import type { ComponentProps } from "react";
import { FormSave as SharedFormSave } from "../../components/forms/form-save";

export { FormSaveSpace } from "../../components/forms/form-save";

/** The shared form button, in the Tasks color on iPhone. */
export function FormSave(props: Omit<ComponentProps<typeof SharedFormSave>, "workspace">) {
  return <SharedFormSave workspace="tasks" {...props} />;
}
