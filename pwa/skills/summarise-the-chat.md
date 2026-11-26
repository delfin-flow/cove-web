---
name: Summarise the chat to clipboard
description: Summarise this conversation and copy the summary to the clipboard.
capabilities: [clipboard.write]
slots: []
contexts: []
---

Read this conversation and write a short summary: what was asked, what the
assistant answered, and anything left open. Keep it to at most five short lines.
Then copy it to the clipboard by replying with exactly one block:

<capability>{"call":"clipboard.write","args":{"text":"…"}}</capability>

Replace the … with the summary. Use only what is in this conversation, invent
nothing, write no HTML, and put no other text in the answer.
