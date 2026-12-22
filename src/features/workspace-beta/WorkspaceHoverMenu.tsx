import { type ReactNode, useEffect, useRef } from "react";

const closeDelayMs = 260;
const modalSelector = "dialog[open], [role='dialog'][aria-modal='true']";

export function WorkspaceHoverMenu({ children, className }: { children: ReactNode; className: string }) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const mouseInside = useRef(false);
  const openedByHover = useRef(false);
  const clickedNarrowDashboard = useRef(false);

  function cancelClose() {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = undefined;
  }

  function close() {
    cancelClose();
    openedByHover.current = false;
    clickedNarrowDashboard.current = false;
    if (menuRef.current) menuRef.current.open = false;
  }

  function scheduleClose() {
    cancelClose();
    closeTimer.current = window.setTimeout(() => {
      const menu = menuRef.current;
      if (!menu?.open || mouseInside.current || document.querySelector(modalSelector)) return;
      // A deliberately opened narrow header menu must survive a pointer exit
      // when asynchronous header controls reflow. Outside click, Escape and
      // the trigger itself still close it. Desktop hover behavior is unchanged.
      if (clickedNarrowDashboard.current && window.matchMedia("(max-width: 760px)").matches) return;
      const focused = document.activeElement;
      if (focused && menu.contains(focused) && (focused.matches(":focus-visible") || menu.hasAttribute("data-restored-focus"))) return;
      close();
    }, closeDelayMs);
  }

  useEffect(() => {
    function closeOnOutsideClick(event: MouseEvent) {
      const menu = menuRef.current;
      const target = event.target;
      if (menu?.open && target instanceof Element && !menu.contains(target)
        && !target.closest("dialog, [role='dialog'][aria-modal='true']") && !document.querySelector(modalSelector)) {
        close();
      }
    }

    // Check the menu before an outside action can open it and move focus into it.
    document.addEventListener("click", closeOnOutsideClick, true);
    return () => {
      document.removeEventListener("click", closeOnOutsideClick, true);
      cancelClose();
    };
  }, []);

  return (
    <details
      className={className}
      ref={menuRef}
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse" || !window.matchMedia("(any-hover: hover) and (any-pointer: fine)").matches) return;
        mouseInside.current = true;
        cancelClose();
        if (!event.currentTarget.open) {
          event.currentTarget.open = true;
          openedByHover.current = true;
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse" || !mouseInside.current) return;
        mouseInside.current = false;
        if (event.currentTarget.open) scheduleClose();
      }}
      onClick={(event) => {
        const summary = event.currentTarget.querySelector(":scope > summary");
        if (event.detail > 0 && !event.defaultPrevented
          && event.target instanceof Node && summary?.contains(event.target)
          && event.currentTarget.classList.contains("workspace-beta-dashboard-menu")
          && window.matchMedia("(max-width: 760px)").matches
          && (!event.currentTarget.open || openedByHover.current)) {
          clickedNarrowDashboard.current = true;
          cancelClose();
        }
        if (openedByHover.current && event.detail > 0 && !event.defaultPrevented
          && event.target instanceof Node && summary?.contains(event.target)) {
          // The first click confirms a menu that just opened under the pointer.
          event.preventDefault();
          openedByHover.current = false;
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !(event.target instanceof Element) || event.target.closest(modalSelector)) return;
        if (!event.currentTarget.open) return;
        event.preventDefault();
        event.stopPropagation();
        close();
        event.currentTarget.querySelector("summary")?.focus();
      }}
      onBlur={(event) => {
        if (event.currentTarget.open && !mouseInside.current && !event.currentTarget.contains(event.relatedTarget)) {
          delete event.currentTarget.dataset.restoredFocus;
          scheduleClose();
        }
      }}
      onToggle={(event) => {
        if (!event.currentTarget.open) {
          delete event.currentTarget.dataset.restoredFocus;
          openedByHover.current = false;
          clickedNarrowDashboard.current = false;
          cancelClose();
        }
      }}
    >
      {children}
    </details>
  );
}
