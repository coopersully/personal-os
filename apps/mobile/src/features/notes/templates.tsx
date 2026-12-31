import type { NoteSummary } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useCallback } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { plainReason } from "../../lib/plain-reason";
import { touchTarget, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { leavePage } from "../shell/leave-page";
import { NoteIcon } from "./look";
import { notePageHref, openNote } from "./open";
import { noteTitle, pageKey, refreshLists, useNotes } from "./queries";
import type { NewPage } from "./session";

type Source = Pick<NoteSummary, "id" | "title" | "kind" | "template" | "parentId">;

/** Begins a page as a copy of another: from a template, or a duplicate of an ordinary page. */
export function useStartFrom() {
  const { session } = useAuth();
  const client = useQueryClient();
  return useCallback(
    async (
      source: Source,
      {
        parentId = source.parentId,
        properties,
        replace = false,
      }: Pick<NewPage, "parentId" | "properties"> & { replace?: boolean } = {},
    ) => {
      try {
        const page = await session.api().createNote({
          id: randomUUID(),
          copyOf: source.id,
          parentId,
          ...(properties && { properties }),
          ...(!source.template && { title: `${noteTitle(source).slice(0, 290)} copy` }),
        });
        client.setQueryData(pageKey(page.id), page);
        void refreshLists(client);
        leavePage(() => (replace ? router.replace(notePageHref(page.id)) : openNote(page.id)));
      } catch (error) {
        actionToast(
          source.template ? "Couldn’t start from this template" : "Couldn’t copy this page",
        ).error(plainReason(error));
      }
    },
    [session, client],
  );
}

/** What an empty new page can start as. Nothing shows until there is a template. */
export function TemplateChoices({ start }: { start: NewPage }) {
  const t = useTheme();
  const startFrom = useStartFrom();
  const { data } = useNotes({ view: "templates", limit: 100 });
  // A collection's own templates belong to its pages. The rest fit anywhere.
  const of = (parent: string | null) =>
    data?.pages.filter(({ parentId }) => parentId === parent) ?? [];
  const inside = start.parentId ? of(start.parentId) : [];
  const fits = inside.length ? inside : of(null);
  if (!fits.length) return null;
  const { parentId = null, properties } = start;
  const given = { parentId, ...(properties && { properties }) };
  return (
    <View role="group" aria-label="Start from a template" style={{ marginTop: 12 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {fits.map((page) => (
            <Pressable
              key={page.id}
              accessibilityRole="button"
              accessibilityLabel={`Start from ${noteTitle(page)}`}
              onPress={() => void startFrom(page, { ...given, replace: true })}
              style={({ pressed }) => ({
                minHeight: touchTarget,
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingLeft: 10,
                paddingRight: 16,
                borderRadius: touchTarget / 2,
                backgroundColor: t.surface,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <NoteIcon page={page} size={24} />
              <Text style={{ color: t.ink, fontSize: 15, fontWeight: "500" }}>
                {noteTitle(page)}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
