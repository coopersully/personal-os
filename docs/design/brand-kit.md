# nohmi brand kit

[Open the visual brand kit](brand-kit.html) for the approved Baskervville identity, campaign covers and credited photography references. Download the SVG under each identity asset. The kit also includes [reusable brand lines and descriptions](brand-kit.html#copy).

![nohmi horizontal lockup](brand-assets/lockup.svg)

**nohmi** is pronounced “know me.” The white n tile identifies the app when space is tight.

| Placement | Artwork |
| --- | --- |
| Page masthead or sign-in | Use the outlined Baskervville Italic wordmark. When the tile sits beside the name, align their centers and give the image empty alternative text. |
| Compact navigation or favicon | Use the [app SVG](../../apps/web/public/icon.svg) at its natural square proportions. Give a mark-only link the accessible name of its destination. |
| Home screen or launcher | Use the [full-bleed master](../../apps/web/public/icon-maskable.svg) for platform masking. Preserve the glyph’s built-in inset and let the platform shape the tile. |
| Product walkthrough | Use a real screen capture for the task being explained. Keep the tile for the point where someone needs to identify the app. |

## Showing a standard

Place optional reference beside its subject. Show the property being judged with the real asset or token, then pair it with a precise label or value. Group examples by use and keep comparisons visible together. Apply the [contextual reference review](system.md#contextual-references) across all three themes.

## Palette and type

The white Baskervville n sits on a graphite gradient from **#303034** to **#171719**. The rounded web artwork adds a fine upper-edge reflection. The opaque full-bleed asset leaves the edge to the platform mask. Apple supports simple gradient backgrounds and recommends system-rendered lighting for layered icons. [Apple app icons](https://developer.apple.com/design/human-interface-guidelines/app-icons)

On a busy background, place it in a quiet area with at least a quarter tile of space around it.

Use Geist for web interface text and the platform system face on native screens. Give the page title the strongest weight. Use the shared secondary text color for dates and supporting detail. Reserve workspace colors for identifying workspaces and semantic colors for states such as a failed connection. Pair a state color with a readable label.

## Casing

Default to lowercase for short controls, field labels, navigation and captions. Use sentence case for document titles, major editorial headings, named works and full sentences. Preserve proper names, acronyms and user content. The name **nohmi** and campaign line **“a little less to keep in your head.”** stay lowercase everywhere. Author the intended wording directly; preserve it in accessible labels.

## Theme palettes

The [interactive palettes](brand-kit.html#themes) pair Paper (light), Stone (mid-gray canvas, light text) and Graphite (dark) with the same control sample. The [shadcn stylesheet](brand-assets/shadcn-themes.css) includes surface, text, focus, input, destructive, sidebar and chart roles.

## Voice

Use a short verb and the object it acts on. A button can say **reconnect calendar**. A connection row can say **last synced 2 hours ago**. Preserve capitalization in names, user records and provider labels. Let the screen show ordinary success through the resulting state. Use the [feedback contract](feedback.md) for action confirmations and errors.

The [design kit](design-kit.html) shows how these choices work together. Regenerate the web, mobile and desktop icons with `node scripts/generate-app-mark.mjs` after changing the masters.

## Vector masters

The [production wordmark](brand-assets/wordmark-baskervville.svg) uses Baskervville Italic at weight 520. Its initial supplies the white n in the [app icon master](../../apps/web/public/icon.svg). The campaign line is **“a little less to keep in your head.”** Baskervville Italic is the sole production wordmark. Covers have four named objects: paper, photograph, outlined wordmark and editable headline. The graphite tile and transparent n exports share a 512-unit canvas and register when their bounds align.

Run `node scripts/generate-app-mark.mjs` after editing the icon or lettering to refresh the SVG downloads and platform exports.

## Photography and voice

Show a specific use of someone’s time. A ride, a half-finished pot or a book still open makes the campaign promise personal. Choose available light and one legible gesture. Keep the photo intact and set the headline on warm paper. Find the original photographs, credits and crop notes in the [photo references](brand-kit.html#photography).

In campaigns, describe what a little breathing room feels like. In product copy, name the record, its state and the action within reach. Keep the words that affect a decision. Preserve names and user-entered text. See the [voice examples](brand-kit.html#copy) and [design kit](design-kit.html) for applications.


## Agent figures

The articulated walnut figure identifies an individual agent a person creates or connects. Assign the portrait automatically from the account’s immutable avatar seed. Pair the default portrait with its configured name wherever multiple agents appear. The white n tile identifies nohmi. Use the workspace’s reicon command glyphs for actions, and a person’s avatar for a human author.

| Placement | Asset | Treatment |
| --- | --- | --- |
| Inline attribution or compact history | [Solid portrait](brand-assets/agents/portrait-solid.svg) | Use at 16–19 px in the surrounding text color. |
| Agent list, picker or profile byline | [Outline portrait](brand-assets/agents/portrait-outline.svg) | Use at 20–32 px. The 24-unit grid, rounded ends and 1.5-unit stroke sit beside reicon controls. Keep portrait artwork in the image slot. |
| Profile illustration or agent diagram | [Flat figure](brand-assets/agents/lay-figure-flat.svg) | Use from 48 px tall. The grouped SVG keeps the head, body, limbs and joints editable. |
| Agent introduction, setup or editorial feature | [Studio figure](brand-assets/agents/lay-figure.png) | Use from 128 px tall. Place the transparent image on one quiet surface and leave the full pose visible. |

Size the artwork to the space inside its container. At intermediate sizes keep the smaller portrait centered with breathing room. Preserve the walnut finish across Paper, Stone and Graphite. Use a dark portrait on Paper and a light portrait on Stone or Graphite. External SVG images use their intrinsic color. Apply the foreground via an image mask or recolor the monochrome artwork for the surface.

Keep one assigned pose per account. Put running state, errors, access and approval in their own labeled controls. A pose describes the illustration only. Use empty alt text beside a visible agent name. A portrait-only link takes its accessible name from the agent and destination.

### Poses and crops

| Pose | Full figure | Avatar |
| --- | --- | --- |
| Listen · head tilted and hands gathered | [Full figure](brand-assets/agents/lay-figure.png) | [Portrait](../../apps/web/public/brand/agents/portrait-listen.png) |
| Greet · palm turned forward in a wave | [Full figure](brand-assets/agents/lay-figure-greet.png) | [Portrait](../../apps/web/public/brand/agents/portrait-greet.png) |
| Consider · one hand at the chin | [Full figure](brand-assets/agents/lay-figure-consider.png) | [Portrait](../../apps/web/public/brand/agents/portrait-consider.png) |
| Present · offering an open palm | [Full figure](brand-assets/agents/lay-figure-present.png) | [Portrait](../../apps/web/public/brand/agents/portrait-present.png) |
| Lean · leaning in to listen | [Full figure](brand-assets/agents/lay-figure-lean.png) | [Portrait](../../apps/web/public/brand/agents/portrait-lean.png) |
| Fold · arms folded loosely | [Full figure](brand-assets/agents/lay-figure-fold.png) | [Portrait](../../apps/web/public/brand/agents/portrait-fold.png) |
| Acknowledge · one hand over the chest | [Full figure](brand-assets/agents/lay-figure-acknowledge.png) | [Portrait](../../apps/web/public/brand/agents/portrait-acknowledge.png) |
| Celebrate · both hands raised | [Full figure](brand-assets/agents/lay-figure-celebrate.png) | [Portrait](../../apps/web/public/brand/agents/portrait-celebrate.png) |
| Ready · one arm relaxed beside the hip | [Full figure](brand-assets/agents/lay-figure-ready.png) | [Portrait](../../apps/web/public/brand/agents/portrait-ready.png) |

Center the head on the same horizontal axis, about one third of the way down the portrait. Keep the head and defining gesture inside a circular mask. Inspect at 32 px before approving a new pose. Keep the assigned pose consistent across the agent’s profile, connection picker and activity. Use the square head-and-shoulders render in a portrait slot of 32 px or larger. At smaller sizes, use the compact SVG. Use a name and an explicit label for any status.

### Pose the model

Open the [Blender master](brand-assets/agents/lay-figure.blend). The nine named timeline markers follow the order in the table. For a new pose, duplicate a frame and rotate the named **POSE** pivots in Object Mode. Keyframe the changed rotations. The shoulder carries the elbow and wrist, and the hip carries the knee and ankle.

The [768 px seamless walnut tile](brand-assets/agents/walnut-tile.png) is packed into the scene and repeats on each part’s Walnut UV map. Keep the grain fine and varied along each piece. Shape each hand as a single rounded paddle with a narrow wrist. Turn the broad face toward the viewer for a wave. Bend the elbow toward the front of the body and let the paddle continue the line of the forearm. Check the full silhouette for crossed limbs or floating feet before checking the circular crop. For a full figure use the three-quarter camera at 768 × 1000. For an avatar use the square camera at 384 × 384. Both use the same Cycles studio lights and transparent film.

[Try the nine poses in profile, picker and activity previews](brand-kit.html#agents).
