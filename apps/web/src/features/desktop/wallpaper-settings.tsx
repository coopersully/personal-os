import type { PinterestPin, PinterestWallpaperSettings } from "@personal-os/domain";
import { localDateAt, localDateToIso } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { QueryFeedback } from "@/components/async-state";
import { useConfirmAction } from "@/components/confirm-action";
import { FeedbackForm } from "@/components/feedback-form";
import { CheckIcon, GridIcon, LayersIcon, RefreshIcon } from "@/components/icons";
import { MutationFeedback } from "@/components/mutation-feedback";
import { SegmentedControl, SegmentedControlItem } from "@/components/segmented-control";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/settings-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SettingsSection } from "@/features/settings/settings-layout";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { api } from "../../api.js";

async function applyPinterestWallpaper(
  settings: PinterestWallpaperSettings,
  selectedPins?: PinterestPin[],
): Promise<string[]> {
  const pins =
    selectedPins ??
    (await api.listPinterestPins(
      12,
      isTauri()
        ? localDateToIso(localDateAt(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone))
        : undefined,
    ));
  if (!pins.length) {
    throw new Error("This board has no usable image Pins. Your wallpaper has not changed.");
  }
  if (!isTauri()) {
    throw new Error("Pinterest wallpaper is available in the nohmi desktop app.");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    await invoke<string>("apply_pinterest_wallpaper", {
      backgroundColor: settings.backgroundColor,
      backgroundMode: settings.backgroundMode,
      boardLabel: pinterestBoardLabel(settings.boardUrl),
      cornerRadius: settings.cornerRadius,
      imageUrls: pins.map((pin) => pin.imageUrl),
      frameSpacing: settings.frameSpacing,
      layout: settings.layout,
      mosaicFit: settings.mosaicFit,
      paddingBottom: settings.paddingBottom,
      paddingEnd: settings.paddingEnd,
      paddingStart: settings.paddingStart,
      paddingTop: settings.paddingTop,
      rotationDegrees: settings.rotationDegrees,
      tileSize: settings.tileSize,
    });
  } catch (error) {
    throw new Error(typeof error === "string" ? error : "Could not apply the Pinterest wallpaper.");
  }
  await api.recordPinterestWallpaperApplied();
  return pins.map((pin) => pin.imageUrl);
}

