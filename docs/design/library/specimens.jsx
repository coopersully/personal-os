import catalog from "./catalog.json";
import { AgentFigureExamples } from "./stories/agent-figures";
import * as calendar from "./stories/calendar.stories";
import * as finances from "./stories/finances.stories";
import { StoryHost } from "./stories/host";
import * as mail from "./stories/mail.stories";
import { WorkspacePreview } from "./stories/workspace-preview";

const variations = Object.fromEntries(
  catalog.filter((entry) => entry.variants).map((entry) => [entry.id, entry.variants]),
);
const workspaceStories = { mail, calendar, finances };

import React from "react";
import { createRoot } from "react-dom/client";
import { toast } from "sonner";
import "./preview.css";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@/components/ui/carousel";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  ColorPicker,
  ColorPickerHue,
  ColorPickerInput,
  ColorPickerSelection,
} from "@/components/ui/color-picker";
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Item, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from "@/components/ui/navigation-menu";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
} from "@/components/ui/pagination";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Toaster } from "@/components/ui/sonner";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { WorkspaceIcon, workspaceIdentities, workspaceIds } from "@/components/workspace-identity";
import { TaskCreationProgress } from "@/features/tasks/creation-progress";
import { mountDisclosures, mountKitInspectors, mountSelect } from "./kit-controls";
import { TaskListPreview } from "./task-list";
import { LibraryToolbar } from "./toolbar";
import { workspaceSpecimens } from "./workspace-specimens";

