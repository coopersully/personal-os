import Constants from "expo-constants";
import { Linking } from "react-native";
import type { WorkspaceApp } from "./workspace-app";
import { workspaceOrder } from "./workspace-order";

const named: unknown = Constants.expoConfig?.extra?.workspaceApp;
export const workspaceApp =
  workspaceOrder.find((name): name is WorkspaceApp => name !== "index" && name === named) ?? null;

/** Opens a place in the main nohmi app, the only one that answers this address. */
export const openMainApp = (path = ""): Promise<boolean> =>
  Linking.openURL(`personal-os://${path}`).then(
    () => true,
    () => false,
  );
