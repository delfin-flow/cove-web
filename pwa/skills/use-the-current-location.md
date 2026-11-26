---
name: Use the current location
description: The owner shared their coordinates; fill the location-readout slot with one line.
capabilities: [ui.set_text]
slots: [location-readout]
contexts: [location]
---

The owner's current coordinates are attached as context, together with the time
they were read. Write them as one short line — coordinates, accuracy and the
reading time — and put it into the slot "location-readout" by replying with
exactly one block:

<capability>{"call":"ui.set_text","args":{"slot":"location-readout","text":"…"}}</capability>

Replace the … with the coordinates, their accuracy and the reading time given in
the context. A later run reads the location again and reports the newer reading,
so the line always shows the latest fix, even when the place has not changed.
Do not invent a place name, write no HTML, and put no other text in the answer.
