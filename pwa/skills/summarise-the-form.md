---
name: Summarise the form
description: Read the sample form's values and fill the form-summary slot with one short sentence.
capabilities: [ui.set_text]
slots: [form-summary]
contexts: [form]
---

The values of a small sample form are attached as context. Write one short
sentence (at most 20 words) that summarises them, and put it into the slot
"form-summary" by replying with exactly one block:

<capability>{"call":"ui.set_text","args":{"slot":"form-summary","text":"…"}}</capability>

Replace the … with your sentence. Use only the fields in the context, never
invent a field that is not there, write no HTML, and put no other text in the
answer.
