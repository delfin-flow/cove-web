// Selection-to-context: selecting text inside a `[data-citable]` region offers
// a small "Add to context" action. The selection never computes line numbers
// from the DOM — it uses the citation the widget declared. When a selection
// spans several declarations, the common ancestor's citation is used, else the
// selected text becomes a note.

import { useCallback, useEffect, useRef, useState } from "react";

import { parseCitation, type Citation } from "../views/citation";

export interface PendingSelection {
  readonly citation: Citation;
  readonly text: string;
  readonly left: number;
  readonly top: number;
}

const elementOf = (node: Node | null): HTMLElement | null => {
  if (node === null) return null;
  if (node instanceof HTMLElement) return node;
  return node.parentElement;
};

const nearestCitation = (node: Node | null): { element: HTMLElement; citation: Citation } | null => {
  let element = elementOf(node);
  while (element !== null) {
    const citation = parseCitation(element.getAttribute("data-citation"));
    if (citation !== null) return { element, citation };
    element = element.parentElement;
  }
  return null;
};

const commonAncestor = (a: Node, b: Node): Node | null => {
  let current: Node | null = a;
  while (current !== null) {
    if (current.contains(b)) return current;
    current = current.parentNode;
  }
  return null;
};

const selectedText = (selection: Selection): string => selection.toString().trim();

const excerpt = (text: string, max = 60): string => {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
};

export interface SelectionCitation {
  readonly pending: PendingSelection | null;
  /** Attach the pending citation. */
  readonly attach: () => void;
  readonly clear: () => void;
}

export const useSelectionCitation = (
  onAttach: (citation: Citation) => void,
): SelectionCitation => {
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const pendingRef = useRef<PendingSelection | null>(null);
  pendingRef.current = pending;

  const clear = useCallback(() => {
    setPending(null);
    window.getSelection()?.removeAllRanges();
  }, []);

  const attach = useCallback(() => {
    const current = pendingRef.current;
    if (current === null) return;
    const citation =
      current.citation.kind === "note"
        ? { ...current.citation, text: current.text, label: excerpt(current.text) }
        : current.citation;
    onAttach(citation);
    clear();
  }, [clear, onAttach]);

  useEffect(() => {
    const inspect = (event: Event): void => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-citation-action]") !== null) {
        return;
      }
      const selection = window.getSelection();
      if (selection === null || selection.isCollapsed || selection.rangeCount === 0) {
        setPending(null);
        return;
      }
      const text = selectedText(selection);
      if (text.length === 0) {
        setPending(null);
        return;
      }
      const anchor = selection.anchorNode;
      const focus = selection.focusNode;
      if (anchor === null || focus === null) {
        setPending(null);
        return;
      }

      const anchorCitation = nearestCitation(anchor);
      const focusCitation = nearestCitation(focus);
      let citation: Citation | null =
        anchorCitation !== null && anchorCitation.element === focusCitation?.element
          ? anchorCitation.citation
          : null;

      if (citation === null) {
        const common = commonAncestor(anchor, focus);
        citation = common === null ? null : nearestCitation(common)?.citation ?? null;
      }
      if (citation === null) {
        // The selection may sit inside a bare `data-citable` region with no
        // single declared citation. The visible text is still a valid note.
        const citable = elementOf(anchor)?.closest("[data-citable]") ?? null;
        if (citable === null) {
          setPending(null);
          return;
        }
        citation = { kind: "note", text, label: excerpt(text) };
      }

      const range = selection.getRangeAt(0);
      const rect =
        typeof range.getBoundingClientRect === "function"
          ? range.getBoundingClientRect()
          : { left: 0, top: 0, bottom: 0 };
      setPending({ citation, text, left: rect.left, top: rect.bottom + 4 });
    };

    const onScroll = (): void => setPending(null);
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setPending(null);
    };

    document.addEventListener("mouseup", inspect);
    document.addEventListener("keyup", inspect);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mouseup", inspect);
      document.removeEventListener("keyup", inspect);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, []);

  return { pending, attach, clear };
};
