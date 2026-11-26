// The Skills panel — commands the page can run.
//
// A **skill is a command**: pressing it sends its instruction as the owner's
// message (the model answers to it), and whatever the skill needs to know is
// attached as context. It is not an item to add to the context ledger.
//
// Browser resources (location, clipboard, the payment mandate) live in their own
// panel: they are permissions, not commands.

import type { Skill } from "./skills";

export interface SkillsPanelProps {
  readonly skills: readonly Skill[];
  /** Skill currently running (its instruction is in flight). */
  readonly busy: string | null;
  readonly onRun: (skill: Skill) => void;
}

export const SkillsPanel = ({ skills, busy, onRun }: SkillsPanelProps) => (
  <section className="pwa-skills" aria-label="Skills">
    <header className="pwa-panel-head">
      <span className="pwa-kicker">Skills</span>
    </header>
    <div className="pwa-panel-body">
    <ul className="pwa-skill-list">
      {skills.map((skill) => (
        <li key={skill.id} className="pwa-skill">
          <div className="pwa-skill-text">
            <strong>{skill.name}</strong>
          </div>
          <button
            type="button"
            className="pwa-button"
            disabled={busy !== null}
            title="Run this skill: its instruction is sent as your message"
            onClick={() => onRun(skill)}
          >
            {busy === skill.id ? "Running…" : "Run"}
          </button>
        </li>
      ))}
    </ul>
    </div>
  </section>
);
