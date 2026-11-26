// A styled dropdown — the shared control, not the native `<select>`.
//
// The native element draws its option popup with the platform toolkit, so it
// ignores this app's tokens (foreign font, colours and spacing in a dark
// theme) and cannot be fixed with CSS. This is the smallest correct
// replacement: a button that owns a `role="listbox"`, full keyboard support,
// and no portal — the list is positioned against its own wrapper.
//
// `searchable` adds a filter field at the top of the list: typing narrows the
// options by substring (case-insensitive), which is what a long model list
// needs. The field takes focus on open, so a pick is "type, Enter".
//
// Presentational by rule: value in, value out; no transport, no store.

import { useEffect, useRef, useState } from "react";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

export interface SelectProps {
  /** Accessible name for the control and its list. */
  readonly label: string;
  readonly value: string;
  readonly options: readonly SelectOption[];
  readonly placeholder?: string;
  readonly onChange: (value: string) => void;
  readonly disabled?: boolean;
  readonly className?: string;
  /** Show a filter field in the list; matches any substring of the label. */
  readonly searchable?: boolean;
}

export const Select = ({
  label,
  value,
  options,
  placeholder = "…",
  onChange,
  disabled = false,
  className,
  searchable = false,
}: SelectProps) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const needle = query.trim().toLowerCase();
  const filtered =
    searchable && needle.length > 0
      ? options.filter((option) => option.label.toLowerCase().includes(needle))
      : options;

  const selectedIndex = filtered.findIndex((option) => option.value === value);
  const current = options.find((option) => option.value === value);

  // A click anywhere outside closes the list; `mousedown` so it lands before
  // the click reaches whatever is underneath.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (root.current !== null && !root.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  // The filter field is where the next keystroke should land.
  useEffect(() => {
    if (open && searchable) search.current?.focus();
  }, [open, searchable]);

  const openList = (): void => {
    setQuery("");
    setActive(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  };

  const choose = (index: number): void => {
    const option = filtered[index];
    setOpen(false);
    setQuery("");
    if (option !== undefined) onChange(option.value);
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === "Escape") {
      setOpen(false);
      setQuery("");
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      if (filtered.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => (index + step + filtered.length) % filtered.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (open) choose(active);
      else openList();
    }
  };

  return (
    <div className={`select${className === undefined ? "" : ` ${className}`}`} ref={root}>
      <button
        type="button"
        className="select-button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
      >
        <span className="select-value">{current?.label ?? placeholder}</span>
        <span className="select-chevron" aria-hidden="true">
          ▾
        </span>
      </button>
      {open ? (
        <div className="select-panel">
          {searchable ? (
            <input
              ref={search}
              className="select-search"
              type="search"
              aria-label={`Filter ${label}`}
              placeholder="Filter…"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
            />
          ) : null}
          <ul className="select-list" role="listbox" aria-label={label} onKeyDown={onKeyDown}>
            {filtered.length === 0 ? (
              <li className="select-empty" role="presentation">
                No match
              </li>
            ) : (
              filtered.map((option, index) => (
                <li
                  key={option.value}
                  role="option"
                  aria-selected={option.value === value}
                  className={`select-option${index === active ? " is-active" : ""}`}
                  onMouseEnter={() => setActive(index)}
                  // `mousedown` keeps focus in the list until the choice lands.
                  onMouseDown={(event) => {
                    event.preventDefault();
                    choose(index);
                  }}
                >
                  {option.label}
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
};
