// Skills — markdown bundles loaded at build time.
//
// A skill is instruction text plus the capabilities and slots it may use
// (`docs/pwa-capabilities.md` §6). **A skill is a command**: running it sends its
// instruction as the owner's message, and only the data it needs is attached as
// context. The frontmatter is the permission boundary: a capability or slot a
// skill does not list is not its to use.
//
// No runtime fetch and no new dependency: `import.meta.glob` inlines the files
// at build time, and the frontmatter reader below is a few lines.

import type { ContextItem } from "../src/client";

export interface Skill {
  /** File stem — stable identity for the panel. */
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly slots: readonly string[];
  /** What the page must attach alongside the skill text (`form`, `location`). */
  readonly contexts: readonly string[];
  /** The body: what the model reads. */
  readonly instructions: string;
}

const readList = (value: string): readonly string[] => {
  const inner = value.trim().replace(/^\[/, "").replace(/\]$/, "");
  return inner
    .split(",")
    .map((entry) => entry.trim().replace(/^["']|["']$/g, ""))
    .filter((entry) => entry.length > 0);
};

/**
 * Parse one skill file: `---` frontmatter, then the instructions. A file
 * without frontmatter is a mistake in the bundle, and says so by id.
 */
export const parseSkill = (id: string, source: string): Skill => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source.trimStart());
  if (match === null) throw new Error(`skill "${id}" has no frontmatter`);
  const fields = new Map<string, string>();
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at <= 0) continue;
    fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  const name = fields.get("name");
  if (name === undefined || name.length === 0) {
    throw new Error(`skill "${id}" has no name`);
  }
  const capability = fields.get("capabilities");
  const slots = fields.get("slots");
  const contexts = fields.get("contexts");
  return {
    id,
    name,
    description: fields.get("description") ?? "",
    capabilities: capability === undefined ? [] : readList(capability),
    slots: slots === undefined ? [] : readList(slots),
    contexts: contexts === undefined ? [] : readList(contexts),
    instructions: (match[2] ?? "").trim(),
  };
};

/** Load a module map (`{ "./skills/x.md": "…" }`) in file order. */
export const loadSkills = (modules: Readonly<Record<string, string>>): readonly Skill[] =>
  Object.entries(modules)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, source]) =>
      parseSkill(path.split("/").pop()?.replace(/\.md$/, "") ?? path, source),
    );

export const skills: readonly Skill[] = loadSkills(
  import.meta.glob("./skills/*.md", {
    query: "?raw",
    import: "default",
    eager: true,
  }) as Record<string, string>,
);

/**
 * The note a skill is installed as. The timestamp is provenance, not decoration:
 * it is how the ledger (and the model) can tell two mandates apart, and it
 * keeps a second install from being deduplicated against the first.
 */
export const skillNote = (skill: Skill, at: Date): ContextItem => ({
  kind: "note",
  text: `Skill: ${skill.name}\nAdded to this conversation at ${at.toISOString()}.\n\n${skill.instructions}`,
});
