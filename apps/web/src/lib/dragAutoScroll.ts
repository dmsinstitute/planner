/** Edge auto-scroll while dragging inside a scrollable timeline. */

export type DragAutoScrollOptions = {
  /** Distance from top/bottom edge that triggers scroll (px). */
  edgePx?: number;
  /** Max scroll speed in px per frame (~60fps). */
  maxSpeed?: number;
  /** Called after each scroll step so drop previews can track a stationary pointer. */
  onScroll?: () => void;
};

export type DragAutoScrollController = {
  /** Update pointer Y (client coordinates) while dragging. */
  update: (clientY: number) => void;
  /** Stop scrolling (drag end / leave). */
  stop: () => void;
};

/**
 * Continuous vertical auto-scroll when the pointer sits near the top or
 * bottom of a scroll container (e.g. `.timeline-shell`).
 */
export function createDragAutoScroll(
  getScrollEl: () => HTMLElement | null | undefined,
  options: DragAutoScrollOptions = {},
): DragAutoScrollController {
  const edgePx = options.edgePx ?? 56;
  const maxSpeed = options.maxSpeed ?? 22;
  let velocity = 0;
  let raf = 0;

  function frame() {
    const el = getScrollEl();
    if (!el || velocity === 0) {
      raf = 0;
      return;
    }
    const before = el.scrollTop;
    const max = el.scrollHeight - el.clientHeight;
    el.scrollTop = Math.max(0, Math.min(max, before + velocity));
    if (el.scrollTop !== before) {
      options.onScroll?.();
    } else {
      // Hit end — keep looping only if velocity still wants to go that way
      // and content can still move; otherwise idle until pointer moves.
    }
    raf = requestAnimationFrame(frame);
  }

  function ensureLoop() {
    if (!raf && velocity !== 0) {
      raf = requestAnimationFrame(frame);
    }
  }

  function update(clientY: number) {
    const el = getScrollEl();
    if (!el) {
      stop();
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) {
      stop();
      return;
    }

    const topDist = clientY - rect.top;
    const bottomDist = rect.bottom - clientY;
    let next = 0;

    if (topDist < edgePx) {
      const t = 1 - Math.max(0, topDist) / edgePx;
      next = -maxSpeed * t * t;
    } else if (bottomDist < edgePx) {
      const t = 1 - Math.max(0, bottomDist) / edgePx;
      next = maxSpeed * t * t;
    }

    velocity = next;
    if (next === 0) {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      return;
    }
    ensureLoop();
  }

  function stop() {
    velocity = 0;
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  return { update, stop };
}

/** Nearest `.timeline-shell` ancestor (or self). */
export function closestTimelineShell(
  from: Element | null | undefined,
): HTMLElement | null {
  if (!from) return null;
  return (from as HTMLElement).closest?.(".timeline-shell") ?? null;
}
