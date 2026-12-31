import type { PersonalOsApiClient } from "@personal-os/api-client";
import { type NoteFileContent, noteFileLimits } from "@personal-os/domain";
import { type QueryClient, useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { actionToast, dismissToast } from "../../components/action-toast";
import { ownReason } from "../../lib/plain-reason";
import { useAuth } from "../auth/context";

/** A picture on this device, small enough to keep, as base64. */
export type Chosen = { data: string };
export type Added = { file: string; width: number; height: number };

const fileKey = (id: string) => ["notes", "page", "file", id] as const;
export const pictureAddress = ({ type, data }: Pick<NoteFileContent, "type" | "data">) =>
  `data:${type};base64,${data}`;

/** The size a picture is kept at: its own, or as large as nohmi keeps them. */
export function fitPicture(width: number, height: number) {
  const by = Math.min(1, noteFileLimits.side / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * by)),
    height: Math.max(1, Math.round(height * by)),
  };
}

/** One picture. It never changes, so it is read once. */
export function usePicture(id: string | null) {
  const api = useAuth().session.api();
  return useQuery({
    queryKey: fileKey(id ?? ""),
    queryFn: () => api.getNoteFile(id as string),
    enabled: id !== null,
    staleTime: Number.POSITIVE_INFINITY,
    // A page stands without a picture that can't be read, and says so in its place.
    meta: { scopedReadFeedback: true },
  });
}

/** Asks for pictures and keeps them. Those that could be kept come back, in order. */
export async function addPictures(
  api: PersonalOsApiClient,
  client: QueryClient,
  choose: () => Promise<Chosen[]>,
): Promise<Added[]> {
  const added: Added[] = [];
  let work: ReturnType<ReturnType<typeof actionToast>["loading"]> | undefined;
  try {
    const chosen = await choose();
    if (!chosen.length) return added;
    work = actionToast(chosen.length > 1 ? "Adding pictures…" : "Adding picture…").loading();
    for (const { data } of chosen) {
      const file = await api.addNoteFile({ id: randomUUID(), data });
      client.setQueryData<NoteFileContent>(fileKey(file.id), { ...file, data });
      added.push({ file: file.id, width: file.width, height: file.height });
    }
    dismissToast(work);
  } catch (error) {
    actionToast(added.length ? "Couldn’t add every picture" : "Couldn’t add the picture").error({
      ...(work !== undefined && { id: work }),
      description: ownReason(error),
    });
  }
  return added;
}
