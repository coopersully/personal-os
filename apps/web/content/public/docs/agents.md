# Connect an agent

nohmi has no AI of its own. You connect the one you already use, and it works on the same records you see, with the access you give it.

::phones agents: Agents shows each connected app and what it did. | guide: nohmi’s own guide, which agents can read too.

## Connect an app

Open **Agents**, then **Connect an app**. nohmi shows the steps for the app you pick and moves on by itself once it is connected.

The address is the same for every app:

```
https://mcp.nohmi.xyz/mcp
```

### Claude

1. Open Claude’s settings, then Connectors.
2. Choose Add custom connector and paste the address.
3. Choose Connect, sign in to nohmi, and pick what it can use.

### ChatGPT

1. On the web, choose +, then Add custom MCP server.
2. Paste the address, keep OAuth and create it.
3. Sign in to nohmi and pick what it can use.

### Claude Code

```
claude mcp add --transport http --scope user nohmi https://mcp.nohmi.xyz/mcp
claude mcp login nohmi
```

### Codex

```
codex mcp add nohmi --url https://mcp.nohmi.xyz/mcp
codex mcp login nohmi
```

### Another app

Add the address where the app keeps its MCP servers, then sign in when it asks. An app that should only ever look things up can use `https://mcp.nohmi.xyz/mcp/readonly`, which has no tools that change anything.

## Try it

Once it is connected, ask for something you would normally open an app for:

- “What needs me today?”
- “When am I free on Thursday, and what should I do with it?”
- “Draft a reply to Dana about the lease.”
- “Which subscriptions went up this year?”
- “Make a page with everything about the move.”

## Next

- Choose [what it can see and change](/docs/access/).
- Let it [keep a workspace tidy](/docs/upkeep/) on a schedule.
- Building on nohmi? Read the [MCP reference](/docs/mcp/).
