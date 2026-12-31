import { randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { workspaceApp } from "../../navigation/workspace-app";
import { mobileApiOrigin } from "../auth/context";
import { originStorageScope } from "../auth/origin";

const prefix = "personal-os.finance-push.installation.v1.";
const scope = originStorageScope(mobileApiOrigin);
const reads = new Map<string, Promise<string>>();

/** An identity made once and kept in the Keychain, which nohmi and its workspace apps share. */
function kept(key: string) {
  const reading = reads.get(key);
  if (reading) return reading;
  const read = (async () => {
    const saved = await SecureStore.getItemAsync(key);
    if (saved) return saved;
    const id = randomUUID();
    await SecureStore.setItemAsync(key, id);
    return id;
  })().catch((error: unknown) => {
    reads.delete(key);
    throw error;
  });
  reads.set(key, read);
  return read;
}

/** nohmi's installation, by which the server knows which apps are on the same iPhone. */
export const phoneId = () => kept(`${prefix}${scope}`);
/** This app's own. */
export const installationId = () =>
  workspaceApp ? kept(`${prefix}${workspaceApp}.${scope}`) : phoneId();
