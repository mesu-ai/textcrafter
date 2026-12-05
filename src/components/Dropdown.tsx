import React, { FC, ReactNode, memo, useCallback, useEffect, useRef, useState } from "react";
import { useIsomorphicLayoutEffect } from "../utils/useIsomorphicLayoutEffect";

/** Minimum gap kept between a dropdown panel and the viewport edge. */
export const VIEWPORT_MARGIN = 8;

export interface DropdownProps {
  /** Extra class on the wrapper, e.g. "table-dropdown". */
  className?: string;
  /** Accessible name and tooltip of the trigger button. */
  title: string;
  /** Trigger button content (usually an icon). */
  label: ReactNode;
  active?: boolean;
  disabled?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
  /** Panel content; receives `close` so actions can dismiss the panel. */
  children: (close: () => void) => ReactNode;
}

/**
 * Click-to-open toolbar dropdown.
 * - Works on touch devices (no reliance on :hover).
 * - Closes on outside click / Escape (Escape returns focus to the trigger).
 * - Keeps the panel inside the viewport on small screens by shifting it horizontally.
 */
const Dropdown: FC<DropdownProps> = ({ className, title, label, active, disabled, onOpen, onClose, children }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const onOpenRef = useRef(onOpen);
  const onCloseRef = useRef(onClose);
  const wasOpen = useRef(false);
  useIsomorphicLayoutEffect(() => {
    onOpenRef.current = onOpen;
    onCloseRef.current = onClose;
  });

  const close = useCallback(() => setOpen(false), []);

  // onClose fires on every open -> closed transition (button, outside click, Escape, action).
  useEffect(() => {
    if (!open && wasOpen.current) onCloseRef.current?.();
    wasOpen.current = open;
  }, [open]);

  const toggle = () => {
    // onOpen runs synchronously, before the panel mounts and an autoFocus input steals the selection.
    if (!open) onOpenRef.current?.();
    setOpen(!open);
  };

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  // Keep the panel within the viewport.
  useIsomorphicLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const root = rootRef.current;
      const panel = panelRef.current;
      if (!root || !panel) return;
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const trigger = root.getBoundingClientRect();
      const width = Math.min(panel.offsetWidth, viewportWidth - VIEWPORT_MARGIN * 2);

      let left = 0;
      const overflowRight = trigger.left + width - (viewportWidth - VIEWPORT_MARGIN);
      if (overflowRight > 0) left -= overflowRight;
      if (trigger.left + left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN - trigger.left;
      panel.style.left = `${Math.round(left)}px`;
    };
    position();
    // Focus after positioning (not via autoFocus): focusing an input that still overflows the
    // viewport makes the browser scroll the whole page sideways.
    panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The panel unmounts; if focus was inside it, hand it back to the trigger instead of <body>,
      // so keyboard users keep their place in the toolbar.
      const hadFocus = rootRef.current?.contains(document.activeElement);
      setOpen(false);
      if (hadFocus) triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown, { passive: true });
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`tc-dropdown ${className ?? ""} ${open ? "tc-dropdown-open" : ""}`}>
      {/* Disclosure button: aria-expanded only. aria-haspopup would announce a menu, and the panel
          is a group (inputs, buttons), not a role="menu" with menu keyboard behavior. */}
      <button
        ref={triggerRef}
        type="button"
        className={`tc-dropdown-trigger${active ? " tc-active" : ""}`}
        title={title}
        aria-label={title}
        aria-expanded={open}
        disabled={disabled}
        onClick={toggle}
      >
        {label}
      </button>
      {open && (
        <div ref={panelRef} className="tc-dropdown-panel" role="group" aria-label={title}>
          {children(close)}
        </div>
      )}
    </div>
  );
};

Dropdown.displayName = "TextCrafterDropdown";

/** Memoized: re-renders only when its own props (or open state) change. */
const MemoDropdown = memo(Dropdown);
MemoDropdown.displayName = "TextCrafterDropdown";

export default MemoDropdown;
