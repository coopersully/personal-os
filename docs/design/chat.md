# Chat

nohmi, Mail, Tasks, Calendar and Finances each have a chat, and all of them are one design. Only the
name, mark, color, words and starter questions differ, and they live in
`apps/mobile/src/components/chat/voice.ts`. The pieces are in the same folder. Never draw a bubble,
message field or waiting state of your own. Notes has no agent, so it uses nohmi's chat.

## What a person sees

- **Who is talking.** The person is on the right in the workspace's color, ink for nohmi. The agent is on
  the left under its round mark and name, shown once for each group.
- **When.** A time shows above the first message and after a pause of an hour or more. Nowhere else.
- **What it is about.** Records are pills inside the message, and each one opens the record.
- **Numbers.** A two-column table is a list of names and answers. Amounts in one unit get a bar each, as
  long as their share of the largest. Totals, mixed units and negative amounts get none.
- **Long replies.** The newest message is always whole. An earlier long one shows its start and “Show more”.
- **Is it working?** The mark breathes only while an agent is really working. Otherwise it says “Message
  saved” and when the next check is. Never fake typing.
- **Nobody to answer.** One card: “Connect your agent”. From a workspace's chat it also offers nohmi.
- **How to start.** An empty chat shows its mark and “Ask about your …”. Three starter questions sit over the
  message field while the chat is quiet. A tap writes one there and never sends it. They only ask; none
  changes a record. They
  hide while a decision waits or no agent can answer.
- **What waits.** Decisions wait as one line over the message field on a phone, so the page opens on the talk.

## Where chats open

“Agent chat” in the iPhone header opens the chat of the workspace the person is in. The pane beside a page on
the web and Mac does the same. Today, Notes, Memory, Settings and Your week use nohmi's.

Failures and confirmations follow [feedback](feedback.md), decisions follow [decisions](decisions.md), and a
new message arrives with `Arrived` from [loading and motion](loading-and-motion.md).