function pinterestBoardLabel(boardUrl: string | null): string {
  if (!boardUrl) return "Pinterest";
  const slug = new URL(boardUrl).pathname.split("/").filter(Boolean).at(-1);
  if (!slug) return "Pinterest";
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`)
    .join(" ");
}

type DesktopPreviewEnvironment = {
  hasNotch: boolean;
  platform: "linux" | "macos" | "windows" | "unknown";
  safeArea: { bottom: number; end: number; start: number; top: number };
  screen: { height: number; width: number };
};

async function getDesktopPreviewEnvironment(): Promise<DesktopPreviewEnvironment> {
  if (!isTauri()) {
    return {
      hasNotch: false,
      platform: "unknown",
      safeArea: { bottom: 0, end: 0, start: 0, top: 0 },
      screen: { height: 0, width: 0 },
    };
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<DesktopPreviewEnvironment>("desktop_preview_environment");
}

function wallpaperPlanningDate() {
  return localDateToIso(localDateAt(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone));
}

/** The Mac app's Pinterest wallpaper: the board, its layout and a rendered preview. */
export function WallpaperSettings() {
  const { confirm, confirmation } = useConfirmAction();
  const queryClient = useQueryClient();
  type WallpaperPatch = Partial<Omit<PinterestWallpaperSettings, "lastAppliedAt">>;
  const pendingSettings = useRef<WallpaperPatch>({});
  const [planningDate, setPlanningDate] = useState(wallpaperPlanningDate);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const updateDay = () => {
      setPlanningDate(wallpaperPlanningDate());
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(updateDay, Math.max(1, midnight.getTime() - Date.now()));
    };
    updateDay();
    return () => clearTimeout(timer);
  }, []);
  const settings = useQuery({
    queryFn: async () => ({
      ...(await api.getPinterestWallpaperSettings()),
      ...pendingSettings.current,
    }),
    queryKey: ["pinterest-wallpaper"],
    retry: false,
  });
  const [boardUrl, setBoardUrl] = useState("");
  const boardEdited = useRef(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [backgroundColor, setBackgroundColor] = useState("#ffffff");
  const [cornerRadius, setCornerRadius] = useState(0);
  const [frameSpacing, setFrameSpacing] = useState(16);
  const [paddingBottom, setPaddingBottom] = useState(16);
  const [paddingEnd, setPaddingEnd] = useState(16);
  const [paddingLinked, setPaddingLinked] = useState(true);
  const [paddingStart, setPaddingStart] = useState(16);
  const [paddingTop, setPaddingTop] = useState(16);
  const [rotationDegrees, setRotationDegrees] = useState(0);
  const [showDesktopOverlay, setShowDesktopOverlay] = useState(true);
  const [tileSize, setTileSize] = useState(64);
  useEffect(() => {
    if (!boardEdited.current) setBoardUrl(settings.data?.boardUrl ?? "");
    setBackgroundColor(settings.data?.backgroundColor ?? "#ffffff");
    setCornerRadius(settings.data?.cornerRadius ?? 0);
    setFrameSpacing(settings.data?.frameSpacing ?? 16);
    setPaddingBottom(settings.data?.paddingBottom ?? 16);
    setPaddingEnd(settings.data?.paddingEnd ?? 16);
    setPaddingLinked(settings.data?.paddingLinked ?? true);
    setPaddingStart(settings.data?.paddingStart ?? 16);
    setPaddingTop(settings.data?.paddingTop ?? 16);
    setRotationDegrees(settings.data?.rotationDegrees ?? 0);
    setTileSize(settings.data?.tileSize ?? 64);
  }, [settings.data]);
  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["pinterest-wallpaper"] }),
      queryClient.invalidateQueries({ queryKey: ["pinterest-wallpaper-preview"] }),
    ]);
  };
  const saveBoard = useFeedbackMutation({
    scope: { id: "pinterest-wallpaper-settings" },
    feedback: { action: "save this board URL", form: true, safeToRetry: true },
    mutationFn: api.updatePinterestWallpaperSettings,
    onSuccess: async (next) => {
      boardEdited.current = false;
      queryClient.setQueryData(["pinterest-wallpaper"], { ...next, ...pendingSettings.current });
      await invalidate();
    },
  });
  const update = useFeedbackMutation({
    scope: { id: "pinterest-wallpaper-settings" },
    feedback: { action: "save wallpaper settings", safeToRetry: true },
    mutationFn: async (_input: WallpaperPatch) => {
      const patch = { ...pendingSettings.current };
      await api.updatePinterestWallpaperSettings(patch);
      return patch;
    },
    onMutate: (input) => {
      const changed = Object.fromEntries(
        Object.entries(input).filter(([, inputValue]) => inputValue !== undefined),
      ) as WallpaperPatch;
      pendingSettings.current = { ...pendingSettings.current, ...changed };
      queryClient.setQueryData<PinterestWallpaperSettings>(["pinterest-wallpaper"], (previous) =>
        previous ? { ...previous, ...changed } : previous,
      );
    },
    onSuccess: (patch) => {
      // Acknowledging an older write must not discard edits queued while it ran.
      pendingSettings.current = Object.fromEntries(
        Object.entries(pendingSettings.current).filter(
          ([key, value]) => patch[key as keyof WallpaperPatch] !== value,
        ),
      ) as WallpaperPatch;
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ["pinterest-wallpaper"] });
    },
  });
  const updatePadding = (edge: "bottom" | "end" | "start" | "top", next: number) => {
    const values = paddingLinked
      ? { paddingBottom: next, paddingEnd: next, paddingStart: next, paddingTop: next }
      : {
          paddingBottom: edge === "bottom" ? next : paddingBottom,
          paddingEnd: edge === "end" ? next : paddingEnd,
          paddingStart: edge === "start" ? next : paddingStart,
          paddingTop: edge === "top" ? next : paddingTop,
        };
    setPaddingBottom(values.paddingBottom);
    setPaddingEnd(values.paddingEnd);
    setPaddingStart(values.paddingStart);
    setPaddingTop(values.paddingTop);
    update.mutate(values);
  };
  const apply = useFeedbackMutation({
    feedback: {
      action: "refresh the wallpaper",
      safeToRetry: true,
      success: "Wallpaper refreshed.",
    },
    mutationFn: () => {
      if (!settings.data) throw new Error("Wallpaper settings are still loading.");
      if (!previewReady || !preview.data?.length)
        throw new Error("Wait for a valid wallpaper preview before refreshing.");
      return applyPinterestWallpaper(settings.data, preview.data);
    },
    onSuccess: async () => {
      await invalidate();
    },
  });
  const value = settings.data;
  const preview = useQuery({
    enabled: Boolean(value?.boardUrl),
    queryFn: () => api.listPinterestPins(12, isTauri() ? planningDate : undefined),
    queryKey: ["pinterest-wallpaper-preview", value?.boardUrl, planningDate],
    retry: false,
  });
  const desktopEnvironment = useQuery({
    enabled: true,
    queryFn: getDesktopPreviewEnvironment,
    queryKey: ["desktop-preview-environment"],
    retry: false,
  });
  const adjustments = (
    <>
      <SettingsSection layout="rows" title="Layout">
        <Field className="wallpaper-choice-row">
          <FieldContent>
            <FieldLabel>Layout</FieldLabel>
            <FieldDescription>
              Grid tiles the frame. Stack overlaps repeated photos across the frame.
            </FieldDescription>
          </FieldContent>
          <SegmentedControl
            aria-label="Wallpaper layout"
            onValueChange={(next) => {
              if (next === "grid" || next === "stack") update.mutate({ layout: next });
            }}
            value={value?.layout ?? "grid"}
          >
            <SegmentedControlItem aria-label="Tiled grid" value="grid">
              <GridIcon data-icon="inline-start" className="size-[15px]" /> Grid
            </SegmentedControlItem>
            <SegmentedControlItem aria-label="Overlapping stack" value="stack">
              <LayersIcon data-icon="inline-start" className="size-[15px]" /> Stack
            </SegmentedControlItem>
          </SegmentedControl>
        </Field>
      </SettingsSection>
      <SettingsSection layout="rows" title="Appearance">
        <FieldGroup className="pinterest-wallpaper__controls">
          <Field className="wallpaper-choice-row">
            <FieldContent>
              <FieldLabel>Mosaic fit</FieldLabel>
              <FieldDescription>
                Preserve keeps image proportions, trimming photos at the frame edges. Fill crops
                each photo into an even grid. Both repeat your Pins to fill the available space.
              </FieldDescription>
            </FieldContent>
            <SegmentedControl
              aria-label="Mosaic fit"
              onValueChange={(next) => {
                if (next === "preserve" || next === "fill") update.mutate({ mosaicFit: next });
              }}
              value={value?.mosaicFit ?? "preserve"}
            >
              <SegmentedControlItem aria-label="Preserve image shapes" value="preserve">
                Preserve images
              </SegmentedControlItem>
              <SegmentedControlItem aria-label="Fill the rectangular frame" value="fill">
                Fill frame
              </SegmentedControlItem>
            </SegmentedControl>
          </Field>
          <Field className="wallpaper-choice-row">
            <FieldContent>
              <FieldLabel>Backdrop</FieldLabel>
              <FieldDescription>
                Matched samples your images. Daily uses one color from a fixed palette each day.
              </FieldDescription>
            </FieldContent>
            <SegmentedControl
              aria-label="Wallpaper backdrop"
              onValueChange={(next) => {
                if (
                  next === "white" ||
                  next === "custom" ||
                  next === "matched" ||
                  next === "random"
                ) {
                  update.mutate({ backgroundMode: next });
                }
              }}
              value={value?.backgroundMode ?? "white"}
            >
              <SegmentedControlItem aria-label="White backdrop" value="white">
                White
              </SegmentedControlItem>
              <SegmentedControlItem aria-label="Custom backdrop" value="custom">
                Custom
              </SegmentedControlItem>
              <SegmentedControlItem aria-label="Color-matched backdrop" value="matched">
                Matched
              </SegmentedControlItem>
              <SegmentedControlItem aria-label="Daily random backdrop" value="random">
                Daily
              </SegmentedControlItem>
            </SegmentedControl>
            {value?.backgroundMode === "custom" ? (
              <Input
                aria-label="Custom backdrop color"
                className="pinterest-wallpaper__color-input"
                onChange={(event) => setBackgroundColor(event.target.value)}
                onBlur={() => update.mutate({ backgroundColor })}
                type="color"
                value={backgroundColor}
              />
            ) : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="pinterest-tile-size">
              Image size · {Math.round(((tileSize - 32) / 64) * 100)}
            </FieldLabel>
            <Slider
              id="pinterest-tile-size"
              aria-label="Image size"
              max={100}
              min={0}
              onValueChange={(next) => setTileSize(32 + Math.round((next[0] ?? 50) * 0.64))}
              onValueCommit={(next) =>
                update.mutate({ tileSize: 32 + Math.round((next[0] ?? 50) * 0.64) })
              }
              step={100 / 64}
              value={[((tileSize - 32) / 64) * 100]}
            />
            <FieldDescription>
              Small fits more columns; large fits fewer. Images repeat to fill the frame.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="pinterest-rotation">Rotation · {rotationDegrees}°</FieldLabel>
            <Slider
              id="pinterest-rotation"
              aria-label="Rotation"
              max={16}
              min={0}
              onValueChange={(next) => setRotationDegrees(next[0] ?? 0)}
              onValueCommit={(next) => update.mutate({ rotationDegrees: next[0] ?? 0 })}
              step={1}
              value={[rotationDegrees]}
            />
            <FieldDescription>
              Alternate photos tilt by this angle. Gaps reveal the backdrop.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="pinterest-frame-spacing">
              {value?.layout === "stack" ? "Tile spacing" : "Image gap"} · {frameSpacing}px
            </FieldLabel>
            <Slider
              id="pinterest-frame-spacing"
              aria-label="Image spacing"
              max={72}
              min={0}
              onValueChange={(next) => setFrameSpacing(next[0] ?? 16)}
              onValueCommit={(next) => update.mutate({ frameSpacing: next[0] ?? 16 })}
              step={2}
              value={[frameSpacing]}
            />
            <FieldDescription>
              {value?.layout === "stack"
                ? "Space between tile positions. Stacked photos overlap their tiles."
                : "The space between images. The backdrop color shows through here."}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="pinterest-corner-radius">
              Image corners · {cornerRadius}px
            </FieldLabel>
            <Slider
              id="pinterest-corner-radius"
              aria-label="Image corners"
              max={80}
              min={0}
              onValueChange={(next) => setCornerRadius(next[0] ?? 0)}
              onValueCommit={(next) => update.mutate({ cornerRadius: next[0] ?? 0 })}
              step={2}
              value={[cornerRadius]}
            />
            <FieldDescription>Round the corners of each photo.</FieldDescription>
          </Field>
        </FieldGroup>
      </SettingsSection>
      <SettingsSection layout="rows" title="Framing">
        <FieldGroup className="pinterest-wallpaper__controls">
          <Field orientation="horizontal">
            <Switch
              checked={paddingLinked}
              id="pinterest-padding-linked"
              onCheckedChange={(checked) => {
                const linked = checked === true;
                setPaddingLinked(linked);
                if (linked) {
                  setPaddingBottom(paddingTop);
                  setPaddingEnd(paddingTop);
                  setPaddingStart(paddingTop);
                  update.mutate({
                    paddingBottom: paddingTop,
                    paddingEnd: paddingTop,
                    paddingLinked: true,
                    paddingStart: paddingTop,
                  });
                } else {
                  update.mutate({ paddingLinked: false });
                }
              }}
            />
            <FieldContent>
              <FieldLabel htmlFor="pinterest-padding-linked">Link edge padding</FieldLabel>
              <FieldDescription>
                Move every edge together, or unlock them to push the collage toward one side.
              </FieldDescription>
            </FieldContent>
          </Field>
          {paddingLinked ? (
            <Field>
              <FieldLabel htmlFor="pinterest-padding-top">Edge padding · {paddingTop}px</FieldLabel>
              <Slider
                id="pinterest-padding-top"
                aria-label="Edge padding"
                max={240}
                min={0}
                onValueChange={(next) => {
                  const nextPadding = next[0] ?? 16;
                  setPaddingTop(nextPadding);
                  setPaddingBottom(nextPadding);
                  setPaddingStart(nextPadding);
                  setPaddingEnd(nextPadding);
                }}
                onValueCommit={(next) => updatePadding("top", next[0] ?? 16)}
                step={4}
                value={[paddingTop]}
              />
              <FieldDescription>
                All edges move together. Turn off linked padding to adjust each edge separately.
              </FieldDescription>
            </Field>
          ) : (
            <div className="pinterest-wallpaper__padding-grid">
              {(
                [
                  ["top", "Top", paddingTop],
                  ["bottom", "Bottom", paddingBottom],
                  ["start", "Start", paddingStart],
                  ["end", "End", paddingEnd],
                ] as const
              ).map(([edge, label, padding]) => (
                <Field key={edge}>
                  <FieldLabel htmlFor={`pinterest-padding-${edge}`}>
                    {label} · {padding}px
                  </FieldLabel>
                  <Slider
                    id={`pinterest-padding-${edge}`}
                    aria-label={`${label} padding`}
                    max={240}
                    min={0}
                    onValueChange={(next) => {
                      const value = next[0] ?? 16;
                      if (edge === "top") setPaddingTop(value);
                      if (edge === "bottom") setPaddingBottom(value);
                      if (edge === "start") setPaddingStart(value);
                      if (edge === "end") setPaddingEnd(value);
                      if (paddingLinked) {
                        setPaddingTop(value);
                        setPaddingBottom(value);
                        setPaddingStart(value);
                        setPaddingEnd(value);
                      }
                    }}
                    onValueCommit={(next) => updatePadding(edge, next[0] ?? 16)}
                    step={4}
                    value={[padding]}
                  />
                </Field>
              ))}
            </div>
          )}
          {desktopEnvironment.data ? (
            <Field orientation="horizontal">
              <Switch
                checked={showDesktopOverlay}
                id="pinterest-desktop-overlay"
                onCheckedChange={(checked) => setShowDesktopOverlay(checked === true)}
              />
              <FieldContent>
                <FieldLabel htmlFor="pinterest-desktop-overlay">Show desktop safe areas</FieldLabel>
                <FieldDescription>
                  {desktopEnvironment.data
                    ? `${desktopEnvironment.data.platform === "macos" ? "Mac" : desktopEnvironment.data.platform} menu and dock areas appear over the preview.`
                    : "The desktop app measures your system’s menu and taskbar area for this preview."}
                </FieldDescription>
              </FieldContent>
            </Field>
          ) : null}
        </FieldGroup>
      </SettingsSection>
    </>
  );
  const wallpaperPreview = (
    <PinterestWallpaperPreview
      backgroundColor={backgroundColor}
      backgroundMode={value?.backgroundMode ?? "white"}
      cornerRadius={cornerRadius}
      layout={value?.layout ?? "grid"}
      mosaicFit={value?.mosaicFit ?? "preserve"}
      pins={preview.data ?? []}
      onReadyChange={setPreviewReady}
      frameSpacing={frameSpacing}
      paddingBottom={paddingBottom}
      paddingEnd={paddingEnd}
      paddingStart={paddingStart}
      paddingTop={paddingTop}
      rotationDegrees={rotationDegrees}
      showDesktopOverlay={showDesktopOverlay}
      {...(desktopEnvironment.data ? { desktopEnvironment: desktopEnvironment.data } : {})}
      previewError={preview.error ? preview.error.message : null}
      tileSize={tileSize}
    />
  );
  return (
    <div className="wallpaper-editor">
      <div className="wallpaper-editor__preview">
        <SettingsSection
          title="Preview"
          description="Primary display"
          action={
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    aria-label={apply.isPending ? "Refreshing wallpaper" : "Refresh wallpaper"}
                    size="icon-sm"
                    variant="ghost"
                    disabled={
                      !value?.boardUrl ||
                      boardUrl.trim() !== value.boardUrl ||
                      !previewReady ||
                      apply.isPending ||
                      update.isPending ||
                      update.isError ||
                      saveBoard.isPending
                    }
                    onClick={() =>
                      confirm({
                        title: "Refresh wallpaper?",
                        description:
                          "Apply the previewed collage to this computer’s desktop wallpaper.",
                        actionLabel: "Refresh",
                        onConfirm: () => apply.mutate(),
                      })
                    }
                  >
                    <RefreshIcon aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Refresh wallpaper</TooltipContent>
              </Tooltip>
            </div>
          }
        >
          {wallpaperPreview}
          <MutationFeedback feedback={apply.feedback} />
        </SettingsSection>
      </div>
      <div className="wallpaper-editor__settings settings-stack">
        <SettingsSection
          layout="rows"
          description="Paste a public board URL and nohmi will compose a fresh tiled collage from its Pins each day."
          title="Pinterest wallpaper"
        >
          <QueryFeedback query={settings} title="Couldn’t load wallpaper settings." />
          <QueryFeedback query={preview} title="Couldn’t load wallpaper preview." />
          <QueryFeedback query={desktopEnvironment} title="Couldn’t load desktop settings." />

          <FieldGroup className="pinterest-wallpaper__controls">
            <FeedbackForm
              feedback={saveBoard.feedback}
              onSubmit={(event) => {
                event.preventDefault();
                if (!saveBoard.isPending) saveBoard.mutate({ boardUrl: boardUrl.trim() || null });
              }}
            >
              <Field>
                <FieldLabel htmlFor="pinterest-board-url">Public board URL</FieldLabel>
                <InputGroup>
                  <InputGroupInput
                    autoComplete="url"
                    id="pinterest-board-url"
                    name="boardUrl"
                    disabled={saveBoard.isPending}
                    onChange={(event) => {
                      boardEdited.current = true;
                      setBoardUrl(event.target.value);
                    }}
                    placeholder="https://www.pinterest.com/name/board-name/"
                    type="url"
                    value={boardUrl}
                  />
                  <InputGroupAddon align="inline-end">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <InputGroupButton
                          aria-label="Save board"
                          type="submit"
                          size="icon-xs"
                          disabled={saveBoard.isPending}
                        >
                          <CheckIcon aria-hidden="true" />
                        </InputGroupButton>
                      </TooltipTrigger>
                      <TooltipContent>Save board</TooltipContent>
                    </Tooltip>
                  </InputGroupAddon>
                </InputGroup>
                <FieldDescription>
                  The board must be public. If Pinterest only exposes a few Pins, nohmi repeats them
                  to complete the collage.
                </FieldDescription>
              </Field>
            </FeedbackForm>
            <Field orientation="horizontal">
              <Switch
                checked={value?.enabled ?? false}
                disabled={!value?.boardUrl || update.isPending}
                id="pinterest-daily"
                onCheckedChange={(checked) => update.mutate({ enabled: checked === true })}
              />
              <FieldContent>
                <FieldLabel htmlFor="pinterest-daily">Refresh every day</FieldLabel>
                <FieldDescription>
                  A new collage is applied at 8:00 AM while nohmi is running, and catches up when
                  you next open it.
                </FieldDescription>
              </FieldContent>
            </Field>
          </FieldGroup>

          {confirmation}

          <MutationFeedback feedback={update.feedback} />
        </SettingsSection>
        {adjustments}
      </div>
    </div>
  );
}

function PinterestWallpaperPreview({
  pins,
  previewError,
  desktopEnvironment,
  showDesktopOverlay,
  onReadyChange,
  ...appearance
}: {
  backgroundColor: string;
  backgroundMode: PinterestWallpaperSettings["backgroundMode"];
  cornerRadius: number;
  frameSpacing: number;
  layout: PinterestWallpaperSettings["layout"];
  mosaicFit: PinterestWallpaperSettings["mosaicFit"];
  paddingBottom: number;
  paddingEnd: number;
  paddingStart: number;
  paddingTop: number;
  pins: PinterestPin[];
  previewError: string | null;
  rotationDegrees: number;
  desktopEnvironment?: DesktopPreviewEnvironment;
  showDesktopOverlay: boolean;
  tileSize: number;
  onReadyChange: (ready: boolean) => void;
}) {
  const request = JSON.stringify({
    ...appearance,
    boardLabel: "Pinterest",
    imageUrls: pins.map((pin) => pin.imageUrl),
  });
  const [settledRequest, setSettledRequest] = useState(request);
  useEffect(() => {
    const timer = setTimeout(() => setSettledRequest(request), 250);
    return () => clearTimeout(timer);
  }, [request]);
  const rendered = useQuery({
    queryKey: ["native-wallpaper-preview", settledRequest, desktopEnvironment?.screen],
    placeholderData: (previous) => previous,
    enabled: isTauri() && pins.length > 0 && !previewError && request === settledRequest,
    queryFn: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      try {
        const image = await invoke<string>("preview_pinterest_wallpaper", {
          request: JSON.parse(settledRequest),
        });
        if (typeof image !== "string" || !image.startsWith("data:image/png;base64,")) {
          throw new Error("The desktop app could not render this wallpaper preview.");
        }
        return image;
      } catch (error) {
        throw error instanceof Error ? error : new Error(String(error));
      }
    },
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });
  const ready = Boolean(
    rendered.data &&
      !rendered.error &&
      !rendered.isPlaceholderData &&
      !rendered.isFetching &&
      request === settledRequest &&
      !previewError,
  );
  useEffect(() => {
    onReadyChange(ready);
  }, [onReadyChange, ready]);
  const error = previewError ?? rendered.error?.message;
  const visibleImage = !error && pins.length ? rendered.data : undefined;
  return (
    <section aria-label="Wallpaper preview" className="pinterest-wallpaper-preview">
      <QueryFeedback query={{ ...rendered, data: undefined }} title="Couldn’t render wallpaper." />
      <div className="pinterest-wallpaper-preview__canvas" aria-busy={rendered.isFetching}>
        {visibleImage ? (
          <img
            alt="Wallpaper rendered for your display"
            src={visibleImage}
            className="block h-auto w-full"
          />
        ) : error ? (
          <div className="aspect-video bg-muted" aria-hidden="true" />
        ) : pins.length ? (
          <Skeleton className="aspect-video w-full" />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            Save a public Pinterest board to preview its images.
          </p>
        )}
        {visibleImage && showDesktopOverlay && desktopEnvironment ? (
          <DesktopSafeAreaOverlay environment={desktopEnvironment} />
        ) : null}
      </div>
    </section>
  );
}

function DesktopSafeAreaOverlay({ environment }: { environment: DesktopPreviewEnvironment }) {
  const { bottom, end, start, top } = environment.safeArea;
  const style = {
    "--desktop-safe-bottom": `${(bottom / Math.max(1, environment.screen.height)) * 100}%`,
    "--desktop-safe-end": `${(end / Math.max(1, environment.screen.width)) * 100}%`,
    "--desktop-safe-start": `${(start / Math.max(1, environment.screen.width)) * 100}%`,
    "--desktop-safe-top": `${(top / Math.max(1, environment.screen.height)) * 100}%`,
  } as React.CSSProperties;
  return (
    <div
      aria-label={`${environment.platform} desktop safe-area overlay`}
      className={`pinterest-wallpaper-preview__safe-area pinterest-wallpaper-preview__safe-area--${environment.platform}${environment.hasNotch ? " pinterest-wallpaper-preview__safe-area--notch" : ""}`}
      role="img"
      style={style}
    >
      <span className="pinterest-wallpaper-preview__safe-area-top" />
      <span className="pinterest-wallpaper-preview__safe-area-bottom" />
      <span className="pinterest-wallpaper-preview__safe-area-start" />
      <span className="pinterest-wallpaper-preview__safe-area-end" />
    </div>
  );
}
