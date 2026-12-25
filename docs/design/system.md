# nohmi design system

## Purpose

nohmi helps one person see, decide, and act across their commitments
without hiding where information came from or asking them to surrender control
to an agent. The interface should feel like a well-made personal instrument:
quiet by default, direct when needed, and detailed only at the point of use.

The visual character is soft neutral paper, soft charcoal, flat tonal grouping, and a
monochrome product-chrome scale. It is not a generic dashboard, a collection of
unrelated cards, or an AI chat surface.

## Brand foundation

- **Name:** `nohmi`, always lowercase in product and prose.
- **Pronunciation:** “know me.” This is meaning, not a visual gimmick; never split,
  capitalize, or decorate the name to explain the wordplay.
- **Promise:** “know what matters.” Use it sparingly at brand entry points, not as
  a repeated page subtitle.
- **Posture:** neutral, capable, soft, and direct. nohmi is unafraid of color but
  unopinionated in its use: the product has no signature hue.
- **Wordmark:** the outlined lowercase Baskervville Italic wordmark is primary. The [white n tile](brand-kit.md) identifies the app in launchers,
  authentication and constrained navigation.
- **Auth decoration:** the desktop-only neutral card may tile the static favicon
  glyph at low opacity. Tiles pulse independently with stable randomized delays
  and slow durations; no hover behavior, orbit, glow, or rapid flashing. Reduced
  motion shows a still pattern. A small static logo and wordmark may sit in the
  auth page header, separate from form content. This is a
  contained decorative-opacity exception, not a general product motion pattern.
- **Voice:** use plain verbs, short clauses, and concrete nouns. Sound calm and
  useful, never cute, breathless, mystical, or artificially intimate.
- **Full-page errors:** use the default canvas with a centered short,
  large title, description, and recovery actions, without a foreground logo. The shared fading tile
  pattern may fill the background at subdued opacity; omit navigation branding
  and enclosing empty-state surfaces. See
  [error pages](pages/errors.md).
- **Password fields:** use the shared input-group control with an end-aligned,
  accessible visibility toggle. Recovery belongs in the label row as a concise
  action, not beneath the form or inside the input.
- **Field labels:** use the secondary foreground token and a consistent 6 px
  vertical gap before the control. Inline label actions must not increase that
  row's height. Validation keeps its semantic error color.
- **Placeholders:** use the shared `input-placeholder` token, quieter than labels
  and entered values. Hover and focus restore secondary text contrast against
  the stronger control surface; placeholders never replace persistent labels.
- **Input surfaces:** shared Input, Textarea, and InputGroup use the same opaque
  semantic fill in empty, typed, and autofilled states. The group owns its fill;
  its inner control stays transparent, including on hover. Browser autofill may
  use a flat inset repaint to mask the browser's forced color—never elevation
  or a focus shadow. Clip autofill to text only inside a filled InputGroup.

Navigation lock indicators occupy the inline end of the row, after counts or attention markers.
The shared sidebar metadata slots reserve space so labels, counts, and locks cannot collide.

## Working principles

1. **Start with the material.** Design against the actual records, states,
   constraints, and responsive layout. Do not approve a speculative mock while
   the implemented state is unknown.
2. **One page, one immediate job.** A page declares the decision or action it
   helps the person make. Every visible block must serve that job.
3. **Reveal the next useful layer.** The default view contains the current
   decision, its consequence, and a clear route to detail. Configuration,
   history, provenance, and rare controls are available on demand, never lost.
4. **Visibility is not maximal exposure.** Persistent orientation, source
   identity, capability, freshness, policy, and state remain discoverable.
   Their raw detail does not compete with the person’s immediate work.
5. **Autonomy is visible.** The person can directly manipulate material, see
   what an agent or provider did, and understand when an action is constrained.
   Agents propose and explain; they never turn ambiguity into hidden behavior.
6. **Use fewer, stronger forms.** When a surface contains many independent
   visual treatments, remove structure before adding decoration.
7. **Turn review feedback into a system rule.** A repeated visual observation
   is evidence of a missing constraint. Capture the underlying rule, its
   intended component, and its acceptance check—not merely the local patch.

