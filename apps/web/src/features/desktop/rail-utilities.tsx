import { useQuery } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ActionButton } from "@/components/action-button";
import { QueryFeedback } from "@/components/async-state";
import { DownloadIcon } from "@/components/icons";
import { type DesktopStatus, desktopServerOrigin, getDesktopSettings, isDesktop } from "./bridge";
import { RestartUpdateDialog, useDesktopUpdateStatus } from "./updates";

/** A still of the bundled native creature, using its silhouette and selected color. */
function PetPortrait({ color }: { color: string }) {
  // Match the native sprite's face contrast for both light and dark user colors.
  const value = Number.parseInt(color.replace("#", ""), 16);
  const linear = (channel: number) => {
    const unit = channel / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * linear((value >> 16) & 255) +
    0.7152 * linear((value >> 8) & 255) +
    0.0722 * linear(value & 255);
  return (
    <span
      className="pet-portrait"
      aria-hidden="true"
      style={
        {
          "--pet-color": color,
          "--pet-face": luminance > 0.179 ? "black" : "white",
        } as CSSProperties
      }
    >
      <span className="pet-portrait__body" />
      <span className="pet-portrait__ear pet-portrait__ear--left" />
      <span className="pet-portrait__ear pet-portrait__ear--right" />
      <span className="pet-portrait__eye pet-portrait__eye--left" />
      <span className="pet-portrait__eye pet-portrait__eye--right" />
    </span>
  );
}
export function DesktopRailUtilities({ accountId }: { accountId: string }) {
  const origin = desktopServerOrigin();
  const matchesOwner = (value: DesktopStatus) =>
    value.accountId === accountId && value.settings.serverUrl === origin;
  const desktop = isDesktop();
  const status = useDesktopUpdateStatus();
  // Observe confirmed settings saves without keeping an account read active in the rail.
  const saved = useQuery({
    queryKey: ["desktop-settings"],
    queryFn: getDesktopSettings,
    enabled: false,
  });
  const portrait = useQuery({
    queryKey: ["desktop-settings", "pet-portrait", origin, accountId],
    queryFn: async () => {
      const startedAt = Date.now();
      // A failed optional native preview leaves the workspace usable. Keep the
      // account cache lifecycle and surface a retry without failing a workspace read.
      try {
        const value = await getDesktopSettings();
        if (!matchesOwner(value)) return { startedAt, pet: null };
        const { petColor, petEnabled } = value.settings;
        return { startedAt, pet: { petColor, petEnabled } };
      } catch {
        return { startedAt, pet: null, unavailable: true };
      }
    },
    enabled: desktop && !!origin,
    refetchInterval: 30000,
  });
  // A slow read must not undo a save that finished while it was in flight.
  const savedSinceRead =
    saved.data &&
    matchesOwner(saved.data) &&
    saved.dataUpdatedAt >= (portrait.data?.startedAt ?? 0);
  const pet = savedSinceRead ? saved.data?.settings : portrait.data?.pet;
  if (!desktop) return null;
  const update = status.isError ? undefined : status.data;
  const phase = update?.phase;
  const label =
    phase === "ready"
      ? `Install nohmi ${update?.availableVersion}`
      : phase === "downloading"
        ? "Downloading update"
        : "Installing update";
  const control = (
    <ActionButton
      className="workspace-rail__utility workspace-rail__update"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      disabled={phase !== "ready"}
    >
      <DownloadIcon aria-hidden="true" />
    </ActionButton>
  );
  return (
    <>
      {!savedSinceRead && portrait.data?.unavailable ? (
        <QueryFeedback
          query={{ isError: true, error: "pet unavailable", refetch: portrait.refetch }}
          title="Couldn’t load the desktop pet."
          toastOnly
        />
      ) : null}
      {update?.availableVersion &&
        (phase === "ready" ? (
          <RestartUpdateDialog key={update.availableVersion}>{control}</RestartUpdateDialog>
        ) : phase === "downloading" || phase === "installing" ? (
          control
        ) : null)}
      {pet?.petEnabled ? (
        <ActionButton
          asChild
          variant="ghost"
          size="icon-sm"
          className="workspace-rail__utility"
          tooltip="Pet settings"
        >
          <Link to="/settings?page=pet" aria-label="Pet settings">
            <PetPortrait color={pet.petColor} />
          </Link>
        </ActionButton>
      ) : null}
    </>
  );
}
