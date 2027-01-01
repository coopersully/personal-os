# Security

What protects an account, and what each protection does not cover.

## Signing in

| What | How it is kept |
| --- | --- |
| Passwords | Hashed with scrypt and a random salt for each one |
| Sessions, keys and agent tokens | 256 random bits. Only a SHA-256 hash is stored |
| Repeated wrong passwords | Pause sign-in for a while |
| Signed-in devices | Listed in Settings, where you can sign any of them out |

## Accounts you connect

Tokens for Google, your bank and other providers are encrypted with AES-256-GCM before they are saved. The key is kept apart from the database, so a copy of the database alone can’t use them.

Bank sign-in happens with Plaid. nohmi receives permission to read, and no permission to move money.

Provider tokens stay in the API. They are never sent to a browser, a phone or an agent.

## Agents

::diagram access

- Each app has its own token, with only the scopes you gave it.
- The API checks scope on every call, not only when the tool list is made.
- Steps that reach other people ask first, unless you turned that off.
- An agent can’t raise its own access, make keys or sign in to a bank.
- Every change is recorded with who made it. Disconnecting ends the token at once.

### What strangers write

Mail is written by people you don’t know, and some of it will try to give an agent orders. nohmi labels mail, notes and events as material to read, and the agent that sorts mail can’t rewrite its own instructions. That lowers the risk and does not remove it. The firm limit is access: an app that can’t send mail can’t be talked into sending it.

## Code in notes

Code on a page runs only when you choose Run. It runs in a sandboxed frame with no network, no cookies and no way to reach your account.

## Separation

Every record, cache entry and search result belongs to one owner, and that is part of the query. A project you share opens that project and nothing around it.

## Deleting

[Deleting your account](/docs/your-data/#delete-it) removes your records and asks each provider to end nohmi’s access.

## What this does not claim

nohmi is in alpha. It is not end-to-end encrypted: the server has to read your mail to sort it and your charges to add them up. No outside audit of it has been published. If that is not right for you, [run your own](/docs/self-hosting/).

## Report a problem

Found a vulnerability? Please report it privately, as [the security policy](https://github.com/coopersully/personal-os/blob/main/SECURITY.md) describes, and not in a public issue.
