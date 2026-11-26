// Workspaces — the guideline a new chat can be narrowed with.
//
// Not a mode and not a permission: picking one attaches its guideline text to
// the conversation as context, so the assistant answers inside that focus. The
// list is fixture data, the same shape the owner's local setup uses.

export interface Workspace {
  readonly id: string;
  readonly name: string;
  readonly purpose: string;
  readonly guidelines: readonly string[];
}

export const WORKSPACES: readonly Workspace[] = [
  {
    id: "email",
    name: "Email composer",
    purpose: "Short, plain, third-person business email.",
    guidelines: [
      "Write email bodies only: greeting, two or three sentences, next step, sign-off.",
      "Professional third person; no idioms, no exclamation, no marketing adjectives.",
      "One claim per sentence; never invent a price, a date or a commitment.",
    ],
  },
  {
    id: "operations",
    name: "Business operations",
    purpose: "Turn a request into steps that can be checked.",
    guidelines: [
      "Answer with the problem, its consequence, then the steps in order.",
      "Every step names an owner and the artefact it produces.",
      "Flag anything that needs a decision from the owner before work starts.",
    ],
  },
  {
    id: "selling",
    name: "Selling",
    purpose: "Describe the offer in the buyer's terms.",
    guidelines: [
      "Lead with the buyer's operational problem, not the technology.",
      "State one capability and the evidence behind it; omit the rest.",
      "End with one next step, never three.",
    ],
  },
  {
    id: "research",
    name: "Research notes",
    purpose: "Compress a source without losing what it actually says.",
    guidelines: [
      "Separate what the source claims from what the source proves.",
      "Keep dates and scope with every fact; mark speculation as speculation.",
      "At most one line of interpretation, clearly labelled.",
    ],
  },
];

export interface WorkspacePanelProps {
  /** Add the guideline to the chat's context; adding it twice is a no-op. */
  readonly onAdd: (workspace: Workspace) => void;
}

/**
 * One button per workspace: *Add to context*. There is no selection state to
 * track — the ledger is the record of what was added, and the reducer already
 * refuses a duplicate item, so pressing twice changes nothing.
 */
export const WorkspacePanel = ({ onAdd }: WorkspacePanelProps) => (
  <section className="pwa-workspaces" aria-label="Workspaces">
    <header className="pwa-panel-head">
      <span className="pwa-kicker">Workspaces</span>
    </header>
    <div className="pwa-panel-body">
    <ul className="pwa-workspace-list">
      {WORKSPACES.map((workspace) => (
        <li key={workspace.id} className="pwa-skill">
          <div className="pwa-skill-text">{workspace.name}</div>
          <button
            type="button"
            className="pwa-button"
            title={workspace.purpose}
            onClick={() => onAdd(workspace)}
          >
            Add to context
          </button>
        </li>
      ))}
    </ul>
    </div>
  </section>
);
