import { describe, expect, it } from "vitest";

import { loadSkills, parseSkill, skillNote, skills } from "./skills";

const source = `---
name: Summarise the form
description: Read the form.
capabilities: [ui.set_text]
slots: [form-summary, location-readout]
contexts: [form]
---

Fill the slot.`;

describe("parseSkill — frontmatter is the permission boundary", () => {
  it("reads the name, the body and the declared lists", () => {
    const skill = parseSkill("summarise-the-form", source);
    expect(skill.name).toBe("Summarise the form");
    expect(skill.description).toBe("Read the form.");
    expect(skill.capabilities).toEqual(["ui.set_text"]);
    expect(skill.slots).toEqual(["form-summary", "location-readout"]);
    expect(skill.contexts).toEqual(["form"]);
    expect(skill.instructions).toBe("Fill the slot.");
  });

  it("defaults a missing list to empty, never to everything", () => {
    const skill = parseSkill("bare", "---\nname: Bare\n---\nDo nothing.");
    expect(skill.capabilities).toEqual([]);
    expect(skill.slots).toEqual([]);
    expect(skill.contexts).toEqual([]);
  });

  it("refuses a file without frontmatter", () => {
    expect(() => parseSkill("broken", "Just text.")).toThrow(/no frontmatter/);
  });

  it("refuses frontmatter without a name", () => {
    expect(() => parseSkill("broken", "---\nslots: [a]\n---\nText.")).toThrow(/no name/);
  });
});

describe("the bundled skills", () => {
  it("loads the showcase skills from the build-time glob", () => {
    expect(skills.map((skill) => skill.id)).toEqual([
      "fill-the-form",
      "pay-the-invoice",
      "summarise-the-chat",
      "summarise-the-form",
      "use-the-current-location",
    ]);
  });

  it("declares only capabilities the page performs, and one per skill", () => {
    for (const skill of skills) {
      expect(skill.capabilities.length).toBe(1);
      expect(["ui.set_text", "clipboard.write", "form.fill", "payment.charge"]).toContain(
        skill.capabilities[0],
      );
      expect(skill.instructions).toContain("<capability>");
    }
    // Slot-based skills name the slots they fill; text and amount skills name none.
    for (const skill of skills) {
      const slotBased = skill.capabilities[0] === "ui.set_text";
      if (slotBased) expect(skill.slots.length).toBeGreaterThan(0);
      if (skill.capabilities[0] === "clipboard.write" || skill.capabilities[0] === "payment.charge") {
        expect(skill.slots).toEqual([]);
      }
    }
  });

  it("sorts module paths so the panel order is stable", () => {
    const loaded = loadSkills({
      "./skills/b.md": "---\nname: B\n---\n",
      "./skills/a.md": "---\nname: A\n---\n",
    });
    expect(loaded.map((skill) => skill.id)).toEqual(["a", "b"]);
  });
});

describe("skillNote — what installing a skill attaches", () => {
  it("carries the name, the provenance and the instructions", () => {
    const skill = skills[0];
    expect(skill).toBeDefined();
    const at = new Date("2026-11-18T14:32:05.000Z");
    const note = skillNote(skill as NonNullable<typeof skill>, at);
    expect(note.kind).toBe("note");
    expect(note.text).toContain(`Skill: ${(skill as NonNullable<typeof skill>).name}`);
    expect(note.text).toContain("2026-11-18T14:32:05.000Z");
    expect(note.text).toContain("<capability>");
  });
});
