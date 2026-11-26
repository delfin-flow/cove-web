// The whole-item add action. Every citable widget item renders this button; it
// forwards the item's declared citation through the same attachment path as
// every other context chip.

import type { ContextItem } from "../client";
import { Icon } from "../shell/icons";
import { citationToItem, type Citation } from "./citation";

export interface AddToContextButtonProps {
  readonly citation: Citation;
  readonly onAttach: (item: ContextItem) => void;
}

export const AddToContextButton = ({ citation, onAttach }: AddToContextButtonProps) => (
  <button
    type="button"
    className="btn secondary citation-add"
    aria-label="Add to context"
    title={`Add “${citation.label}” to the chat context`}
    onClick={() => onAttach(citationToItem(citation))}
  >
    <Icon name="plus" size={12} />
    <span>Add to context</span>
  </button>
);
