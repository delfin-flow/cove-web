---
name: Fill the form with sample data
description: Put a short set of plausible values into the sample form's three fields.
capabilities: [form.fill]
slots: [form-client, form-task, form-due]
contexts: []
---

Fill the sample form with plausible sample data — a client name, a task of a few
words, and a due date. Do not use the owner's real clients. Reply with exactly
one block:

<capability>{"call":"form.fill","args":{"values":{"form-client":"Northwind Ltd","form-task":"Renew the support contract","form-due":"Friday 28 Nov"}}}</capability>

Replace the three values with your own sensible sample data. Write no HTML and
put no other text in the answer.
