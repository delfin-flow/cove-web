---
name: Pay the invoice
description: Charge the amount on the sample invoice with the mandate the owner granted.
capabilities: [payment.charge]
slots: []
contexts: []
---

The owner granted one payment mandate: it buys a single charge and is spent
whether the charge succeeds or fails. Charge the amount stated in the
conversation (the sample invoice is £420.00) by replying with exactly one block:

<capability>{"call":"payment.charge","args":{"amount":420}}</capability>

Use only an amount the owner stated. Write no HTML and put no other text in the
answer.
