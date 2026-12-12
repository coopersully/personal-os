# Component library

Open [the design kit](../design-kit.html#components) to select a workspace and theme. Expand a component to try it beside its usage rules. The [brand kit](../brand-kit.html#themes) compares the same workspace across Paper and Graphite. The design kit retains Stone only for comparisons with legacy designs.

## Find a component

Search [catalog.json](catalog.json) by component ID, workspace or intent. Each record defines what the component does, how to use it, when to choose it and when another component fits better. Follow its source paths for supported props and accessibility behavior. Mail, Calendar and Finances also list their executable story file and named variations in default-first order.

Use the app’s shared shadcn component wherever it supports the interaction, including controls in the kits themselves. For an independently expandable section, use `Collapsible` with its trigger and content.

## Change a component

1. Edit the production component in its owning feature or shared UI package.
2. Update its selection rules in the catalog. Document each meaningful variation in an `examples` record with its label, use case and either production props (`args`) or a named workspace story (`story`). The kit displays these comparisons together. A component with one presentation uses its catalog use case directly. Keep supplemental anatomy notes beside the entry in the design kit.
3. In the workspace’s `.stories.jsx`, import the production component. Use named story objects with `render` and optional `args`. Add variations when they change what someone sees or can do. Keep fictional data beside the stories.
4. Rebuild with `node docs/design/library/build.mjs`. Run `node docs/design/library/verify-workspaces.mjs` and inspect the changed stories at desktop and phone widths.

The kit runs from a local file. Stories share an isolated router, query cache and in-memory API. Reloading resets each example. Provider handoffs, real message delivery and persistent changes require the connected app. Stone is isolated in [legacy-stone.css](legacy-stone.css). Current themes are defined in [shadcn-themes.css](../brand-assets/shadcn-themes.css).

The story files follow the named-export convention in [Storybook Component Story Format](https://storybook.js.org/docs/writing-stories/csf). The offline viewer supplies the providers in [host.jsx](stories/host.jsx).