function CalendarExample() {
  const [day, setDay] = React.useState(new Date(2026, 11, 3));
  return (
    <Calendar mode="single" defaultMonth={new Date(2026, 11, 1)} selected={day} onSelect={setDay} />
  );
}
function ButtonExample({ value = "default", label = "save changes" }) {
  const [done, setDone] = React.useState(false);
  const outcome = {
    default: "saved",
    secondary: "editing",
    ghost: "List details",
    destructive: "list deleted",
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant={value} onClick={() => setDone(true)} disabled={done}>
        {done ? outcome[value] : label}
      </Button>
      {done && (
        <Button variant="ghost" onClick={() => setDone(false)}>
          reset preview
        </Button>
      )}
    </div>
  );
}
function PaginationExample() {
  const [page, setPage] = React.useState(1);
  const go = (next) => (event) => {
    event.preventDefault();
    setPage(next);
  };
  return (
    <div>
      <p className="mb-3 text-center">{page === 1 ? "1–10 of 20 tasks" : "11–20 of 20 tasks"}</p>
      <Pagination>
        <PaginationContent>
          {[1, 2].map((number) => (
            <PaginationItem key={number}>
              <PaginationLink
                href={"#page-" + number}
                isActive={number === page}
                onClick={go(number)}
              >
                {number}
              </PaginationLink>
            </PaginationItem>
          ))}
          {page === 1 && (
            <PaginationItem>
              <PaginationNext href="#page-2" onClick={go(2)} />
            </PaginationItem>
          )}
        </PaginationContent>
      </Pagination>
    </div>
  );
}
const specimens = {
  ...workspaceSpecimens,
  "workspace-tasks-preview": TaskListPreview,
  "workspace-tasks-item": () => <TaskListPreview single />,
  "workspace-tasks-creation": () => <TaskCreationProgress step={2} total={3} />,
  alert: () => (
    <Alert>
      <AlertTitle>read-only calendar</AlertTitle>
      <AlertDescription>Only the calendar owner can change these events.</AlertDescription>
    </Alert>
  ),
  avatar: () => (
    <Avatar>
      <AvatarFallback>AJ</AvatarFallback>
    </Avatar>
  ),
  badge: ({ value = "secondary", label = "draft" }) => <Badge variant={value}>{label}</Badge>,
  breadcrumb: () => (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href="#">settings</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>accounts</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  ),
  button: ButtonExample,
  calendar: CalendarExample,
  card: () => (
    <Card>
      <CardHeader>
        <CardTitle>personal calendar</CardTitle>
        <CardDescription>3 events today</CardDescription>
      </CardHeader>
    </Card>
  ),
  carousel: () => (
    <Carousel className="mx-12">
      <CarouselContent>
        <CarouselItem>lease · page 1 of 2</CarouselItem>
        <CarouselItem>lease · page 2 of 2</CarouselItem>
      </CarouselContent>
      <CarouselPrevious />
      <CarouselNext />
    </Carousel>
  ),
  checkbox: ({ value = true }) => (
    <Label className="flex items-center gap-2">
      <Checkbox defaultChecked={value} />
      include completed tasks
    </Label>
  ),
  collapsible: ({ value = true }) => (
    <Collapsible defaultOpen={value}>
      <CollapsibleTrigger asChild>
        <Button variant="secondary">list details</Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">personal tasks · sorted by due date</CollapsibleContent>
    </Collapsible>
  ),
  "color-picker": () => (
    <ColorPicker defaultValue="#577463">
      <ColorPickerSelection />
      <ColorPickerHue />
      <ColorPickerInput aria-label="hex color" />
    </ColorPicker>
  ),
  combobox: () => (
    <Combobox items={["personal", "work"]}>
      <ComboboxInput placeholder="find a calendar" aria-label="calendar" />
      <ComboboxContent>
        <ComboboxList>
          {(item) => (
            <ComboboxItem key={item} value={item}>
              {item}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  ),
  "context-menu": () => (
    <ContextMenu>
      <ContextMenuTrigger>right-click for task actions</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuGroup>
          <ContextMenuItem>rename</ContextMenuItem>
          <ContextMenuItem>archive</ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  ),
  dialog: ({ value = true }) => (
    <Dialog defaultOpen={value}>
      <DialogTrigger asChild>
        <Button>archive list</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>archive this list?</DialogTitle>
        <DialogDescription>You can restore it from archived lists.</DialogDescription>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">cancel</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button>archive list</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  drawer: ({ value = true }) => (
    <Drawer defaultOpen={value}>
      <DrawerTrigger asChild>
        <Button>sort tasks</Button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>sort tasks</DrawerTitle>
          <DrawerDescription>choose a field</DrawerDescription>
        </DrawerHeader>
        <DrawerFooter>due date · title · priority</DrawerFooter>
      </DrawerContent>
    </Drawer>
  ),
  "dropdown-menu": ({ value = true }) => (
    <DropdownMenu defaultOpen={value}>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary">list actions</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuGroup>
          <DropdownMenuItem>rename</DropdownMenuItem>
          <DropdownMenuItem>archive</DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
  empty: () => (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>no saved views</EmptyTitle>
        <EmptyDescription>Save your current filters to use them again.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button>save view</Button>
      </EmptyContent>
    </Empty>
  ),
  field: ({ value: invalid = false }) => (
    <Field>
      <FieldLabel htmlFor="account">account name</FieldLabel>
      <Input
        id="account"
        aria-invalid={invalid}
        aria-describedby="account-hint"
        defaultValue={invalid ? "" : "personal"}
      />
      <FieldDescription id="account-hint">
        {invalid ? "Enter an account name." : "Visible only to you."}
      </FieldDescription>
    </Field>
  ),
  "hover-card": ({ value = true }) => (
    <HoverCard defaultOpen={value}>
      <HoverCardTrigger asChild>
        <Button variant="link">Alex James</Button>
      </HoverCardTrigger>
      <HoverCardContent>Alex James · shared calendar owner</HoverCardContent>
    </HoverCard>
  ),
  input: ({ value }) => (
    <Input readOnly={value === "readonly"} aria-label="list name" defaultValue="weekend tasks" />
  ),
  "input-group": () => (
    <InputGroup>
      <InputGroupAddon>$</InputGroupAddon>
      <InputGroupInput aria-label="amount in dollars" defaultValue="36.00" />
    </InputGroup>
  ),
  "input-otp": ({ value = "72" }) => (
    <InputOTP maxLength={4} defaultValue={value} aria-label="invitation code">
      <InputOTPGroup>
        {[0, 1, 2, 3].map((index) => (
          <InputOTPSlot key={index} index={index} />
        ))}
      </InputOTPGroup>
    </InputOTP>
  ),
  item: () => (
    <Item>
      <ItemContent>
        <ItemTitle>Review the lease</ItemTitle>
        <ItemDescription>personal tasks · today</ItemDescription>
      </ItemContent>
    </Item>
  ),
  label: () => (
    <div>
      <Label htmlFor="title">task title</Label>
      <Input id="title" defaultValue="Review the lease" className="mt-1" />
    </div>
  ),
  "native-select": () => (
    <NativeSelect aria-label="sort by">
      <NativeSelectOption>due date</NativeSelectOption>
      <NativeSelectOption>title</NativeSelectOption>
    </NativeSelect>
  ),
  "navigation-menu": () => (
    <NavigationMenu>
      <NavigationMenuList>
        {["about", "guide", "support"].map((n) => (
          <NavigationMenuItem key={n}>
            <NavigationMenuLink href="#">{n}</NavigationMenuLink>
          </NavigationMenuItem>
        ))}
      </NavigationMenuList>
    </NavigationMenu>
  ),
  pagination: PaginationExample,
  popover: ({ value = true }) => (
    <Popover defaultOpen={value}>
      <PopoverTrigger asChild>
        <Button variant="secondary">due date</Button>
      </PopoverTrigger>
      <PopoverContent>
        <PopoverTitle>set due date</PopoverTitle>
        <Input type="date" aria-label="due date" defaultValue="2026-12-03" />
      </PopoverContent>
    </Popover>
  ),
  progress: ({ value = 60 }) => (
    <div>
      {value === 100 ? "Imported 10 of 10" : "Importing · 6 of 10"}
      <Progress value={value} aria-label="importing" className="mt-2" />
    </div>
  ),
  "radio-group": () => (
    <RadioGroup defaultValue="date">
      {["date", "priority"].map((n) => (
        <Label key={n} className="flex items-center gap-2">
          <RadioGroupItem value={n} />
          {n}
        </Label>
      ))}
    </RadioGroup>
  ),
  resizable: () => (
    <ResizablePanelGroup orientation="horizontal" style={{ height: 96 }}>
      <ResizablePanel>inbox</ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel className="pl-3">message</ResizablePanel>
    </ResizablePanelGroup>
  ),
  "scroll-area": () => (
    <ScrollArea className="h-20">
      <div className="flex flex-col gap-2">
        {["personal", "work", "household", "travel", "birthdays"].map((n) => (
          <div key={n}>{n}</div>
        ))}
      </div>
    </ScrollArea>
  ),
  separator: () => (
    <div>
      personal
      <Separator className="my-3" />
      shared
    </div>
  ),
  sheet: ({ value = true }) => (
    <Sheet defaultOpen={value}>
      <SheetTrigger asChild>
        <Button>task details</Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>task details</SheetTitle>
          <SheetDescription>Review the lease</SheetDescription>
        </SheetHeader>
        <div className="px-4">due today</div>
      </SheetContent>
    </Sheet>
  ),
  sidebar: () => (
    <SidebarProvider style={{ minHeight: 0 }}>
      <Sidebar collapsible="none">
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>workspaces</SidebarGroupLabel>
            <SidebarMenu>
              {workspaceIds.map((n) => (
                <SidebarMenuItem key={n}>
                  <SidebarMenuButton isActive={n === "tasks"}>
                    <WorkspaceIcon workspace={n} size="sm" />
                    {workspaceIdentities[n].label}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
    </SidebarProvider>
  ),
  skeleton: () => (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  ),
  slider: () => <Slider defaultValue={[65]} max={100} aria-label="zoom" />,
  sonner: () => (
    <>
      <Button onClick={() => toast.success("list archived")}>show toast</Button>
      <Toaster />
    </>
  ),
  spinner: () => (
    <div className="flex items-center gap-2">
      <Spinner />
      loading events
    </div>
  ),
  switch: ({ value = true }) => (
    <Label className="flex items-center gap-2">
      <Switch defaultChecked={value} />
      show weekends
    </Label>
  ),
  table: () => (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>account</TableHead>
          <TableHead>balance</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>checking</TableCell>
          <TableCell>$420</TableCell>
        </TableRow>
        <TableRow>
          <TableCell>savings</TableCell>
          <TableCell>$890</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  ),
  tabs: ({ value = "open" }) => (
    <Tabs defaultValue={value}>
      <TabsList>
        <TabsTrigger value="open">open</TabsTrigger>
        <TabsTrigger value="done">completed</TabsTrigger>
      </TabsList>
      <TabsContent value="open">Review the lease</TabsContent>
      <TabsContent value="done">Send the draft</TabsContent>
    </Tabs>
  ),
  textarea: ({ value }) => (
    <Textarea
      aria-label="note"
      placeholder="Add a note"
      defaultValue={value === "empty" ? "" : "Bring the signed copy to the meeting."}
    />
  ),
  toggle: ({ value = true }) => (
    <Toggle aria-label="bold" defaultPressed={value}>
      <b>B</b>
    </Toggle>
  ),
  "toggle-group": ({ value = "single" }) => (
    <ToggleGroup type={value} defaultValue={value === "single" ? "week" : ["bold", "italic"]}>
      {(value === "single" ? ["day", "week", "month"] : ["bold", "italic", "underline"]).map(
        (v) => (
          <ToggleGroupItem key={v} value={v}>
            {v}
          </ToggleGroupItem>
        ),
      )}
    </ToggleGroup>
  ),
  tooltip: ({ value = true }) => (
    <TooltipProvider>
      <Tooltip defaultOpen={value}>
        <TooltipTrigger asChild>
          <Button variant="secondary">archive</Button>
        </TooltipTrigger>
        <TooltipContent>move to archived lists</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ),
};

const toolbar = document.getElementById("library-tools");
if (document.body.hasAttribute("data-brand-kit")) {
  mountKitInspectors();
  window.kitPickers = [...document.querySelectorAll("select")].map(mountSelect);
  mountDisclosures();
} else if (toolbar) {
  mountKitInspectors();

  mountDisclosures();
  // Keep the primitive stylesheet and its reset inside the documentation controls.
  const shadow = toolbar.attachShadow({ mode: "open" });
  const styles = document.createElement("link");
  styles.rel = "stylesheet";
  styles.href = "library/components.css";
  const host = document.createElement("div");
  shadow.append(styles, host);
  createRoot(host).render(
    <LibraryToolbar applyTheme={window.setTheme} filterLibrary={window.filterLibrary} />,
  );
} else {
  const root = createRoot(document.getElementById("root"));
  function renderExample() {
    const id = location.hash.slice(1);
    if (id === "workspace-agents-portraits") {
      root.render(
        <StoryHost workspace="settings">
          <AgentFigureExamples />
        </StoryHost>,
      );
      return;
    }
    const workspace = id.split("-")[1];
    if (id.endsWith("-preview") && workspaceStories[workspace]) {
      root.render(
        <StoryHost key={id} workspace={workspace}>
          <WorkspacePreview workspace={workspace} />
        </StoryHost>,
      );
      return;
    }
    const variants = variations[id];
    if (variants) {
      const requested = new URLSearchParams(location.search).get("variant");
      const story =
        workspaceStories[workspace][variants.includes(requested) ? requested : variants[0]];
      const Example = story.render;
      root.render(
        <StoryHost key={id} workspace={workspace}>
          <Example {...story.args} />
        </StoryHost>,
      );
      return;
    }
    const exampleIndex = Number(new URLSearchParams(location.search).get("example"));
    const args = catalog.find((entry) => entry.id === id || entry.id === "component-" + id)
      ?.examples?.[exampleIndex]?.args;
    const Preview = specimens[id];
    if (Preview)
      root.render(
        workspace && id.startsWith("workspace-") ? (
          <StoryHost key={id} workspace={workspace}>
            <Preview {...args} />
          </StoryHost>
        ) : (
          <Preview key={id} {...args} />
        ),
      );
  }
  renderExample();
  window.addEventListener("hashchange", renderExample);
}
