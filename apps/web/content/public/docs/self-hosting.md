# Run it yourself

nohmi is open source. You can run the whole thing on your own computer, with your own database.

## What you need

- Node.js 22.12 or later
- pnpm, at the version in `package.json`
- Docker with Compose v2
- macOS or Linux

## Start it

```
git clone https://github.com/coopersully/personal-os.git
cd personal-os
bash ./.codex/scripts/environment.sh setup
```

Setup makes a `.env` file. Put your own email in it, in lowercase, so you can create the first account. Everyone else needs an invite code.

```
OWNER_EMAILS=you@example.com
```

Then start it:

```
pnpm env:start
```

This builds everything, starts it, and prints the address to open. It stays in the foreground so you can see problems.

::diagram host

The app, the API and the MCP endpoint share that one address. It answers only on your own computer. PostgreSQL has no open port at all.

## Everyday commands

| Command | Does |
| --- | --- |
| `pnpm env:start` | Build and run |
| `pnpm env:status` | Say what is running, and where |
| `pnpm env:logs` | Follow the logs |
| `pnpm env:restart` | Start again |
| `pnpm env:stop` | Stop, and keep the data |
| `pnpm env:purge` | Delete the containers and the database |

> `pnpm env:purge` can’t be undone. Everything in that database is gone.

## Connect real accounts

Workspaces work by hand with no keys. To connect accounts, put the provider’s keys in `.env`.

| Setting | What it turns on |
| --- | --- |
| `GOOGLE_*` | Gmail and Google Calendar |
| `PLAID_*` | Banks |
| `TWILIO_*` | Texting |
| `RESEND_API_KEY` | Email from nohmi, such as sign-in codes |
| `APP_ENCRYPTION_KEY` | Encrypts connected accounts. 32 random bytes in base64 |
| `OWNER_EMAILS` | Who can join without a code, and send invites |

Each provider needs the exact callback address that `pnpm env:start` prints. `.env.example` lists every setting.

> Keep `APP_ENCRYPTION_KEY` somewhere safe and separate from your backups. Without it, connected accounts have to be connected again.

## Connect an agent

On the same computer, use the printed address with `/mcp` at the end. An AI app that runs in the cloud can’t reach your computer unless you give it a public HTTPS address.

## Put it on the internet

The commands above are for your own computer. nohmi’s own production runs on a Mac mini behind a tunnel, and [how that is set up](https://github.com/coopersully/personal-os/blob/main/docs/deployment.md) is public. Read it as an example, not a guarantee that it fits your setup.

## License

nohmi is AGPL-3.0. You can use it, change it and share it. If you run a changed version for other people, you have to offer them its source. There are notes on [commercial use](https://github.com/coopersully/personal-os/blob/main/COMMERCIAL.md) and [the name and mark](https://github.com/coopersully/personal-os/blob/main/TRADEMARKS.md).
