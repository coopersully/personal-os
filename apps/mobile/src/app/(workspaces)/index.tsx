import { type Href, Redirect } from "expo-router";
import Today from "../../features/briefing/today";
import { workspaceApp } from "../../navigation/workspace-app";
import { workspaceHome } from "../../navigation/workspace-pages";

/** Home. An app that is one workspace starts there, and everything that goes home returns to it. */
export default function Home() {
  return workspaceApp ? <Redirect href={workspaceHome(workspaceApp) as Href} /> : <Today />;
}
