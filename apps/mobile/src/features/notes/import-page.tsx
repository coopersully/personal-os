import { Redirect } from "expo-router";

/** An export is chosen from a computer's files, so an iPhone has no page for it. */
export const ImportPage = () => <Redirect href={"/notes" as never} />;
export const importAction = null;
