import { type RefObject, useEffect, useRef } from "react";

// A bottom sheet follows a downward drag and closes when let go far or fast enough.
// The grip and the sheet's header drag at any time; the content drags only from its top,
// so scrolling a list never turns into closing the sheet.
const startSlop = 8;
const closeShare = 0.25;
const flickSpeed = 0.5; // px per ms
const flickMin = 48;

function scrolledAncestor(target: Element, stop: Element) {
  for (
    let el: Element | null = target;
    el && el !== stop;
    el = el.parentElement
  ) {
    if (el.scrollTop > 0) {
      const overflow = getComputedStyle(el).overflowY;
      if (overflow === "auto" || overflow === "scroll") return true;
    }
  }
  return false;
}

export function useSheetDragToClose(
  sheetRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  onClose: () => void,
) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!enabled || !sheet) return;
    const scrim =
      sheet.previousElementSibling instanceof HTMLElement &&
      sheet.previousElementSibling.classList.contains("mobile-report-scrim")
        ? sheet.previousElementSibling
        : undefined;
    let start: { x: number; y: number; t: number } | undefined;
    let canDrag = false;
    let dragging = false;
    let offset = 0;
    let lastMoves: { y: number; t: number }[] = [];

    const reduced = () =>
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function paint(y: number, animate: boolean) {
      const transition = animate
        ? "transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1)"
        : "none";
      sheet!.style.transition = transition;
      sheet!.style.transform = y ? `translateY(${y}px)` : "";
      sheet!.style.animation = "none";
      if (scrim) {
        scrim.style.transition = animate ? "opacity 200ms ease-out" : "none";
        scrim.style.opacity = String(
          Math.max(0, 1 - y / Math.max(1, sheet!.offsetHeight)),
        );
      }
    }
    function clear() {
      for (const el of [sheet!, scrim]) {
        if (!el) continue;
        el.style.removeProperty("transition");
        el.style.removeProperty("transform");
        el.style.removeProperty("opacity");
        el.style.removeProperty("animation");
      }
    }

    function onStart(event: TouchEvent) {
      if (event.touches.length !== 1) return;
      const target = event.target as Element;
      if (target.closest("input, textarea, select, [contenteditable=true]")) {
        canDrag = false;
        return;
      }
      const touch = event.touches[0];
      start = { x: touch.clientX, y: touch.clientY, t: event.timeStamp };
      lastMoves = [{ y: touch.clientY, t: event.timeStamp }];
      dragging = false;
      offset = 0;
      // The grip and header always drag; content drags only once it is scrolled to its top.
      const header =
        !target.closest(".mobile-report-body") ||
        Boolean(target.closest(".mobile-report-intro"));
      canDrag = header || !scrolledAncestor(target, sheet!);
    }
    function onMove(event: TouchEvent) {
      if (!start || !canDrag) return;
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (!dragging) {
        if (Math.abs(dx) > startSlop && Math.abs(dx) > Math.abs(dy)) {
          canDrag = false; // a sideways swipe belongs to the content
          return;
        }
        if (dy < -startSlop) {
          canDrag = false; // scrolling up through the content
          return;
        }
        if (dy <= startSlop) return;
        dragging = true;
      }
      event.preventDefault();
      offset = Math.max(0, dy - startSlop);
      lastMoves.push({ y: touch.clientY, t: event.timeStamp });
      if (lastMoves.length > 5) lastMoves.shift();
      paint(offset, false);
    }
    function onEnd() {
      if (!dragging) {
        start = undefined;
        return;
      }
      dragging = false;
      start = undefined;
      const first = lastMoves[0];
      const last = lastMoves[lastMoves.length - 1];
      const speed =
        first && last && last.t > first.t
          ? (last.y - first.y) / (last.t - first.t)
          : 0;
      const shut =
        offset > sheet!.offsetHeight * closeShare ||
        (speed > flickSpeed && offset > flickMin);
      if (!shut) {
        paint(0, !reduced());
        window.setTimeout(clear, 220);
        return;
      }
      if (reduced()) {
        clear();
        close.current();
        return;
      }
      paint(sheet!.offsetHeight, true);
      window.setTimeout(() => {
        close.current();
        clear();
      }, 200);
    }

    sheet.addEventListener("touchstart", onStart, { passive: true });
    sheet.addEventListener("touchmove", onMove, { passive: false });
    sheet.addEventListener("touchend", onEnd);
    sheet.addEventListener("touchcancel", onEnd);
    return () => {
      sheet.removeEventListener("touchstart", onStart);
      sheet.removeEventListener("touchmove", onMove);
      sheet.removeEventListener("touchend", onEnd);
      sheet.removeEventListener("touchcancel", onEnd);
      clear();
    };
  }, [sheetRef, enabled]);
}
