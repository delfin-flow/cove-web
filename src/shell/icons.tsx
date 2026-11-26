// Inline icon set for the shell. Stroke uses `currentColor` so colour comes
// from semantic tokens only. Icons are decorative (`aria-hidden`); the owning
// control carries the accessible label.

export type IconName =
  | "workspace"
  | "search"
  | "inbox"
  | "queue"
  | "files"
  | "activity"
  | "settings"
  | "collapse-left"
  | "collapse-right"
  | "panel"
  | "command"
  | "plus"
  | "send"
  | "check"
  | "close"
  | "revert"
  | "apply"
  | "chevron-up"
  | "chevron-down"
  | "file";

const paths: Record<IconName, string> = {
  workspace: "M3 4h7v7H3zM14 4h7v7h-7zM3 14h7v6H3zM14 14h7v6h-7z",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  inbox: "M4 13l2-8h12l2 8v6H4zM4 13h5l1 2h4l1-2h5",
  queue: "M4 6h16M4 12h16M4 18h10",
  files: "M6 3h8l4 4v14H6zM14 3v5h4",
  activity: "M4 12h4l2-6 4 12 2-6h4",
  settings:
    "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4 12l-2 1 2 3 2-1 3 2v2h4v-2l3-2 2 1 2-3-2-1v0-2l2-1-2-3-2 1-3-2V3H8v2L5 7 3 6 1 9l2 1z",
  "collapse-left": "M15 5l-7 7 7 7",
  "collapse-right": "M9 5l7 7-7 7",
  panel: "M4 4h16v16H4zM10 4v16",
  command: "M9 6a3 3 0 1 0-3 3h3zM15 6a3 3 0 1 1 3 3h-3zM9 18a3 3 0 1 0-3-3h3zM15 18a3 3 0 1 1 3-3h-3zM9 9h6v6H9z",
  plus: "M12 5v14M5 12h14",
  send: "M4 12l16-8-6 16-3-6z",
  check: "M4 12l5 5L20 6",
  close: "M6 6l12 12M18 6L6 18",
  revert: "M9 14L4 9l5-5M4 9h9a6 6 0 0 1 0 12H8",
  apply: "M12 3v12M7 10l5 5 5-5M4 20h16",
  "chevron-up": "M6 14l6-6 6 6",
  "chevron-down": "M6 10l6 6 6-6",
  file: "M6 3h8l4 4v14H6zM14 3v5h4",
};

export const Icon = ({
  name,
  size = 18,
}: {
  readonly name: IconName;
  readonly size?: number;
}) => (
  <svg
    className="icon"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d={paths[name]} />
  </svg>
);