These principles draw on Ryo Lu’s argument for keeping builders close to the
material and its feedback, rather than becoming passive approvers of opaque AI
output, and on Jony Ive’s emphasis on care, focus, and letting a material’s
properties inform the finished form. See [Ryo Lu’s Compile 2026 session](https://cursor.com/compile),
[his discussion of designing close to code](https://dialectic.fm/ryo-lu), and
[Ive’s discussion of creative process and material form](https://www.mckinsey.com/capabilities/tech-and-ai/our-insights/the-creative-process-is-fabulously-unpredictable-a-great-idea-cannot-be-predicted).

## System grammar

### Page frame

See the [workspace layout architecture](workspace-layout-architecture.md) for
the ownership hierarchy, intrinsic frame sizing, responsive slots, and scroll
contract. Domain content keeps its own spatial or collection layout.

Every product page has these layers, in order:

| Layer | Question answered | Rule |
| --- | --- | --- |
| Orientation | Where am I and what time/context applies? | Keep the page title and current context visible in the app frame. |
| Primary material | What deserves attention now? | Give one primary block the strongest visual weight. |
| Working sequence | What comes before or after it? | Use a linear list, timeline, or queue for ordered work. Independent summaries may use a responsive bento grid while keeping the primary material prominent. |
| Detail | What do I need to inspect or change? | Open an inspector, sheet, popover, or a labelled disclosure from the affected item. |
| History | What happened before? | Collapse by default unless it changes the immediate decision. |

The shell owns one responsive inline page inset. Standard app-bar content and
ordinary route bodies use that same inset so their leading and trailing edges
align across navigation and material. Spatial workspaces that intentionally run
edge to edge, such as Calendar and Mail, may opt out at their workspace frame;
individual pages must not recreate the shell inset with local padding. Settings
uses a centered reading surface with its own page introduction, without a workspace
app bar; see the [Settings layout contract](pages/settings.md).

Primary and secondary top navigation use `--background`, matching the default
page canvas in both themes. Sidebars retain their independent sidebar tone.

`WorkspaceLayout` owns an optional secondary-navigation slot directly below
the primary app bar. Features compose `WorkspaceSecondaryAppBar` with its
`Leading`, `Content`, and `Actions` slots; React context and a portal keep the
controls owned by the feature while placing them in the shared frame. Omit the
bar or set `enabled={false}` to leave no empty row. Its default layout placement
stays pinned below the primary bar and shares the body inset. Spatial Calendar
headers may use `placement="inline"` to retain their own scroll/column alignment.
Compact page-wide actions and view selection should first use the route-owned
primary-header controls slot below. A secondary row is reserved for controls or spatial
headers that need their own width; record-specific actions stay with their records.

### Route-owned primary-header controls

`WorkspaceHeaderControls` lets a route supply a labelled group of contextual controls to
`WorkspaceHeaderControlsSlot` inside its primary app bar. `WorkspaceLayout` owns the slot
context; controls keep their page-owned state, mutations, and dialogs. Unmounting a route
removes its controls. Standalone feature previews render the same group inline.

Prefer this slot for compact page-wide actions and view selection before adding secondary
navigation. Do not duplicate creation in the shell and page body. Keep spatial calendar axes,
large filter forms, and record-specific actions in their appropriate existing surfaces.
Use content-driven wrapping at narrow widths and zoom instead of clipping interactive controls.

### Blocks

A block is a named product pattern with a stable purpose, not merely a rounded
rectangle. Use one of these forms before creating a new container.

| Block | Use for | Default visibility | Surface |
| --- | --- | --- | --- |
| `moment` | The single time-bound thing happening or next | Always open | Flat tonal field, highest contrast |
| `sequence` | Ordered events or material that follows the moment | Always open when non-empty | Open page surface with compact material rows |
| `queue` | A bounded list of choices or commitments | Always open when actionable | Quiet rail with separators |
| `summary` | Capacity, count, freshness, or contextual fact | Inline with its owning block | Text or badge; never a dashboard tile by itself |
| `attention` | A persistent blocker, capability, or safety condition | Open while relevant | Semantic `Alert` beside its affected work |
| `empty` | The deliberate absence of expected material | Only while the owning collection or schedule has no material | Transparent, borderless composition with centered icon, concise title and optional recovery/navigation |
| `detail` | Infrequent controls, provenance, scope, or raw metadata | Closed until requested | `Collapsible`, Popover, or inspector |
| `history` | Completed, revoked, or past material | Closed by default | Labelled `Collapsible` with a count |
| `choice` | A small set of mutually exclusive, previewable preferences | Always open | Shared `ChoiceCardGroup`; the entire card selects the option |

Rules:

- Reserve the selection-indicator space in every state so choosing an option never changes its layout. Anchor information at the block start; when present, place the preview at the inline end and let it occupy the card's available height.

- A page may have one `moment` block. A second elevated primary card is a design
  error unless the page has two genuinely simultaneous primary jobs.
- Do not wrap an entire page section in a card just to create spacing. A block
  earns a surface when it has a bounded action, a state boundary, or needs to
  separate live material from its surroundings.
- A `summary` belongs inside the block that gives it meaning. Counts and badges
  do not become standalone metrics.
- An `empty` block uses the shared shadcn `Empty` composition whenever its
  content fits that structure. Center its icon and concise copy on a transparent,
  borderless surface. Do not add a nested card or dashed box around absence.
- `detail` is progressive disclosure, not a dumping ground. Its trigger names
  the content it reveals, and its closed state still exposes the resulting
  setting or count when that affects the person.
- Preserve source, freshness, capability, and policy as compact metadata on the
  material row or inspector. Do not put provider mechanics in the default scan.
- A `choice` card is one accessible radio button, not a card beside a radio
  button. Its whole surface is the hit target, and its preview shows the result
  rather than repeating the label in prose.

### Shrinking material content

Material-card compositions must let their flex content shrink to the available
inline space before truncating text. Long provider titles must not widen the
mobile layout viewport or displace shell navigation. Preserve the full name in
the accessible label and detail surface. `OccasionCard` owns this constraint for
all-day Calendar previews; verify overflow against the configured device width,
not only `innerWidth`, which mobile browsers may expand with overflowing content.

### Stable choices and controls

Control selection, hover, focus, expansion and highlighting never underline text,
including buttons styled as links and navigation links. Use the shared semantic
foreground/background and focus treatments. Use a semantic link and a quiet row or button treatment for internal destinations.
Reserve underlined prose links for external references. Highlight the entire actionable surface. For a
record with secondary controls, let the primary action cover the row’s remaining space
and keep completion and menu buttons independently focusable. Stack adjacent tasks
in a single rounded group with a divider between rows.

Date-range popovers use `DateRangeControls`: one compact preset row, a single shared
shadcn Calendar, and direct date fields only for Custom. Keep the popover 18rem wide
(bounded by the viewport), with 12px padding and 8px group gaps. Calendar rows have
32px day targets and 4px row gaps rather than stretching into a tall square grid.
Keep only the calendar's labelled month navigation; do not add a second date-summary
or previous/next-period row. Range bands extend from the center of the first rounded
endpoint to the center of the last, continuing underneath their inner rounded edges.
Page-title sentences start-align within the app frame on desktop and mobile. Utilities
and action controls remain end-aligned in their own slot. They share one font size,
line height and baseline, with one normal
word space between each selectable phrase. Only the static page title is semibold;
scope phrases remain normal weight and muted.

Use this contract whenever a setting presents a small, mutually exclusive set
of visual options:

- Anchor control information at the top/start. Do not center it inside a large
  card merely to fill space.
- Reserve the marker, border, and padding geometry for every state. Selection,
  hover, focus, pending, and disabled states may change tone but must not move
  content or resize the control.
- Put the selection marker beside the label at the start edge. Do not float a
  decorative dot in unused card space.
- Treat the card as a two-part composition: **information | preview**. The
  preview sits at the end, spans the available inner height, and communicates
  the outcome without duplicating instructional copy.
- Use the same control family for choices of the same kind. Do not mix pills,
  radios, and cards for equivalent preference decisions on one surface.

### Choosing a disclosure surface

Start with the decision a person came here to make. Keep the record, current state, next action and anything that could change that action visible together. Move supporting material to the smallest surface that lets the person finish their next task.

| What the person needs | Surface | Example |
| --- | --- | --- |
| Compare information while deciding | Keep the relevant values together in the current view | Show the palette swatches beside the preview. |
| Choose one of a few values | Select, radio group or anchored picker | Switch the workspace used in the preview. |
| Inspect optional detail or finish one bounded edit, then return | A named trigger opens a responsive dialog or mobile drawer | “Color values” opens the selected palette’s tokens. |
| Complete a sequence with dependencies | Steps within one surface, with Back and preserved input | Select an account before choosing what to import. |
| Browse, revisit, share or work independently | A destination with a URL and normal Back navigation | “Component library” opens the full reference. |

Reserve inline accordions for a list of peer sections when browsing their headings is the task and pushing the next heading down is expected. Keep ordinary cards and forms stable. Name the trigger after its contents or action. A chevron supports the label. Put steps inside one flow and close or replace a surface before opening another.

Review with the longest content and a narrow viewport. Can someone decide from the summary? Can they predict what the trigger opens? Does the overlay keep sibling controls in place, scroll internally, support keyboard dismissal, and return focus to its opener? Does Back restore the list context after navigation? See the [GOV.UK accordion guidance](https://design-system.service.gov.uk/components/accordion/) and the [WAI-ARIA modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) for content grouping and keyboard behavior.

### Contextual references

- Keep the record, decision, consequence and next action visible. Place optional reference beside the object it explains. A familiar info button can inspect a palette. Give it a subject-specific accessible name, a 44 px hit area and visible keyboard focus. Keep navigation labeled.
- Show the property someone needs to judge. Pair a color swatch with its role and selectable value, a crop with its source image, or a copy edit with its original wording. Use the actual asset or theme token.
- Group details by the question they answer. Put values people compare together. Start with the most common use and reveal rare detail only when it would interrupt that comparison.
- Review the entire path. Identify the subject, open its reference with a keyboard or touch, compare two examples, read their exact values and close back to the trigger. Check mobile and desktop in Paper and Graphite.

### Responsive modal disclosure

Use the shared `ResponsiveDialog` composition for a modal task that must remain
comfortable across app widths. It presents the same content as a centered
shadcn Dialog at desktop widths and a bottom shadcn Drawer below 768 px. Do not
build feature-level media-query branches or maintain separate mobile and
desktop modal content.

Compose its named slots in document order: `Trigger`, `Content`, `Header`,
`Title` and optional `Description`, `Body`, `Footer`, and `Actions`. `Close` may
wrap a secondary action anywhere inside the content. The body alone owns overflow.
The header, footer, actions, accessible title, focus behavior, dismissal, and
mobile safe-area spacing remain stable. A feature may adjust layout through
slot `className` values, but must not replace the responsive presentation,
overlay behavior, or semantic anatomy.

Scheduled routines and full ritual previews are full-screen experiences on desktop and mobile,
with focus isolation and their own routine actions; they are exempt from modal/drawer sizing.
Their Dialog composition removes the primitive's centering translation explicitly. Verify viewport
bounds with the production-built stylesheet as well as development styles: CSS optimization can
fold a standalone translation reset into `transform` without overriding Tailwind's independent
`translate` utilities.

All in-app modal tasks, editors, confirmations, and detail overlays use this shared
composition: centered dialogs at desktop widths and bottom drawers below 768 px.
Do not implement editor side sheets or floating Calendar editor cards. Floating
action triggers remain anchored while their editor opens in the modal layer.
The desktop pet quick-access window is a native window, not an in-app modal.

Overlay height follows content up to the dynamic viewport limit. Long forms scroll
without shrinking their fields; short forms do not reserve empty footer space.
Keep Save/Create and Cancel in a separate, non-scrolling footer at the bottom of
the overlay. Move, archive, lifecycle, and other record-management controls belong
in the scrollable body before that footer. Forms may contain a body/footer pair,
or associate an external submit button with the form through a unique form ID.
Do not nest a footer inside a scroll body or allow a nested form to scroll it away.
The shared overlay owns one horizontal gutter: 24 px on desktop and 16 px on
mobile. Headers, fields, and footer actions start at that same gutter; nested
forms and cards must not add another outer inset. Use 16 px below the header,
16 px of body end padding, and 16 px above the fixed footer. Keep titles
start-aligned, reserve room for Close, and include the mobile bottom safe area.
Drawer overscroll background extensions must not add scrollable blank space.
Nested combobox popups mount within the containing dialog focus scope; Escape
dismisses an open picker before dismissing its editor.

### Mandatory settings action feedback

Settings errors and discrete action feedback MUST use Sonner. Never render notification-test
results, connection-test results, refresh results, or native-action progress/results as inline
paragraphs, status rows, Alerts, banners, or cards. Update one loading toast to its actual outcome;
keep diagnostic next steps in its description. Cached status must not replay action results.
Actual permission/configuration state and field correction/retry controls may remain inline,
but never substitute for a Sonner error. Silent autosave success remains silent.
This requirement overrides the generic contextual-alert guidance below. See [feedback.md](feedback.md).

### Honest capability and feedback states

- Do not surface a navigation item or settings surface to a person who cannot
  act there because of role or capability. If awareness is necessary, show a
  minimal, non-interactive availability state at the affected feature instead.
- A platform-only feature on the web gets a concise availability placeholder;
  it does not expose controls that cannot take effect there.
- Persistent blockers use a semantic inline `Alert` with clear visual severity
  and an action only when that action works in the current environment.
- Transient results—saved, refreshed, copied, or safely retryable failed
  actions—prefer Sonner. Field validation stays beside the input; unresolved
  blockers and essential recovery stay visible beside the affected work.
  Follow the [feedback and validation rubric](feedback.md) to classify the
  cause, choose the surface, and check timing and accessibility.

### Reference surfaces

Settings and Today are the reference surfaces for shared interface rules. Test
every new standard in both before applying it broadly: Settings proves a calm,
deliberate choice; Today proves that the same hierarchy remains useful under
live, time-sensitive density.

## Tokens and composition

Use the semantic tokens in `apps/web/src/styles.css`; do not introduce feature
colors, raw color utilities, or a second spacing scale.

| Concern | Contract |
| --- | --- |
| Type | Follow the [brand kit](brand-kit.md) and [foundations](foundations.md). Use platform system type on native, Geist on web and DM Mono for compact time, date, count, identifier and source metadata. |
| Text | Default UI text is 14 px. Secondary metadata is 12 px or smaller only when it is not required to complete the primary task. |
| Spacing | Use the shared 4 px rhythm. Block gaps are 24–32 px; row gaps are 8–12 px; dense metadata gaps are 4–8 px. |
| Shape | Shared `--radius` owns component roundness. Use cards and controls from `src/components/ui`; do not invent parallel primitives. |
| Color | Primary actions, selection, and current context use the monochrome ink scale. Warning, destructive, info, and success use semantic status tokens only. |
| Effects | The [picture](pictures.md) at the top of an iPhone workspace page is the one illustrated sky. Otherwise no decorative gradients, borders, elevation shadows, blur, glass, or translucent product surfaces. Hierarchy comes from spacing, type, and opaque tonal fields. A surface-colored edge fade with bounded backdrop blur is allowed only when it separates fixed navigation from scrolling content, as in Setup and Calendar. Scheduled routines and full ritual previews fill the viewport at every width, with a bounded question card and full-screen pixel sky. Their dithered atmospheric color transitions are an illustration exception, never a gradient surface for controls or cards; shared cards and dialogs remain flat. The macOS resting ritual card (its own small window) is the one card that sits on a blurred copy of that same sky; its text uses the ritual content tokens and no other card may borrow the treatment. The web Today ritual card is an ordinary flat card. |
| Icons | Icons clarify an existing label or stand in only when the action has a familiar, accessible name. Icon-only actions require an accessible label and tooltip. |
| Navigation | Active navigation keeps the same geometry as inactive navigation and uses the solid form of its icon; inactive items use the outline form. |
| Motion | Motion confirms a spatial change and stays brief. It never conveys the only signal of urgency, completion, or error. Respect reduced motion. |

The main Mac window has a narrow exception to the effects and primary color rules.
Use Liquid Glass for the collapsed workspace switcher, floating chat,
search, segmented navigation, the docked composer and primary creation
or editor controls. System buttons may use the Mac accent and
system type. Keep the expanded rail, profile and sidebar toggles plain. Keep the page
heading on the canvas and place search and actions alongside it when they fit. Avoid nesting glass and retain
opaque cards, messages, dialogs, grids and lists. Keep the web action as the
single focus and accessibility target. Other hosts keep the shared treatments.

Calendar grids use one-pixel `--line` separators owned by the grid container. A
day cell must not add a second coincident border, and current or selected-day
color may not replace the grid surface or obscure its time rules.

### Shared design tokens

`@personal-os/design-tokens` is the single source for values every renderer shares.
It has three levels:

1. **Base values** (`tokens/base.tokens.json`): the color palette and the native
   spacing, radius and touch-target scale. Renderers never read palette colors directly.
2. **Semantic roles** (`tokens/color.{light,dark}.tokens.json`): each role references one
   palette value per theme. The roles are `canvas`, `surface`, `foreground`,
   `foreground-secondary`, `separator`, `primary`, `on-primary`, `focus-ring`,
   `destructive`, `warning`, `success`, `information`, `workspace.{today,tasks,mail,calendar,finances}`
   and `workspace-fill.{tasks,mail,calendar,finances}`.
3. **Shared component roles** (`tokens/task-row.tokens.json`): `task-row-label-secondary`
   and `task-row-status-{open,completed,overdue}` reference semantic roles. Other component
   choices stay in each renderer, where system type, Dynamic Type, contrast, pointer density
   and platform controls may shape them.

**iPhone wins on conflict.** When the web and iPhone disagree on a shared role, the role
takes the iPhone value and the web changes to match. There are no per-renderer value
exceptions in the sources; a test rejects them.

Style Dictionary (pinned in the package) parses the DTCG sources and resolves references for
each theme; the package's generator renders the outputs so one file holds both themes and the
bytes depend only on the sources. Run `pnpm --filter @personal-os/design-tokens generate`
after editing a source. A test fails when the checked-in outputs are stale, when key order
changes the bytes, or when a text role misses WCAG AA (4.5:1 on `canvas` and `surface`;
3:1 for focus, status controls, and identity tints on cards).

| Output | Path | Reader |
| --- | --- | --- |
| CSS variables (`--role-*`, `--task-row-*`) | `@personal-os/design-tokens/web.css` | Web only, imported by `styles.css` |
| CSS variable names | `@personal-os/design-tokens/web` | Web only |
| Typed values (`colorRoles`, `taskRowColors`, `spacing`, `radius`, `size`) | `@personal-os/design-tokens/native` | Expo only, through `apps/mobile/src/theme.ts` |
| Swift (`DesignTokens.Role`, `DesignTokens.TaskRow`) | `packages/design-tokens/src/generated/DesignTokens.swift` | Mac widgets, compiled by `build-widgets.sh` |

`pnpm lint:imports` rejects a renderer importing another renderer's output. Theme preference
stays outside generation: the web toggles `.dark` and Expo chooses `colorRoles.light` or
`colorRoles.dark`; the outputs only carry both themes' values.

The web maps its existing variables onto the roles where the meaning is the same:
`--canvas`, `--surface`, `--content-primary`, `--content-secondary`, `--border-subtle`,
`--primary`, `--primary-foreground`, `--ring`, `--danger` (and so `--destructive`),
`--status-{info,success,warning}`, `--workspace-*-accent` and `--workspace-*-fill`. Web-only
neighbors, such as popovers, selection, sidebars and status tints, stay in `styles.css` and
are calibrated around the shared roles by `scripts/check-theme-token-contract.mjs`. That
contract keeps its contrast minimums; cross-theme balance between two shared roles belongs to
the token source. A row never conveys status by color alone: each status also has a label or
accessibility state.

### Tonal separation

Ordinary surfaces and controls separate through opaque semantic tone, not a
visible resting border. Shared primitives may reserve transparent border
geometry so focus, invalid, increased-contrast, or functional data boundaries
can become visible without layout shift. A legacy `outline` variant names an
interaction hierarchy, not a requirement to draw an outline.

Portalled contextual overlays (menus, popovers, hover cards, and comboboxes) use
`popover` / `popover-foreground`, backed by the dedicated opaque `surface-overlay`
tone. Do not override these with canvas, card, sidebar, or a feature-local border.
Modal dialogs, drawers, and sheets instead use `background` / `foreground`, matching the page canvas. Their headers, bodies, and footers share one continuous surface; do not tint header or footer bands. The scrim supplies separation, and internal cards may use the normal card tone.

`surface-raised` is an in-flow supporting tone, not the overlay token. Contextual app-bar controls retain a quiet opaque
resting fill, and interactive highlights use `control-hover-background` so an
open or hovered control cannot collapse into its parent surface. Avatar
fallbacks use nested neutral tones so the identity boundary remains legible on
canvas, selected, and highlighted surfaces without a decorative border or
shadow.

### Interface copy

Lead each decision title with its workspace icon. Keep all cards on the same horizontal centerline. Only the cards behind the active one have a slight resting rotation. In manager chat, a clear typed answer invokes the same choice as the visible card. Bind it to the decision visible when typing began. Questions and qualified replies continue the conversation.

Flatten workspace reviews into swipeable decisions wherever the user can choose between two concrete outcomes. Show the evidence needed to decide on the card. For a proposed mail rule, show its condition, account scope, actions, timing and current match count. Let the user inspect individual matches inline. Swiping right accepts the reviewed rule and swiping left declines it. Give buttons and typed chat answers the same semantics. On Mac, keep the active question, alternate category and answer controls in the chat dock. Opening a decision must preserve the reply draft and work the same way in the sidebar and picture-in-picture.

Finance decision cards show the transaction and proposed ledger change together. Include the merchant, amount, currency when known, date, and transaction status. Use Accept and Decline for a concrete proposal. Open a category picker or answer form when the person needs to supply a different value or missing information.

Decision cards put the specifics in the question. Use one word per answer button when clear, or a short phrase such as “Keep as is.” For “Move your focus block to 3:30?”, use “Keep as is” on the left and “Move” on the right. Omit yes/no prefixes and details the question already supplies. Keep enough wording to distinguish actions with different consequences.

Copy earns its space by changing a decision. Apply these rules mechanically:

- A page title names the area; it does not need a subtitle unless the subtitle
  establishes scope, live state, or a consequence the title cannot carry.
- When selectors complete a page title, treat the whole line as one short title,
  not a title plus a toolbar. Compose `WorkspaceTitleSentence` with existing
  shadcn ghost Button, Popover, and DropdownMenu primitives; preserve native
  keyboard behavior, visible focus, accessible names, and padded hit areas.
  Only the static page name is bold and title case. Selected phrases use normal
  muted sentence text on the same baseline, with natural word spacing and the
  standard shadcn hover/focus behavior. Title phrase triggers have sentence-sized
  inline padding, normal word spacing, and no chevrons; retain their full vertical
  hit area and accessible dropdown names. Put view, search, filter, and other action
  buttons together at the end.
- Copy review must read every date/grouping combination as a complete title.
  Choose the shortest grammatical phrase that retains meaning: “Spending this
  month by category”, “Spending in September 2026 by bucket”, or “Spending today
  grouped automatically”. Do not expose raw enum labels or add “view”, “group
  by”, or repeated nouns to the sentence. Keep years where omission is ambiguous.
  Menus may retain explicit option names; accessible names identify each selector.
  On mobile, keep this sentence on one bottom row and utilities on the top row;
  let the real workspace search field grow and shrink between identity and the
  end-aligned action buttons. An unusually long scope may scroll within its row,
  never the page. Never hide a selector or spread words across available width.
  Apply this opt-in pattern only when scope naturally completes a title.
- A control label names the option. Do not restate its obvious behavior in a
  helper sentence (for example, “Light” does not need “Use light at all times”).
- Helper copy must answer exactly one useful question: what changes, what is
  constrained, or what consequence follows. If it answers none, delete it.
- Prefer the visible outcome to explanatory prose. A preview is better than a
  sentence when the person can understand the result by looking.
- Use direct verbs, concrete nouns, and short clauses. Avoid filler such as
  “choose whether,” “at all times,” “quiet,” “current,” and the product name
  unless omitting it creates ambiguity.
- The app-frame title is orientation, not a hero. It stays compact; the block
  that owns the immediate task carries the strongest page-level emphasis.
- Workspace-switcher triggers show the workspace glyph without its frame,
  including the compact mobile header trigger. Picker items use unframed outline glyphs; the
  current workspace uses a filled glyph and its colored selected surface.
  in the desktop rail, inactive destinations use neutral outline glyphs and only
  the selected destination uses a filled glyph on its colored control surface, without an icon frame. Preserve the same glyph
  across states; color is reserved for the selected rail destination.
- Desktop account-management actions live in Settings, reached from the bottom of the workspace rail.
  Calendar and Mail source visibility uses shared `AccountSelectionTrigger` with the normal
  icon-action pattern: a layers glyph when all sources are visible, or an accounts
  glyph with the shared selected-count badge for a subset (including zero). No dashed
  outline, plus, avatars or sync ornamentation belongs on this trigger.
  Accessible names retain selected/total scope and attention state; show connection health and
  repair actions inside the existing `AccountSelectionPopoverContent`. Reconnection remains the
  primary action, labeled with the affected source count. Place Mail’s source filter immediately
  after its search field and before sync. Calendar’s count represents visible calendars, while
  Mail’s count represents visible mail accounts. Preserve normal control padding and touch targets.
- Unified workspaces keep destination navigation separate from source filters: destinations belong
  in the sidebar, while the less-prominent source filter defaults to all connected sources.
- Connection management uses the shared `ConnectionCard` slots for identity, status, health
  summary, capabilities, and actions. Keep account identity separate from operational status; state
  the user impact and whether action is required in the summary; keep capabilities grouped; and use
  title-aligned icon actions with accessible labels and hover/focus tooltips for sync, reconnect,
  and removal. ConnectionCard composes the same SettingsRecordContent anatomy as other Settings records.
- Device-local density controls change presentation only. Keep the comfortable view as the
  information-rich default, preserve essential identity and time in compact views, and do not let a
  density choice change query scope or stored domain data.
- Settings uses task-sized Card tiles in the shared `SettingsBento` or `settings-stack`
  layout. Records inside those cards use `Item variant="secondary"` with paired
  secondary surface/text tokens. See [Settings](pages/settings.md) for the full layout contract.
- Settings forms compose shared `FieldGroup`, `Field`, and `FieldLabel`
  primitives. Consent uses a horizontal checkbox field with a separate label
  and description; actual availability stays beside its control, while settings
  errors and discrete action results use Sonner.
- Connected providers use their recognizable service mark when one exists. Do
  not substitute a raw provider identifier; any necessary fallback name uses
  the provider's correct capitalization.
- Combine attributes that answer the same question into one control—for
  example, weather icon + temperature answer “what are conditions now?” Keep
  a neighbouring control when it represents a different action or question:
  location remains its own map control. One contextual popover owns the shared
  detail; do not create duplicate popovers for the combined attributes.
- A live environmental detail surface may use an informative visual header
  when the material itself benefits from it. Weather uses a time-of-day sky
  flat tonal field with condition, temperature, and at most two live facts overlaid;
  the simple explanation stays below. This is a material treatment, not a
  decorative hero applied to ordinary settings.
- A compact location control opens an in-app map preview first. The map’s
  preview itself is the explicit external-map action; never redirect a person
  away from their current work when they only asked to inspect the location.
- Queue labels state the actual scheduling condition (“No due date”), not an
  internally convenient or vague category name (“Anytime”).

### Feedback-to-rule protocol

When a review identifies friction, record it as a reusable rule before closing
the work:

1. Name the observed failure in plain language (for example, “selected cards
   shift”).
2. State the invariant that prevents it (“all choice states reserve identical
   geometry”).
3. Assign the invariant to the shared primitive or token layer, not a page-only
   exception.
4. Add the smallest focused test or live QA check that can detect regression.
5. Update this document and the relevant frontend skill in the same change.

The comments that established the current system therefore remain durable:
selection does not move layout; information starts at the top/start; previews
carry visual explanation; helper copy must earn its place; unavailable actions
are not offered; and permanent alerts are reserved for persistent, actionable
conditions.

### Visual entrypoint truthfulness

Advertising a visual entrypoint promises a designed, task-specific view. Ordinary
reads stay in chat; raw structured output is never the default user-facing visual.
Every advertised MCP App has a typed presentation contract, a useful text fallback,
an explicit malformed-result fallback, and focused narrow-width, theme, keyboard,
and lifecycle coverage. Removing visual metadata is the correct incomplete state;
a generic JSON inspector is not a product preview.

### Agent-owned setup invariant

Once an agent has authenticated, the product must stop treating the person as
an instruction transport. A server-owned plan exposes the current semantic
step, observed evidence, exact authority, required tools, and approval boundary.
The agent performs discovery and draft work, then re-reads the plan after every
state change. The person sees and performs only connection, unresolved choices,
and consequential approval. Hosted skills, copied prompts, and documentation
may explain the protocol, but they never become required setup steps or a
parallel source of completion state.
### Theme equivalence contract

Light and dark are two calibrated expressions of the same interface—not a
light palette with a separate set of dark overrides. `apps/web/src/styles.css`
defines the roles below in both themes. Components consume roles; they do not
choose a color because it happens to look acceptable on their current page.
Dark mode uses lifted charcoal fields rather than near-black planes so tonal
separation remains visible without borders or decorative elevation.

| Role | Purpose | Contrast band |
| --- | --- | --- |
| `canvas`, `surface`, `surface-subtle` | Three distinct neutral flat fields. Their relative luminance may invert by theme. | Separation, not text contrast |
| `content-primary` | Essential reading and active controls | At least 12:1 against `canvas` |
| `content-secondary` | Supporting explanation and metadata needed to act | At least 4.5:1 against `surface` |
| `content-tertiary` | Decorative, disabled, or nonessential metadata | Never the only way to convey state |
| `status-{danger,info,success,warning}-{surface,border,foreground}` | Persistent semantic state | At least 4.5:1 foreground/surface |
| `primary` + `primary-foreground` | The selected primary path and current context | At least 4.5:1 in both modes |

The two modes must stay within one contrast-ratio point for supporting content,
sidebar content, and status labels (two points for primary content). That
allows the material to remain calm while preserving the same reading hierarchy.
`scripts/check-theme-token-contract.mjs` enforces these requirements in
`pnpm lint`. It also rejects raw hex and `rgba()` colors outside the two theme
blocks, so feature work must name a semantic role before introducing a color.

`accentColor` remains a stored compatibility field, but it does not tint product
chrome. The legacy `accent` aliases resolve to the monochrome primary scale so
existing components remain coherent. Color belongs to semantic state or to
user/provider-owned material. The equal-weight material spectrum—rose, coral,
amber, green, teal, blue, indigo, and violet—may distinguish that material, but
no hue becomes nohmi's brand accent. Do not set `--accent`, `--primary`, or
`--ring` independently in feature code.

## Deterministic agent protocol

Agents changing UI follow this sequence before writing code:

1. Read this document, the relevant page specification in `docs/design/pages`,
   `apps/web/src/features/README.md`, and the domain ownership guide.
2. State the page’s immediate user job in the PR/change description. If it cannot
   be stated in one sentence, split the work or choose an explicit sub-flow.
3. Classify each visible group as one of the block types above. Reuse an existing
   block; introduce a new block only with a name, purpose, default visibility,
   state behavior, and documentation update.
4. Compose existing shadcn primitives. Use `Card` with its header/content/footer
   anatomy, `Item` for repeated material rows, `Alert` for callouts,
   `Collapsible` for history/detail, and Sonner only for transient results.
5. Implement all applicable states: loading, empty, unavailable, stale or
   reconnectable provider data, permission/capability restriction, mutation
   pending/failure, and success feedback.
6. Verify keyboard navigation, focus treatment, text truncation, 320 px narrow
   layout, and the normal desktop layout. Test the public behavior, not markup
   internals.
7. Capture the implementation decision in the page spec when it establishes a
   reusable rule. If the implementation contradicts the spec, update one before
   handoff—never leave them divergent.

### Mechanical acceptance checklist

A page change is not ready when any applicable answer is “no.”

- Does the default scan expose one immediate job and no more than one primary
  action?
- Can a person tell what is current, what is next, and whether data is current
  without opening a detail view?
- Are controls that cannot work absent or plainly explained at the affected
  material, rather than enabled and failing later?
- Does feedback follow the [feedback and validation rubric](feedback.md)? Are
  transient results handled with Sonner, field corrections beside their inputs,
  and ongoing blockers or essential recovery persistently discoverable?
- Does disclosure keep the result/status visible and hide only configuration,
  raw detail, or history?
- Can a keyboard user reach, operate, and dismiss every interactive element?
- Does the narrow layout preserve priority rather than simply compress desktop
  columns?

## Design review practice

Review the actual product at realistic data density, not only a clean empty
state. Treat implementation as a prototype: inspect it, identify a concrete
friction, make the smallest change that expresses the intended rule, and verify
the changed state plus its empty/error counterpart. This keeps design close to
the material while preventing local fixes from becoming undocumented patterns.

### Neutral surface and shape contract

The shared theme owns these invariants in both light and dark mode. Canvas/card
separation has a measured contrast floor of 1.16:1; this is a visual hierarchy
budget, not a WCAG text threshold. Overlay/card, overlay/canvas, and overlay/sidebar
separation must each reach 1.10:1. Rail/sidebar tones can stay close. Foreground
text must still meet 4.5:1 on its actual surface, including highlighted results.
Opaque overlay tone, rather than a local border or shadow, provides separation.
Modal dialogs, drawers, and sheets use the shared inverse `overlay` scrim; it
dims the page in both themes instead of becoming a white wash in dark mode.

Primary actions pair `primary` with `primary-foreground`. Quiet hover, focus, and
selection pair `selection` with `selection-foreground`; Tailwind's `accent` pair
maps to this same quiet treatment, including raw CSS `--accent`. Legacy primary
action consumers use `primary` explicitly. Browser text selection also uses the
quiet pair.

Measure row padding from the highlighted surface. Give the label and trailing
chevron equal inline insets and align the group heading with the label. Use the
theme ring for keyboard focus. In a choice group, keep the selected border or
indicator visible when a different control takes hover or focus. Check those two
controls together in Paper and Graphite.

Radius is a length in rem, not a percentage of an element. With the 0.75rem base,
small details use 4px (`sm`), compact controls/menu items 6px (`md`), regular
controls 8px (`lg`), floating menus 12px (base), and cards/dialogs 16px (`xl`).
All scale from the same base; intentionally circular avatars, radio controls,
switches, and floating dock shapes remain round. A small button should not become
a capsule merely because it shares a panel's radius. Page CSS must use these same
named radius tokens for legacy inputs, badges, segmented controls, events, panels,
and sheets. Do not add fixed pixel corners or local radius arithmetic; `999px`
and `50%` are reserved for intentional circular marks, progress tracks, and docks.

Expo Tasks expresses this scale in native points through `apps/mobile/src/theme.ts`: regular
controls use 8-point corners and grouped surfaces use 16-point corners. Shared native
primitives own row padding (16 points), section gaps (24 points), and 44-point minimum
touch targets. Virtualized lists round only group boundaries. System-rendered navigation
and date controls retain their platform geometry, including the approved native Liquid Glass.

The frontend theme owns this contract. Verify Settings search hover/keyboard
focus, cards, and Mail/Calendar account popovers in both themes when changing it.

### Neutral palette direction

Use a neutral grayscale inspired by [Radix Gray](https://www.radix-ui.com/colors/docs/palette-composition/composing-a-palette),
with semantic roles following its [scale guidance](https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale).
This keeps chrome from competing with the four workspace colors. The selected
nohmi values are calibrated to our borderless surface and text contrast budgets;
they are not an unmodified Radix theme or a claim of automatic accessibility.

The canvas, card and text values are the shared iPhone roles. Light mode uses a warm
off-white canvas (`#faf9f7`), slightly deeper grouped cards (`#efeeeb`), and charcoal
text (`#202024`). Dark mode uses a zinc canvas (`#18181b`), raised cards (`#27272b`),
and soft light text (`#fafafa`). Web navigation and overlays use near-neutral steps
calibrated against those roles. Never use pure white or pure black
for app-owned theme surfaces, text, or controls. The theme contract validator
rejects those endpoints. Provider artwork and user-authored material are content,
not sources for theme tokens.

### Floating workspace actions

Calendar's bottom-center action group and Mail's bottom-right compose action share
`FloatingActions` and `FloatingActionButton` (`components/floating-actions.tsx`).
On mobile, Calendar’s closed action group stays bottom-center; other closed action groups
align to the bottom end, with a shared safe-area
inset and 52px surface height. Page navigation uses the same floating action
primitives beside creation actions. The compact workspace switcher always lives
in the top header, never in the bottom dock. Workspace review alerts also live
in the mobile header as a glyph and compact count, keeping the full accessible label.
Unknown counts show an ellipsis and unavailable counts show an exclamation mark, never zero.
Contextual search and filters can occupy a second row. Mobile page sheets contain
page navigation only: account, password, and sign-out controls belong in Settings.
Rows preserve leading icons, truncated labels, and end-aligned metadata with 44px
touch targets.
In the Mac window, primary creation actions float at the bottom right of
the workspace, clear of the agent pane. Use the mobile artwork in a circular
44 px glass control. Tint primary glass with the workspace accent.
Keep the accessible action name and tooltip, and retain
the web glyph when keyboard focus, accessibility or an unavailable native
renderer requires it. Group neighboring floating controls in one AppKit glass container.
Above 900 px keep Calendar view and date in the filter strip. Keep event creation
at the lower right. Expose the action name on hover for icon-only controls.
The trailing title bar group places Search nohmi beside the single chat
toggle. Use the toggle to minimize or restore chat in its previous mode.
The conversation header names the general agent Coordinator. Dedicated Mail
and Finances channels use their workspace name in both modes. The leading
group, beside the traffic lights, toggles the rail and any contextual sidebar.
Mirror these commands in View. When native controls are unavailable, keep
the corresponding in-app buttons accessible. Keep the profile at the foot of the rail or in the header
when the rail is hidden.

On Mac, the same conversation can be docked, floating over the workspace or
minimized. Share the mode, dock width, floating size and corner across
workspaces. Start at the bottom right with the same inset on both edges. Reserve
additional space only when floating controls share that corner. Drag the title
to snap to a corner and resize from the opposite corner. Both handles support
arrow keys. Keep the draft through mode changes. Use the same wooden
agent portrait for a conversation in both docked and floating headers. Keep the conversation and
send destination scoped to their workspace. Use the same input, send button,
record links and decision tabs above the input throughout. Skip empty rows
and preserve meaningful attachments. Follow incoming messages while
the person is at the bottom. Preserve reading position for earlier history
and deep links. Keep texting numbers and setup links behind the information
button. Show workspace decisions in chat once. Keep the decision tab, two choices
and input inside one rounded surface. Grow it upward from the input and
honor Reduce Motion. Move longer evidence to a separate detail view. Link nearby replies with an
elbow and give distant replies a short, outlined excerpt. Only confirmed
activity gets a typing animation.

Today puts weather above commitments by default. Place the heading and
trailing arrangement menu above each card surface. Keep Cards and Edit
beside the Today title. Offer drag and keyboard movement during editing.
Show occupied positions and protect existing pins. The collapsed schedule shows a
natural-height next item, with expansion at the trailing edge of the card
header. Stack vertical task rows on one surface with inset dividers.
After a confirmed completion, sweep a glint from left to right at full row
height. Then close the gap, growing any replacement in the same interval.
Keep completed rows visible when the current view includes them. Skip
completion effects for failed writes and filter changes. Honor reduced
motion for chat, schedule changes and row exits.

Use translucent, rounded menus for web-owned dropdowns with an opaque
fallback for reduced transparency and increased contrast.

The feature owns positioning, safe-area/mobile-dock clearance, and the opened
workflow; the shared block owns appearance and targets. Do not move either action
location merely to standardize its styling.

- Use a 44px square button target, 16px glyph, 4px surface padding, and 2px group
  gap. Both closed surfaces are 52px tall. A single action is circular; multiple
  actions form a capsule. Expanded content uses the shared panel radius token.
- Closed actions use the `primary` / `primary-foreground` pair in both themes,
  without workspace-specific hues or resting borders. Hover and keyboard focus
  use the same foreground-tinted fill. Outside the Mac app, keyboard focus
  also has an inset outline.
- Every icon has an action-oriented accessible name and a delayed tooltip shown
  above the control. Tooltips supplement labels; they are not required to operate
  the action. Preserve normal Tab order, Escape dismissal, and return focus.
- Group styling does not imply ARIA `toolbar`: that role requires the toolbar
  keyboard contract, including arrow navigation. These small action groups retain
  their existing labeled navigation and ordinary button tab stops.
- Calendar retains its date/create/search surfaces; Mail retains its responsive
  compose dialog and draft-preservation behavior. Shared chrome must not absorb
  domain data, submission, validation, or dismissal logic.

The 44px target adopts [WCAG's enhanced target-size recommendation](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html)
(a deliberate usability target, not a claim of whole-app AAA conformance).
Semantics follow the [WAI toolbar pattern](https://www.w3.org/WAI/ARIA/apg/patterns/toolbar/),
and tooltips compose the installed [shadcn Tooltip](https://ui.shadcn.com/docs/components/radix/tooltip).
Verify target geometry, surface/foreground pairing, focus return, and constrained
viewport clearance in both features when changing this block.

### Segmented selection controls

Use `SegmentedControl` / `SegmentedControlItem` from `components/segmented-control.tsx`
for compact, mutually exclusive view/filter/setting choices. This is one shared
composition of the installed shadcn Radix ToggleGroup, not a custom radio implementation.
It owns small control sizing, a quiet secondary track, selection/foreground pairing,
radius, spacing, horizontal layout, and rejection of empty deselection. Feature code
supplies a controlled value, accessible group label, options, and change handler.
Keep options in one row; allow horizontal scrolling when constrained rather than
turning the group into a grid or wrapping it into ambiguous rows. Do not restyle
individual instances or add parallel segmented-button CSS.

Current consumers: Today commitment filters; Calendar Day/Week/Month;
Rituals Morning/Evening/History; Finances budget period; wallpaper layout,
image-fit and backdrop; agent permission presets. Calendar may hide visible labels
at narrow widths while keeping accessible names and tooltips.

Distinct semantics remain distinct: Cash Flow uses shadcn Tabs for associated
panels; ordinary form questions use RadioGroup; menu choices use DropdownMenuRadioGroup;
agent workspace cards retain their richer ToggleGroup composition; bucket and calendar
pickers select domain records rather than fixed view modes. Do not replace these solely
because they also allow one selection.

References: [shadcn Toggle Group](https://ui.shadcn.com/docs/components/radix/toggle-group),
[Radix single selection and keyboard contract](https://www.radix-ui.com/primitives/docs/components/toggle-group),
and [WAI Tabs semantics](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/).

### Sidebar attention and counts

Compose `SidebarItemMeta` beside the standard shadcn SidebarMenuButton and reserve
its trailing space with `sidebar-item-with-meta`. Use its inline mode in the mobile
section sheet. Attention and count are independent: a semantic attention dot,
plus optional muted, normal-weight tabular count. Keep destination labels readable
and truncate them before metadata. Display compact counts from 1,000 upward (1.2k,
1.2m); retain the full comma-grouped value in the accessible description. Show no
count for unknown data, and do not infer urgency from an unread count. Mail,
Finances, and Settings share this composition. This follows the
[shadcn Sidebar badge slot](https://ui.shadcn.com/docs/components/radix/sidebar).

Shared form compositions live in `components/date-input.tsx` and
`components/currency-input.tsx`; Settings owns their value/formatting contract in
[its page specification](pages/settings.md). The date popover follows
[shadcn Date Picker](https://ui.shadcn.com/docs/components/radix/date-picker), and
currency uses [Input Group](https://ui.shadcn.com/docs/components/radix/input-group).

### Searchable entity selection

Use `SearchableSelect` for choosing one existing value from a long list, including Finance categories. It composes the shared shadcn Combobox and accepts value/label options; callers own fetching and entity permissions. The control is an inline editable text field, not a button opening a separate search box. Focusing it opens suggestions beneath the field; filtering highlights the first match, arrows change the highlight, and Enter or forward Tab commits it. Tab moves to the next available control; Shift+Tab leaves without committing, Escape cancels, and unmatched text never creates a value. Mount the popup inside its containing modal focus scope. Keep contextual popup colors distinct from the surrounding page-colored dialog.

### Workspace discovery

Every primary workspace header uses `WorkspaceFinder`: `Search Calendar`, `Search Tasks`,
`Search Mail`, or `Search Finances`. Search spans the workspace, independently of the current
view's filters, selected mailbox/list, visible calendars, and displayed date range.
At every viewport, use the same persistent, rounded filled search field in the
elastic middle of the header utility row. Empty search shows only the glyph;
retain its workspace-specific accessible name and show entered text normally.
Results open in the standard shadcn Combobox popup, with no intermediate dialog.

Group content, dates, settings, navigation, actions, and reviews. Show a useful preview and explicit
archived/completed/hidden context. Support keyboard selection, result-type filtering, bounded
pagination, honest loading/errors, and cancellation. Settings matches reuse `settingsFields` and
focus the field at their destination. Commands only open existing editors or review flows; typing
or selecting a search action never submits a mutation. Search covers synced records without
contacting providers. Keep search text separate from page-list filters and out of telemetry.

Workspace preferences live in four account-owned, revisioned tables. They hold UI preferences,
not duplicate domain records: Calendar default view/weekends and each workspace's archive-search
preference. Account time zone and day hours remain shared; calendars, mail rules, finance policy,
and connection settings remain with their owning domains. Add controls and their searchable field
metadata together. See [workspace search contract](plans/workspace-search.md).

Calendar keeps its view selector collapsed at every width. Calendar and Mail account triggers
show one avatar, a visible/total count, and an overlaid attention or synced marker. Calendar counts
calendars; Mail counts accounts. Use a green circular check when every enabled account is connected and ready or syncing;
use an X when attention is needed or health is unknown. Counts use secondary text. Full identities and recovery actions live in the popover.

Header utility actions align to the inline end with shared icon-button sizing. Calendar keeps Reviews
with its title; view and accounts precede Today, Previous, and Next at the far end. The view menu
contains Day, Week, and Month. At 600px or less, a separate command group in that menu also
provides Today, Previous, and Next while the period buttons yield to the compact header.
Use the floating date control outside the Mac desktop layout. On Mac above 900 px,
the View and Date filters replace the view menu and floating date control.

Calendar week columns flex above an 80px readable minimum, with the time gutter accounted for;
only narrower viewports scroll horizontally. Week tiles use a very subtle alternating tone; Day keeps the page background and Month
reserves muted fill for dates outside the current month. Shared grid rules carry day boundaries
and a solid-hour/dotted-subdivision hierarchy; fills must not overpower those rules or events.
The current-day highlight remains distinct. ScrollArea and native scroll owners share the scrollbar
thumb tokens, thin geometry, transparent tracks, and rounded thumbs. Keep native scroll ownership
where Calendar follow, sticky axes, and drag geometry depend on it; do not wrap those in a second
scroll viewport merely to change scrollbar appearance.

Calendar headers stay borderless; day boundaries begin in the timed grid. Follow today exposes
its active state with `aria-pressed` and the Today highlight token. In Day/Week, a user scroll
that settles near the reachable follow position for 180ms snaps there and resumes Follow when
Snap back to Follow is enabled. Capture ranges are Precise (6px), Balanced (24px), and Generous
(96px); release is at least 96px and always at least 48px beyond the capture range. Use clamped targets on both axes, ignore programmatic
scrolls, and never resume for a displayed period that excludes Today.

Calendar remembers explicit Day/Week/Month selections in account-owned workspace preferences.
Normal entry uses that view and today; automatic Follow defaults on. When disabled, normal entry
starts at midnight without following. Explicit date/view/follow links preserve their navigation
intent. Settings exposes Preferred view, Automatically follow today, Snap back to Follow, and
Follow snap sensitivity; these fields are also searchable. Defaults preserve existing behavior.

Review navigation entry points (workspace headers, sidebar footers, and settings actions) are omitted when the successfully loaded review count is zero. Unavailable counts retain an honest recovery entry. A one-action overflow should be a directly labeled icon button; use an overflow menu only when there is a choice of actions.

### Tasks menus and retained work

Tasks History, Trash, and Archive share the workspace header and content gutters.
Archive uses the collection grid, search, status filter, and recent-update sorting;
scoped retained tasks retain their existing lifecycle actions. History uses a history
arrow icon, Archive a storage box, and Trash a bin.

### Menus and selection controls (all workspaces)

This is an established frontend standard across workspace headers, sidebars, item
menus, settings, and responsive layouts. The shared shadcn DropdownMenu primitives
own layout and selection indicators; features own labels, grouping, and behavior.

| Row intent | Component | Trailing affordance |
| --- | --- | --- |
| Perform an action or navigate to a destination | `DropdownMenuItem` | No selection control |
| Choose exactly one value, such as grouping, sorting, or current view | `DropdownMenuRadioGroup` + `DropdownMenuRadioItem` | Always-visible circular radio; filled dot when selected |
| Toggle an independent option, such as visible row details | `DropdownMenuCheckboxItem` | Always-visible square checkbox; check when selected, dash for mixed state |

Do not implement selectable options as action rows with a manually appended check
icon. Both selected and unselected options show their control shape so the choice
model is understandable before interaction. Use the same semantic control tokens
as shadcn form radios and checkboxes. The menu row remains the sole focusable control
with its native `menuitemradio`/`menuitemcheckbox` and `aria-checked` semantics; never
nest a second interactive input inside it. Independent toggles should keep the menu
open for repeated adjustments; a single choice can close it after selection.

Menus size to their contents within the viewport, scroll vertically when necessary,
and reserve a separate, non-shrinking trailing indicator slot. Leading icons, text,
shortcuts, and selection indicators must not overlap or shift when selected. Long
labels wrap within the available space. Preserve arrow-key navigation, Space/Enter
activation, disabled states, Escape dismissal, and focus return to the trigger.

Use semantic icons for actions and entity choices where they improve recognition.
Separate destructive actions into their own final group with a menu separator and
the destructive variant; do not rely on color alone. Use concise labels without
incidental ellipses, such as “Archive list”; confirmation belongs in the ensuing
dialog. A single action uses a directly labeled icon button with an accessible name
and tooltip rather than an overflow menu. Keep ordinary actions free of radios and
checkboxes.

When changing menus, verify selected, unselected, mixed, disabled, long-label, and
narrow-viewport states, plus keyboard operation. Regression checks belong at shared
composition boundaries so each workspace inherits the same behavior.

Tasks stores explicit sort, grouping, row-detail visibility, and collection-sort choices in the
account-owned `tasks_workspace_settings` table. Returning to Tasks restores these defaults;
explicit URL options take precedence without silently overwriting saved preferences. Save only
user changes, serialize rapid preference writes, preserve unrelated fields, and expose save
failures through shared mutation feedback. An empty row-details selection is a persisted choice.

Tasks Settings exposes the same sort, group, row-details, and collection-sort preferences
as its workspace menus. Mail Settings exposes conversation density and desktop list width.
Both settings catalogs index these controls. Mail stores these layout values in
`mail_workspace_settings`, not device storage; resize events persist the desktop split
without applying it to the mobile single-pane layout. Conversation lists use the page
background and selected rows use the lighter `card` surface token.

Mail conversation readers open at the newest message, with chronological history above.
Use proximity scroll snapping at message starts; allow uninterrupted scrolling inside long
messages and respect the reader's position during background refreshes. Identify outgoing
mail by the user's connected account addresses and label it “You · Sent”; do not infer
ownership from a display name. Incoming/outgoing surfaces use semantic tokens and textual
labels, not color alone. Shared message attachment tiles remain inside their owning message
and show filename, file type, size, and authenticated download actions. Supported safe file
types can be previewed through the shared responsive dialog; see the Mail page specification.

Mail message cards use the `card` surface for both incoming and outgoing mail; direction
remains explicit through sender labels. Message bodies use the full card content width.
The sticky title occupies the same top position for single-message and multi-message threads. A sticky upper-right older-message
control counts messages above the current position and moves to the nearest earlier message.
Hide the control at the beginning of the conversation and respect reduced-motion preferences.

Mail defaults to a resizable split view on desktop and a full-width list/reader flow on
mobile. The saved conversation-layout preference can select the full-width flow on desktop
as well, with Back to conversations returning to the same mailbox and filters. Expose it
in the Mail layout menu and searchable Mail settings. Message cards retain the shared card
radius; small theme-rounded tails align with the sender header on the incoming/start or
outgoing/end edge.

Mail inbox rows adapt to their pane width: wide panes place sender, subject with preview,
message metadata, and date on one scan line; narrow panes stack these for legibility.
Keep compact/comfortable/expanded density preferences and suppress empty metadata rows.

Collapsed sidebar review entries follow the shared icon-only menu-button geometry: hide
both text and inline count, center the review icon, preserve its attention surface, and
expose the complete review count/status through the shared tooltip and accessible label.

### Icon action tooltips and workspace creation

Every icon-only button must expose an action-oriented accessible name and a shadcn tooltip
on hover and keyboard focus; a native `title` alone is insufficient. Use the shared
`ActionButton` for icon-sized buttons, including buttons composed with menu/popover triggers
or links. Existing explicit Tooltip compositions may remain; do not nest duplicate tooltips.
Audit desktop and mobile top-navigation controls whenever adding a workspace action.

The Finances plus action offers Transaction or Account. Account creation then offers bank
connection or manual tracking, without duplicate creation buttons in the Accounts header.
Transaction filters use the same responsive dialog/drawer pattern as Tasks, with compact
header filter and sort buttons. Sort choices are radio menu items; clearing filters preserves
unrelated URL state. Workspace-wide search remains the shared workspace finder.

Top-navigation filters use the shared data-view filter treatment below. Applied-filter counts exclude sort/display preferences; keep full accessible labels.

### Key metrics and monetary entry

Use shared `KeyMetric` cards for scalar summaries. Choose fitting or wrapping cards when all
values need simultaneous comparison. Finance's `KeyMetrics` uses a compact horizontal shadcn
Carousel rail as specified in [Finances](pages/finances.md), with conditional chevrons and looping
navigation when cards overflow. Compose the shared Card anatomy and retain honest unavailable states. Dollar amount entry uses `CurrencyInput`
with a canonical decimal value; percentages, counts, and durations remain ordinary numeric inputs.

Compact financial KPI values retain the full amount for hover and assistive technology. The Finance
metric rail never wraps into an orphaned second row; all cards remain reachable by touch and keyboard.

### Workspace preference ownership

Persisted workspace defaults resolve in the domain/API contract, with one typed shape per workspace.
Settings controls and contextual Display menus use the same serialized save path and cache identity.
Explicit URL choices remain temporary overrides. Device-specific shell geometry remains local.
Tasks can save a default capture list and whether completed tasks appear in container views; explicit
placement, lifecycle views, and URL filters take precedence.

### Title icons

Use the semantic identity glyph beside a workspace title. Size a leading title icon to the title font size and center it within the first line box. Wrapped lines align with the title text. The web pattern is `.title-with-icon`. On native, give the icon a first-line-height wrapper. Decorative glyphs share the title’s accessible name through the text alone.

## Sound outside the app

Desktop overlays, active cards, pets, and rituals must use the shared Earshot
sound pack and interaction semantics in [feedback.md](feedback.md#shared-desktop-sound-pack).
Treat audio, motion, mute, and volume as shared frontend behavior, not feature-specific decoration.

### Card surfaces and action hierarchy

Nested shadcn Items use the secondary surface, visibly distinct from their containing Card
in both themes. Default and outline Items inside Cards inherit the secondary variant.
Primary buttons invert the neutral surface: dark fill/light text in light mode and light
fill/dark text in dark mode. All shared Button sizes use pill radii (icon buttons are circles).
Card-header icon actions use ghost styling; labeled actions use primary styling. Destructive
actions retain their semantic treatment. These rules belong to the shared primitives and theme.

Card headers, bodies, and footers share one continuous Card background in both themes;
header and footer primitives do not add separate surface fills. Nested Items retain their
distinct secondary surface.


### Flat settings editing

The accepted settings direction uses small secondary section labels above subsection
Cards and concise divided rows with trailing values. Simple values edit in place
without chevrons or dialogs; radios, switches, and checkboxes operate directly.
Use a larger editor only for configuration that needs it. Headers and their icons
are optional in component APIs; page introductions remain visible by default, with
Profile’s in-card identity as the explicit exception.
Preserve keyboard interaction, drafts, validation, and phone consent/verification.
See [the settings contract](pages/settings.md#flat-settings-rows-and-optional-headers)
for details and scope. All Settings routes use the shared layout and scoped control
compositions, while domain-specific records and workflows retain their semantics.


Settings composition follows the [typed decision model](pages/settings.md#platform-agnostic-settings-model):
preferences, state, records, navigation, and commands have distinct interactions.
Keep visual grouping shared and persistence domain-owned. Reference native platform
patterns for hierarchy and behavior without importing their artwork or overriding
nohmi's arrow/chevron, feedback, accessibility, and ownership contracts.

Card spacing belongs to the shared Card slots: Header, Content, and Footer use
the same padding token, with no additional root gap or vertical padding. Content
omits top padding when a header exists and bottom padding when a footer exists,
so adjoining slots provide one spacing interval rather than doubling it.

Text buttons that trigger menus or popovers retain the shared Button size padding.
Do not strip their horizontal padding to make them resemble plain text: the hover,
expanded, and focus surfaces must surround the label with the same breathing room
as other controls. Use a quiet semantic foreground for lower-priority navigation
while preserving this geometry; icon-only buttons use the standard icon size.

## Flexible data views and filter controls

Use shared `FilterTrigger`, `FilterChip`, `SortTrigger`, `DataChoice`, and `FilterBar`
from `components/data-view-controls`. Dataset filters have a leading filter glyph;
unconstrained defaults are quiet dashed triggers with a plus, applied constraints are
filled secondary chips. Applied filters precede inactive controls in DOM and keyboard
order. Sorting has its own glyph and radio menu; it is not an applied filter. Keep
view switches, grouping, and default-setting editors distinct from dataset filters.
Existing advanced forms retain draft/apply behavior and domain-specific choices.

Bound toolbars rather than adding an unlimited horizontal strip: show a small set
(two on mobile, five on desktop), then a searchable More Filters dialog/drawer.
Retain full accessible names when visible labels truncate. Long option sets need a
searchable combobox; short mutually exclusive lists use shadcn radio menus. This
shared treatment applies to Tasks, Finances, Reviews, Today, workspace search, and
Calendar/Mail account-source filters. Preserve their URL and saved-preference contracts.

Use `components/data-table` for configurable record views. Ritual History is its
first consumer: desktop has shared shadcn table anatomy and full-width row dividers;
mobile has labelled stacked records with the same fields and detail actions. Offer
column visibility/order/width, density, wrapping, and reset through Table Options.
Persist only layout preferences on the device, scoped by account. Table configuration
must not mutate underlying records or reduce audit evidence to editable generic CRUD.

Keep search/filter/sort on the server before cursor pagination. Reset cursors when
criteria or page size changes; request only a bounded page (10/25/50/100 for history).
Do not imply that sorting the loaded page sorts the full dataset. Selection and CSV
export explicitly cover the current page or selected rows on that page, use visible
columns in their chosen order, and escape spreadsheet formula text. Keep history
answers and interaction evidence accessible through row details, with outcome,
required/optional completion, and confirmed snoozes available as separate columns.
Do not promise arbitrary unlimited data in the browser: bounded requests, responsive
filter overflow, and local table scrolling are the scaling contract. Background layout
saves are silent; storage/download failures and download initiation use Sonner.

Keep record-table chrome outside the table surface: a quiet contextual caption and
secondary overflow menu sit above the card; the card begins with column headings.
Put Export and Table Options in that overflow menu rather than exposing parallel
buttons. Selection actions appear only after selection; select-all lives in the
table header (mobile offers Select Page in the menu). Show the result range once
in a compact pagination footer alongside page size. Avoid repeating row counts or
creating a second header band inside the table card.

For compact record toolbars, keep the shrinking search input, one Filters trigger
(with an applied count), and an icon-sized Sort trigger on one row, including mobile.
Use `FilterBar collapsed` to put all criteria in its searchable responsive dialog.
Table Options must fit the dialog width; allow vertical scrolling only, shrink
labels/controls, and never require horizontal scrolling for configuration.

Reorderable lists use the shared `ReorderHandle`: the same leading grip glyph,
ghost button, grab/grabbing cursor, and handle-only pointer/touch drag. Up/Down
arrow keys on the focused handle provide the equivalent reorder action with bounds.
Use Motion Reorder groups/items with quiet shared drag-state treatment, preserve
input/row-action interactions, and avoid separate up/down action-button pairs.
This list pattern does not replace spatial event dragging in the calendar.

Mobile table records need a distinguishing title, not just the desktop first-cell
label. Combine the object name with meaningful identity context such as its date;
keep that title first even when desktop columns are reordered. Avoid repeating
title metadata as a separate field. Ritual History uses “Evening Ritual · date”
above four default details: Status, Required, Optional, Snoozes. Extra configured
columns remain available. Desktop keeps the ritual name and date in separate columns.
Use DataColumn `mobileCell` and `mobileHidden` for this domain-owned presentation.

When dataset actions sit beside a search field, append them inside its shadcn
InputGroup using `SearchDataControls` (inline-end addon and InputGroupButton).
Use icon-only triggers with full accessible names/tooltips, an applied-filter count,
and a secondary selected treatment for a non-default sort. Avoid separate floating
pills, repeated borders, or another toolbar row. Filter dialogs keep readable labels.
This follows the app’s existing Calendar and Settings input-addon action pattern.

Read-only calendar dates use the shared `DateDisplay` and `dateDisplayLabels` helpers.
Use `Oct 25, 2026` for the calendar form. Default to Today, Yesterday, or Tomorrow
within one calendar day in the relevant time zone; farther dates default to the calendar
form. Clicking or keyboard-activating a date toggles to its relative day count and back.
Date-only values preserve their written day, and toggles never open their containing record.
Keep editable dates in the shared date input instead.

Tables default to Compact density. Desktop cells use small consistent vertical
padding and grow for actual wrapped content; never stretch rows to fill the page.
Mobile records keep a distinguishing title above a tight two-column detail grid;
in Compact density, short labels and values share a baseline rather than consuming
two lines per field. Omit duplicated metadata, keep long text bounded with details
accessible, and retain Comfortable spacing and wrapping as explicit user choices.
Density must preserve readable labels, meaningful identifiers, keyboard focus, and
usable touch targets; it does not mean shrinking type or removing necessary context.

Column reordering uses rounded shadcn Item anatomy with a quiet secondary surface
for hover/focus/drag, preserving text color and avoiding bright rectangular inversions.
Never use a foreground/content token as a dragged-row background. Compact mobile
status cells may use `CompactStatus` glyphs, retaining a label on tap/focus and an
accessible name; desktop retains text badges. Counts use `CompletionCount`: the
completed and total use the same normal text size and color.
CSV values remain plain ratios and full status labels.

Treat mobile table rows as composed records, not wrapped desktop columns. Build an
identity block with a prominent name and subordinate distinguishing context (date,
account, or identifier), then cluster related facts in a deliberate reading order.
Keep each short label close to its value; avoid distributing unrelated facts across
a grid solely because they were adjacent columns on desktop. Use `mobileOrder` for
domain-owned grouping while preserving desktop column ordering and visibility.
Ritual history groups Required + Optional completion first, Status + Snoozes second.
Keep the title/date together and omit repeated metadata. In progress ratios, make
completed and total the same normal text, separated by a spaced slash. Compact
density minimizes unnecessary spacing without flattening identity and detail into
one undifferentiated line.

Search action sections and filter forms: keep filter and sort in separate appended
sections divided from the search input and one another. Use standard action-count
badges for active filters/non-default sorting; no inline count text or standalone
floating pills. Filter dialogs use the standard search InputGroup above flat Settings
Field rows with full-width dividers and plain end-aligned values; avoid filter-chip
controls inside the form itself. Mobile metadata uses consistent text size/line height
and a predictable value column per group. Completion ratios are plain “done / total”
text without different sizes, colors, or weights within the ratio. This replaces
earlier experiments with subordinate denominators and undivided search actions.

Settings value columns reserve up to the standard editor width, capped at 60%
of the row on narrow surfaces. Keep editor-width tokens as lengths and constrain
the row track, so nested controls do not repeatedly shrink a percentage width.

Search action dividers use the surrounding body/background color. Count badges
are circular and paint above dividers and every button hover/focus/selected surface;
never clip the badges themselves at input or action boundaries. The joined action
surface inherits the search group’s outer end corners and clips state fills there;
keep counters inset within each action and portalled menus/tooltips outside that
clip. Check both the single-action and filter-plus-sort compositions. Keep hover and keyboard focus visible
without covering the badge. Every sort option has a direction/field icon; filter
options get domain icons when meaningful (dates, morning/evening, statuses). Filter
value triggers retain standard horizontal padding in idle, hover, focus, and open
states; plain text styling is not zero-padding button styling.

- Joined search actions use stable inset separators independent of hover/open backgrounds, consistent hit areas and inset keyboard focus. Count badges stay above state surfaces. Rows open from their non-interactive area; checkboxes and other embedded controls retain independent actions, with a primary keyboard-accessible opener.
- Historical detail views separate a compact outcome summary, numbered question/answer pairs, and a single chronological activity log. Retain draft and action-outcome evidence; align timestamps separately from content. Nearby calendar dates use Today, Yesterday, or Tomorrow in the relevant time zone, with explicit dates farther away.

### Data-page state and recovery contract

The purpose of a table/data page is to find, compare, and inspect records. Its chrome
must serve that job in the current state, rather than remaining visible merely because
the populated table uses it. State is scoped to the affected dataset, not automatically
the whole page. Domain owners supply truthful copy and recovery actions; shared owners
supply layout and interaction through `data-view-controls`, `data-table`, and
`data-view-state`. This contract is accepted; Ritual History is the reference consumer,
not evidence that every existing data page has been migrated.

| State | Material and explanation | Useful controls |
| --- | --- | --- |
| Initial loading | Bounded Skeleton rows and an accessible busy label; no premature zero count or empty message | Keep navigation and entered criteria; withhold export/selection/pagination until rows exist |
| Loaded records | Compact flat table or deliberately composed mobile records | Joined search/filter/sort, contextual selection, overflow options, one pagination footer |
| No matches | Name the query scope; never imply the whole account is empty | Keep editable search/filters and an explicit clear/broaden action |
| Empty period | Name the date-range scope; earlier records may exist | Keep period navigation and an all-time/broaden action |
| Confirmed empty collection | Quiet Empty title plus at most one useful sentence | Offer create/connect/setup only when that is the actual next step and permitted; do not invent an action for read-only history |
| Initial load unavailable | Distinct availability/retry region, never an empty result or a success-zero count | Keep criteria/navigation; safe Retry with pending/disabled feedback; announce the error via Sonner in settings |
| Refresh failed with cached data | Keep last available rows; announce failed refresh in Sonner without inserting layout | Keep inspection and scope controls, with Retry in the toast; withhold operations that require confirmed current state |
| Access denied / expired session | Follow authoritative permission/session recovery; remove denied cached material | Sign in or request the correct access when supported; do not claim Retry alone repairs permissions |
| Empty later cursor page | Do not infer a globally empty collection | Retain Previous Page or another bounded recovery path |

Use shared shadcn Empty composition for successful absence and Skeleton for loading.
Empty views omit table headings, row selection, Export, Table Options, Sort, page size,
page counters, and meaningless “0–0 of 0” summaries. Keep any control needed to broaden
or undo the current scope. Do not hide a search with entered text or active filters in a
way that traps the person; changing state must not silently clear them or saved layout.
A clearly named “Show all history” action may explicitly clear view criteria without
altering records. Navigation and escape remain available. Do not automatically create,
connect, enable, delete, or reset user preferences as an empty/error recovery action.

One title identifies the state; add a concise sentence only if it explains scope or the
next step. Avoid duplicate date/count/status copy, giant illustrations, multiple cards,
redundant disabled controls, and generic instructional essays. Keep the same hierarchy
and actions on mobile, allow text wrapping, and keep skeleton/empty height bounded rather
than stretching it to fill the screen. When filtering removes a focused transient control,
retain a sensible focus target; primary recovery actions need visible keyboard focus.

Query failures are not evidence of absence. Preserve criteria, drafts, column preferences,
and valid cached records across retry; recovery must restore the populated view without
requiring a reload. Never show raw server diagnostics. In the signed-in app shell, retryable
read failures use the shared recovery queue defined in [feedback](feedback.md): account verification
first, active data reads next, snoozable connection reminders last. The desktop dialog/mobile
drawer remains open through retry until authoritative success. One manual retry owns one
loading-to-error Sonner toast; suppress duplicate read-error notifications beneath the gate.
Outside that shell, initial unavailability retains bounded recovery in its content area and cached
refresh failures retain the toast retry fallback described above. Never insert new availability rows,
alerts, or banners into workspace/navigation/sidebar layout. Access and correction responses keep
their specific recovery flows; full-page route errors retain their separate ErrorPage contract.
Do not claim a refresh succeeded before the authoritative query returns. Keep export and
selection scope honest during partial, stale, or paginated views.

Verify state transitions as well as screenshots: populated → no matches → broaden →
populated; initial failure → retry → recovered; retained data → failed refresh; pending
requests; mobile and keyboard recovery. Tests must assert absence of irrelevant chrome,
preserved criteria, Sonner delivery without duplicate error copy, and no accidental mutation.

A recovery action must restore the controls appropriate to the recovered state. Never use
one-way presentation flags to hide a toolbar after an empty state. In period-based views,
keep the current scope visible in All Time as well as bounded periods and provide an
explicit return to the default period. Returning rows restore Sort, Table Options,
selection, and pagination; clearing criteria does not reset layout preferences.
Collection initial-failure branches must render recovery, not just a toast and a blank
region. Hide zero-count badges when they merely repeat absence, and never derive a zero
from an unavailable inventory. Verify these branches on each consumer, not only the shared
component. Data pages include read-only activity and history, record lists such as Goals
and Motives, account/source inventories, and permission-scoped device/credential lists;
they share state behavior without being forced into identical table or CRUD layouts.

When a collection depends on several independent sources, absence requires successful
reads of every source that contributes records. Pending or failed account/credential
reads cannot establish zero. Retain valid nonempty cached material with recovery, but
do not restate a cached empty result as current absence after a failed refresh. Empty
creation paths should not duplicate identical header and body actions.

Applying the data-view standard means checking the populated composition as well
as shared absence/recovery components. Activity uses the same joined toolbar,
compact table/mobile records, options, and bounded pagination. When only a bounded
recent API window is available, label that limit honestly; local filtering and
pagination do not imply access to older records. A shared error component alone
does not make a legacy feed conform to the complete table pattern.

### Anchored mobile navigation menus

Mobile workspace navigation uses the shared `FloatingActionSurface` with the
hamburger glyph. Calendar and the navigation menu share the persistent layout
surface, spring transition, entering/exiting content, and reduced-motion policy.
The shadcn Card menu expands from the floating anchor and contracts back into it;
keep navigation within a bounded scrolling panel. The panel retains the floating
button’s primary surface/foreground palette, including contrasting selection and
hover tones. Use the same compact density on every workspace/page: a menu up to 18rem wide
(and at most viewport width minus 2rem), 8px content padding, 20px section labels,
zero gaps between rows, 44px navigation rows and close targets, a sticky header, and
contained overscroll. Cap height at the smaller of 72dvh and 36rem; scroll longer
menus internally. Keep meaningful section names, icons, selected states, and
counts, but omit redundant headings such as “Pages” under the workspace title.
Do not shrink text or touch targets to achieve density; remove excess space.
Workspace search fields use a pill radius and a secondary
surface close to the page color, preserving distinct hover/focus states. Across
Calendar, Tasks, Mail, and Finances, search is the elastic filled middle of the
header utility row. Its empty state shows only the search glyph, with no visible
placeholder; retain a workspace-specific accessible name and show typed text
normally. Keep the same combobox mounted across viewport changes.
Escape, outside interaction,
the close control, and destination selection dismiss it; restore trigger focus.
This non-modal navigation surface leaves the page available. Transaction and
editing dialogs retain their own confirmation and modal semantics.

### Shared workspace header rows

Adopted direction (October 25, 2026): the shared `WorkspaceAppBar` owns title,
utility, and attention placement across Finance, Tasks, Calendar, Mail, and Today.
Independent workspace overrides previously produced different title scales, hit areas,
and extra toolbar rows. The common header makes scope and actions predictable.

- Desktop places identity and the title sentence above flexible search and page controls.
  At 900px and below the utility row comes first and the title sentence spans the second row.
- Header action targets are 32px on desktop and 44px on mobile, with 16px icons,
  4px action gaps, shared pill geometry, and 12px labeled-action horizontal padding.
  Controls in the mobile View options popover retain the same mobile geometry.
- Mobile titles share 17px type, 600 weight, 1.5 line height, and start alignment.
  Scope selectors inherit the title typography and highlight the full trigger. Long
  phrases wrap rather than requiring an undisclosed horizontal scroll.
- Tasks places its view selector in the title; Calendar completes its date with
  the selected view; Mail exposes its current mailbox view in the title. Finance
  retains its selectable period and scope phrases. Today remains a plain date.
- Search and frequent controls remain in the utility row. Tasks groups sort/display
  and container options, and Mail groups sync/layout, under mobile View options.
  Page-owned controls use the shared header portals and preserve their existing
  URL, preference, recovery, and action semantics.
- Mail's conversation actions appear only with a selected conversation. Spatial
  calendar axes and record-specific actions remain beside the material they control.
  The floating mobile create/navigation controls retain their existing ownership.

Verify header geometry at 320px, 390px, and desktop widths, including title wrapping,
keyboard-accessible selectors, and retained account/search filters. Automated geometry
and interaction checks establish implementation behavior, not user comprehension.

### Interface writing

Name the action or outcome. Keep the detail that changes the decision. Preserve user-entered text and provider names. See the [brand voice examples](brand-kit.html#copy).

### Mobile header controls

On mobile, header controls use a 44px square target. Account filters collapse their
visible count/plus decoration while retaining the complete accessible label.
The mobile app bar pairs a frequent destination with sidebar sections, without a generic More menu.
Section tabs open URL-addressable landing pages with the domain's existing
navigation rows, live counts, permission rules, and child destinations. Child pages
highlight their owning section. Browser Back returns through that navigation path;
resizing or refreshing a section URL must keep it usable. Tasks uses Views, Pinned,
and History, with a direct Today shortcut; Finances uses Money, Planning, and Manage,
with a direct Overview shortcut; Settings uses Account,
Personal, Workspaces, and App; Mail pairs Inbox with Mailboxes. Today and Calendar do not gain
redundant section tabs. Calendar uses its sentence title for view selection outside the Mac desktop layout.

Floating creation controls and any accompanying date picker stay at the bottom. When section tabs
are present, the shared `--floating-action-bottom` places their surface 12px above
the 72px app bar, including its safe-area inset. Without tabs they use the normal
bottom inset. The app bar and content clearance share the same footprint; do not
relocate primary creation into the top header or use workspace-specific offsets.
When upper and lower navigation are both present, organize by scope by default:
workspace identity, switching, search, and workspace-wide attention belong above;
page titles and controls that affect the current page belong below. End-align page
controls such as filters, sorting, table presentation, and view changes, alongside
the page title rather than beside workspace search. Search remains in the upper
navigation even when its results are scoped to a workspace.

This hierarchy applies on mobile and desktop. It is a placement default, not a
requirement to add another bar. Space constraints may collapse controls into a
labelled menu or adjust their placement; preserve clear scope, accessible targets,
and stable bar heights. Do not duplicate controls across navigation levels. Primary
creation retains the bottom-right floating anchor described above.

The lower navigation here means the lower header row, not the viewport-bottom
section tabs. Shared header slots separate workspace controls from page controls;
keep the page title start-aligned and its controls end-aligned. In the Mac app, align title, search, page actions and utilities in one
64-point header when space permits. Use a shorter calendar date range
before moving controls to another row. On the web, desktop titles occupy
the upper row with search and page controls below. Mobile reverses that order.
In browsers, compact linked ancestor breadcrumbs sit above the page title within the existing
44px title row. Show workspace and applicable section/parent destinations;
the title identifies the current page without repeating it in the breadcrumb. Settings
uses the same responsive title/search arrangement. Breadcrumbs use the tertiary content
tone and normal weight so they remain subordinate to the title. Links retain hover
feedback and use a foreground/secondary-surface cue for visible keyboard focus.
Breadcrumbs never increase bar height.
When the rail is hidden without a sidebar, leave the leading edge clear for
the floating workspace icon. On Mac use the same switcher geometry on Today,
Calendar and pages with contextual sidebars.
Spatial calendar axes and mail message actions retain their domain context below
the shared header. Today may retain its compact single-row orientation.

Primary and secondary top app bars use `--background`, matching the page body
in every theme. Collapsing the sidebar must not hide the header review count or
change its hand icon; only the available header width controls its compact layout. Their control groups share a 4px gap and title scope
phrases inherit the shared title typography. Table rows and internal card/settings
separators use the page background color; input and focus borders keep their own tokens.
Creation controls stay bottom-right at every viewport, including Transactions.

Mobile app tabs and shared floating action pills use the same
`--navigation-surface`: the theme's card tone at 84% opacity with a 20px backdrop
blur, with action icons in the owning workspace accent and supporting text using the
normal semantic foreground. This explicitly approved navigation
exception applies to `.floating-actions`,
`.workspace-dock.workspace-app-tabs`, and the decorative
`.workspace-app-bar-backdrop` sibling; ordinary cards and expanded editors retain
their opaque surfaces. Keep the app bar's chrome wrapper transparent so it does
not block the backdrop effect.
The pill has no border. A pointer-transparent, full-width bottom layer gradually
fades and blurs scrolling content around it, with a masked top edge and safe-area
coverage, so the glass does not end abruptly at the pill's outline.

## Loading and material reveal

[Loading and motion](loading-and-motion.md) owns region skeletons, cached refresh,
progressive reveal, shared transition tokens and reduced-motion behavior. Shared
absence surfaces use centered Empty media without a dashed enclosure.


### Shared workspace chrome refinements

Workspace app bars have equal start/end insets. Compact filter triggers use the
shared `FilterTrigger`: a ghost icon action with no resting border or plus, and
an applied-count badge only when constrained. Text choices inside filter forms
retain their labels. Reviews live in the top-right frame for Calendar, Tasks,
Mail and Finances, with one shared hand action that collapses to an icon and count
badge when its available container is narrow. Do not duplicate it in sidebar footers.

Contextual workspace sidebars use the body background. Selected destinations use
the owning workspace's semantic accent and tint. In the workspace picker, selected
identity has two lines with the glyph aligned to its title. Workspace settings are
separate adjacent menu actions with a quiet separator, never nested in the destination
link; the current marker is text rather than a checkmark. Today has no dedicated
workspace settings destination.

All workspace discovery menus share centered search anchoring, consistent item
padding, leading semantic icons, and divided groups. Omit redundant scope prose.
Result-type choices stay within that menu so choosing a type cannot dismiss discovery.


The desktop primary app bar sits above the page body. The contextual sidebar
and resize handle use the full height of the workspace beside it.
Native desktop windows omit breadcrumbs. Hide the centered Mac window title
while retaining its accessible name. Show one page title that identifies the
destination on its own. Distinguish shared destinations, such as To Do List
in Tasks and Conversations in Mail. Preserve user-named projects and lists. Sidebar groups
start at the top without a heading. When the rail is hidden, leave room
for the workspace switcher above the first group. In a collapsed sidebar, center
one icon per 40 px target, name it on hover and keyboard focus, and omit
empty groups. Keep only one active item. Hide unknown and zero counts,
cap positive counts at 99+ in the lower corner and reserve the upper
corner for attention or lock state. Retain exact accessible counts. The full-height rail and docked chat keep
their own columns. Phones retain the shared two-row header. All compact action
counts, including Reviews, use the shared badge's bottom-right anchor.
On Mac, pin the primary view above the scrolling sidebar in the workspace
color. Mail uses Inbox, Tasks uses Today, and Finances uses Overview.
Under Today pair All with Upcoming. Under Overview pair Spending with
Activity. Show each link once, keep its count and route, and use a stronger
fill for the current destination. In the collapsed sidebar, keep these
destinations first in a single column of centered icons.

Give Projects and Lists their own collapsible sections in Tasks and give
managed Mail lists a separate section. Show pins first with a pin glyph,
then up to three recently opened destinations with a clock, followed by
the remaining entries. Show a destination once. Opening a project does
not count as opening its parent list. Tasks uses workspace pins. Store
Mail pins, recent visits and disclosure choices per server and account
on this Mac. Keep names and message contents out of these preferences.

In the Mac app, indicate selection with fill and keyboard focus with
underlined labels, icon emphasis or a change in surface tone. Avoid
focus rings on nested controls and their containers. Retain field errors
and system accessibility overrides.

Tasks view counts represent each destination's unfiltered scope; collections count
visible containers and history/trash count their actual records. Mail counts represent
conversations in the chosen account scope, with drafts following the existing owner-wide
draft view. Count complete datasets on the server, never the length of a capped page;
unknown totals remain absent rather than becoming a fabricated zero.


### Navigation jobs across screen sizes

The following user stories guide the navigation trial; they are product hypotheses,
not claims from user research. Shared shell navigation owns the mechanics, while
each workspace owns its destinations and permission rules.

| Surface | Mobile opening task | Desktop opening task | Navigation consequence |
| --- | --- | --- | --- |
| Today | See the next event and finish a task between commitments. | Orient before starting work and open the relevant record. | Start with current material; no extra section bar or duplicated create menu. |
| Tasks | Capture something quickly or find what is due today. | Triage inbox, organize lists/projects, and plan upcoming work. | Direct Today tab alongside Views/Pinned/History; keep desktop sidebar destinations and bottom create. |
| Mail | Read/reply to a message, then return to inbox. | Triage multiple conversations and search across accounts. | Direct Inbox tab plus Mailboxes; preserve account scope, reader back navigation, search and bottom compose. |
| Calendar | Check availability, choose a date, or add an event. | Compare days/weeks and resolve overlaps. | View selection in the title, date/create at bottom-right; no redundant view tabs. |
| Finances | Check the overall picture or inspect a recent charge. | Review transactions, plan a budget, and inspect cash flow. | Direct Overview plus Money/Planning/Manage; desktop sidebar preserves one-click destinations. |
| Settings | Find and change a specific preference or connection. | Configure accounts, permissions, and workspace behavior. | Four stable groups with searchable settings on both group and child pages. |

Section pages retain workspace search and review access rather than becoming navigation-only
dead ends. Direct Inbox navigation exits thread/search/folder context but retains selected accounts.
Section URLs, refresh and browser Back remain ordinary navigation. Frequent shortcuts supplement
section pages rather than replacing their full destination coverage. Desktop keeps its sidebar;
opening a section URL on desktop remains supported.

The mobile pill has equal 6px inner padding on all four sides. Equal-width destinations stretch
within that inset rather than inheriting the legacy dock's vertical centering. Keep the 72px outer
footprint stable so the floating-action gap and content clearance remain correct. Selection must
not change target geometry. At 320px, four labels and their targets must fit without clipping.

Rationale: Android's [adaptive layout/navigation guidance](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)
distinguishes navigation from actions and adapts placement to screen size. W3C's
[ARIA current-item guidance](https://www.w3.org/WAI/WCAG21/Techniques/aria/ARIA26)
requires programmatic orientation to accompany visual selection. These inform nohmi's shared
pattern; the shortcut choices remain a bounded trial to evaluate through real use.


Mobile section navigation is fixed to viewport coordinates and width, independent of route
scrollbars or content height. Its outer footprint and inset must not move between child and
section pages. A single decorative selection surface slides horizontally using only transform
and the shared 220ms spatial timing; labels and touch targets remain stationary. Reduced motion
removes the transition. The selected icon/label and tinted surface use the owning workspace's
existing accent tokens, matching sidebar selection. Settings remains neutral. Keep hover/focus
from painting an opaque surface over the moving indicator, and retain a visible keyboard focus
cue. No per-frame JavaScript, route layout animation, or persistent will-change layer is needed.


Mobile secondary title rows use a fixed 44px track, whether composed from plain text or
selectors. The two-row header totals 104px; Today retains its single-row header. Long title
sentences scroll within their row instead of increasing its height. Desktop browsers use the same
104px workspace/search and page-title rows. Floating controls inherit their owning workspace accent for glyphs and selected,
open, pressed, hover and focus surfaces; ordinary page controls retain their existing semantics.

On mobile category pages, omit destinations already directly available in the app bar (Tasks
Today, Mail Inbox, Finance Overview). Keep these destinations in desktop sidebars. Pass the
actual visible shortcuts through shared navigation context rather than hiding labels globally.
Category descriptions are optional and must explain a non-obvious destination or distinction;
do not add descriptions that repeat an already clear label.

Page controls remain directly visible in the lower header whenever possible; do not
collapse one or two icon controls behind a viewport-width-only View options menu.
Constrained control groups may scroll within their row without growing the header.
Settings search uses the shared rounded input surface with anchored results, retaining
its section/field matching and reveal routes. Category navigation cards use page-tone
dividers. Add descriptions only when destination labels need explanation (for example,
Finance Chat and Automations). On narrow Settings pages, center the profile identity
and keep short scalar settings beside their labels; compound forms may stack.

Collapsed contextual sidebars preserve each destination glyph. Counts, attention,
and locks use a centered badge lane below the glyph within a 48px row; concurrent
lock and count badges share that lane without overlapping the glyph or sidebar edge. Hide explanatory empty-state copy in icon-only sidebars. Expanded metadata
returns to its trailing row position. The floating workspace switcher shares the
upper search row's center and 32px control size, independent of rail/sidebar state.

Sidebar workspace changes reuse the page entry direction, duration, and easing.
Sidebar and workspace-rail selection use one persistent translated highlight per
surface, with workspace color and reduced-motion support. Selection must remain
aligned after resizing, async navigation loading, and scrolling.

### Shared account identity

Connected provider accounts use `ConnectedAccount` and its `ConnectedAccountIdentity` visual in
recovery dialogs/drawers, selection popovers, setup, and Settings. Keep the profile picture (initials
when absent or unavailable), a visible service mark, account name, service name and email together.
Do not rely on a name alone to distinguish accounts. Long identities wrap within their available width.

Finance accounts use `BankAccount` in recovery, setup, account inventories, scope selection and
configuration. Its compact identity uses the shared institution logo, while credit-card carousels use the full
`FinancialAccountCard`. Cached Plaid institution metadata supplies available logos and primary
colors; approved marks or monograms and theme tokens cover missing metadata. Display the reported
product subtype and safe masked account identifier when known. Unknown credit products remain
Debt accounts rather than confirmed cards. Institution branding does not establish exact physical
card artwork; never manufacture a network, expiration, CVC or card-number claim.

In the Mac main window, Search nohmi opens a global dialog from the title
bar, Edit menu or Command-F. Start on All each time, with one-click scopes
for Calendar, Tasks, Mail, Finances and Settings. Results identify their
source. Match synced records, decisions, dates, settings and destinations.
Respect the signed-in person's available settings and archive preferences.
Keep available results usable when a source fails. Selecting a shortcut
opens its existing editor. On Mac above 900 px, label Mail, Finances and the
combined All view in Tasks as Conversations, My Finances and To Do List. Local search, including
Calendar, expands from an icon beside the title into a 36 px pill. Slash outside
text fields or Command-Option-F focuses it. Escape clears it and returns focus.
Respect reduced motion in both directions.
Place one horizontally scrolling row of filters below the page title and
search. Identify entity filters with icons and accessible names. Open a
searchable picker anchored to each choice filter. Focus the query immediately.
Arrows move through results. Enter selects and closes. For a multi-select,
Shift-Enter or a click toggles a value and keeps the picker open. Match any
selected value within one filter and require all applied filters across types.
Keep Group immediately before Sort when available.
Use 26 px pills in a 36 px header row. Put specific selections first,
then filled filters labeled All for unrestricted choices. Leave empty
inputs such as dates and tags outlined with dots. Choosing All clears
the constraint without adding to the count of applied filters.
Keep Sort in a fixed trailing button when the list supports sorting.
Accounts separates account type, institution, connection and planning.
Keep transaction text independent of structured filters. Preserve the exact
record set on spending drilldowns. In other desktop browsers, shared page titles
occupy the top header row and discovery follows below.
The Reviews entry stays collapsed at every width, retaining its exact accessible count and tooltip.
Its compact count badge grows horizontally for values such as `1.3k` and `12k`, including a collapsed sidebar.

### Pinned table actions

Tables with row commands declare one `DataColumn` with `kind: "actions"`. The shared `DataTable`
labels it **Actions**, places it last and keeps it visible at the logical trailing edge while data
columns scroll horizontally. Saved layouts cannot hide it or move it into the data. It has an
opaque surface that follows row hover/selection and a subtle boundary so scrolling text never
shows through the command area. Read-only event/action descriptions are ordinary data columns.

Compose commands with `DataTableActions`: use icon-only buttons/links with per-record accessible
names and shared action tooltips; use overflow only for secondary commands. Keep the column as
narrow as its controls permit (80px for two standard icon buttons, 112px for three). Actions
columns do not offer resizing or retain legacy wide saved sizes. Keep per-record accessible names, disabled/pending
states and existing permissions. Clicking a command must not open or select its row. Mobile uses
one full-width Actions field after the record details, with compact icon buttons instead of sticky
positioning. Command columns are omitted from CSV exports. Accounts is the initial consumer,
with direct Edit, Transactions, and applicable reconnect/sync actions.


Use the workspace icon and name for product activity. Reserve [agent figures](brand-kit.md#workspaces-and-agents) for editorial illustrations.

Institution artwork from authenticated provider metadata is rendered by `BrandMark` through its
validated PNG image source and shared fallback. Approved bundled marks cover Chase, American
Express, Bank of America, Wells Fargo and Discover when provider artwork is unavailable. Finance owns `InstitutionLogo` and
`FinancialAccountCard`; reuse them for compact and full account presentations. Provider brand
colors are data, validated as hex and paired with a contrast-aware black/white foreground;
application surfaces without provider branding continue to use semantic theme tokens.

On mobile, workspace discovery collapses to a circular named search button with the same square hit target as neighbouring header controls. Opening it places focus in the existing searchable result popup; Escape returns focus to its trigger. Desktop retains the inline finder.

### Expo trailing record actions

The consolidated [Mobile frontend standards](mobile-frontend.md) govern Expo-specific composition
and link the detailed form contract. Prefer native iOS navigation/material/selection behavior.

For mobile record rows and pinned cards, use the shared `RowActions` component: omit the
control for zero actions, show one accessible icon button for one action, and use the shared
[menu](#expo-menus-and-arrowheads) behind the `more` icon for multiple actions. Keep the 44-point target. Action names remain explicit
in accessibility labels and menus. Pinned Projects/Lists appear only in their pinned section;
unpinning returns them to the ordinary directory.

Mobile component geometry is anchored to its top edge: leading record icons, including
icons prefixing wrapped titles, sit at the top left; trailing action buttons/menus sit at
the top right. Never vertically center them against a multiline title or metadata block.
Use the `more` icon consistently for overflow actions. Project/list detail headings
prefix the title with their semantic icon. Task checkbox and title share the top inset; keep
the gap compact, with an expanded 44-point hit area that does not steal text taps. This applies
to content rows and cards. Settings-style key/value rows instead center the icon, label,
value and accessory vertically, including entity association fields.

### Expo menus and arrowheads

Cooper, December 24, 2026: menus and arrowheads in the iPhone app are the app's own, the same
color, size and alignment everywhere.

[Menus and choices](menus.md) says when to use a menu and what goes in it. Read it before adding one.

Every menu is `components/dropdown.tsx`, usually through `RowActions`, `EnumChoice` or the Tasks
options menu. `DropdownMenu` opens one where a finger rests. What a held row offers, and what a
swipe does, is in [press and hold](press-and-hold.md). Do not use Apple's SwiftUI Menu or
Picker, or a context-menu library. Date and time pickers stay Apple's, and confirmations stay dialogs.

- The surface is opaque: canvas in light and surface in dark, with a 20-point radius, a hairline
  border and a soft shadow. It is as wide as its longest row, and at least 160 points.
- Rows are at least 40 points with 16-point text and 18-point registry icons in ink. In a browser or
  Mac window 768 points or wider, where there is a pointer, they are 32, 14 and 16. Rows touch, so
  there is no dead space between them.
- A pressed or pointed-at row has a rounded tint. The selected value has the tint, semibold text and a
  trailing check. Disabled rows are dimmed. A hairline parts groups, and destructive rows are last, in
  the destructive color.
- An item with a `tile` shows its icon in white on its own color. A group with `buttons` is a row of
  58-point buttons, an icon over one word. Above 1.3 times the text size they become rows again.
- It opens under its control and lines up with the nearer side. It opens above when only there it
  fits, stays inside the safe area and scrolls when it is tall.
- Words wrap and stop growing at twice their size.
- It scales and fades from its control. With Reduce Motion it appears at once.
- A tap outside, the VoiceOver escape and the system's back request close it without acting.
  VoiceOver moves to the first row and returns to the control.
- What was picked runs after the menu has left, because iOS drops a sheet that opens while another
  is closing. Never open a sheet from a menu of your own that skips this.

Every arrowhead is `components/chevron.tsx`: `right` opens a page, `down` opens something in place,
`up` closes it and `left` goes back. Use size `text` (14 points) beside words, with a 6-point gap,
and `row` (16 points) at the end of a row, with nothing after it. It is secondary ink. Its box is as
large as the drawing, so `alignItems: "center"` centers it against the whole label at every text size.
Never type an arrow character or draw the `chevron` icon directly. A round Back button is the only
exception.

`components/menu-chevron-contract.test.ts` fails on a typed arrow, a directly drawn chevron and an
imported system menu.

### Mobile entity vocabulary and time zones

Association fields identify the entity type with its canonical leading icon before the label,
including List/Project selection in create/edit forms and move destinations. Resolve identity
from `apps/mobile/src/product/entities.ts`, independent of workspace, route or field wording.
Reuse that vocabulary across headings, association controls and record representations so the
same concept remains recognizable. An association icon conveys entity type, not status; keep its
label and accessible name. Register future entity identities centrally rather than choosing a
new glyph in each feature. In content cards, anchor the glyph top-left when labels wrap. In association/settings rows,
center it vertically with the label, value and accessory.

Mobile records do not expose individual time-zone selectors. Date/time controls and mutations
inherit the account's `planningTimezone`; never substitute the device zone or a record-specific
zone. Lists/projects retain calendar-only target dates. Only account preferences own changes to
the user's default time zone. Existing record timestamps remain instants when editing.

### Mobile settings-style forms

Follow [Mobile forms](mobile-forms.md) for the shared row anatomy, alignment, spacing,
section structure, entity identity and scan/navigation rules. Fields stay visible in named
sections; do not hide ordinary or optional form fields behind Show more/More details controls.

### Dropdowns and chat attachments

Keep each menu choice on one line. Use a short verb for an action or a recognizable name for a destination. Add an icon when it helps distinguish choices. Align icons and account avatars in equal-width slots, keep avatars round, and truncate long account names at the end. Preserve the full name for accessibility.

Place chat attachments in one horizontally scrolling row of removable badges inside the composer, above the text. Use the source workspace color alongside an icon and label. Keep an empty composer one input row tall.
