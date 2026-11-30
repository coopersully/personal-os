import { Tooltip, TooltipTrigger, TooltipContent } from "./ui/tooltip";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Switch } from "./ui/switch";
import type { CardsMenuProps } from "../../types/dashboard-ui";
import type { PropsWithChildren } from "react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import { CommentIcon, MoreHorizontalIcon } from "./icons";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogTrigger,
} from "./responsive-dialog";
import { Button } from "./ui/button";
import { Item } from "./ui/item";
import { cn } from "@/lib/utils";

export function SecondaryItem({
  children,
  attention = false,
  onPress,
}: PropsWithChildren<{ attention?: boolean; onPress?: () => void }>) {
  const className = cn(
    "block min-w-0 text-left",
    attention && "border-warning/60",
    onPress &&
      "cursor-pointer hover:border-foreground/20 focus-visible:ring-2 focus-visible:ring-ring",
  );
  return onPress ? (
    <Item asChild variant="secondary" size="xs" className={className}>
      <button type="button" onClick={onPress}>
        {children}
      </button>
    </Item>
  ) : (
    <Item variant="secondary" size="xs" className={className}>
      {children}
    </Item>
  );
}
export function Collapsible({ expanded, children }: PropsWithChildren<{ expanded: boolean }>) {
  return (
    <div
      aria-hidden={!expanded}
      inert={!expanded}
      className="grid min-w-0 transition-[grid-template-rows] duration-200 ease-in-out"
      style={{ gridTemplateRows: expanded ? "1fr" : "0fr" }}
    >
      <div
        className="min-h-0 overflow-hidden transition-opacity duration-200 ease-in-out"
        style={{ opacity: expanded ? 1 : 0 }}
      >
        {children}
      </div>
    </div>
  );
}
export function AgentNote({ title, text }: { title: string; text: string }) {
  return (
    <ResponsiveDialog>
      <ResponsiveDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 p-0 text-muted-foreground"
          aria-label={title + " agent note"}
          title="Agent note"
        >
          <CommentIcon />
        </Button>
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>{title} agent note</ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="whitespace-pre-wrap">
            {text}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

export function CardsMenu({
  rows,
  hour,
  timezone,
  weekly,
  disabled,
  setHour,
  setWeekly,
}: CardsMenuProps) {
  return (
    <ResponsiveDialog>
      <ResponsiveDialogTrigger asChild>
        <Button variant="ghost">Cards</Button>
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Dashboard cards</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Choose what appears on Today and when you receive your brief.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <div className="grid gap-3 text-sm">
            <div className="grid gap-1 border-b pb-2">
              <label className="flex min-w-0 items-center justify-between gap-2">
                <span className="truncate" title={timezone}>
                  Morning brief
                </span>
                <NativeSelect
                  size="sm"
                  title={timezone}
                  value={hour}
                  disabled={disabled}
                  onChange={(e) => setHour(Number(e.target.value))}
                >
                  {Array.from({ length: 24 }, (_, i) => (
                    <NativeSelectOption key={i} value={i}>
                      {i % 12 || 12} {i < 12 ? "AM" : "PM"}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              <label className="flex min-h-8 items-center justify-between gap-2">
                <span className="truncate">Sunday check-in</span>
                <Switch checked={weekly} disabled={disabled} onCheckedChange={setWeekly} />
              </label>
            </div>
            <div>
              {rows.map((row) => (
                <label
                  key={row.label}
                  className="flex min-h-8 min-w-0 items-center justify-between gap-2"
                >
                  <span className="truncate" title={row.label}>
                    {row.label}
                  </span>
                  <NativeSelect
                    size="sm"
                    className="w-32 shrink-0"
                    aria-label={row.label}
                    value=""
                    disabled={disabled}
                    onChange={(e) => row.choose(e.target.value)}
                  >
                    <option value="" hidden>
                      {row.status}
                    </option>
                    {row.options.map((option) => (
                      <NativeSelectOption
                        key={option.value}
                        value={option.value}
                        disabled={option.disabled}
                      >
                        {option.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </label>
              ))}
            </div>
          </div>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

export function CardOptions({
  description = "Choose a card setting.",
  title,
  close,
  children,
}: PropsWithChildren<{ title: string; close: () => void; description?: string }>) {
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <ResponsiveDialogContent>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>{children}</ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

export function CardActionsDropdown({
  label,
  actions,
}: import("../../types/dashboard-ui").CardActionsProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          className="size-7 p-0 text-muted-foreground"
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actions.map((action) => (
          <DropdownMenuItem key={action.id} disabled={!!action.disabled} onSelect={action.onPress}>
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SpendingSegment({
  label,
  amount,
  color,
}: import("../../types/dashboard-ui").SpendingSegmentProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} aria-label={label} style={{ flex: amount, backgroundColor: color }} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
