import { observeResize } from "~/lib/observeResize";

// Working rows stop docking here, so the threads above always keep the other half of the sidebar.
const MAX_DOCK_SHARE = 0.5;
// The list's `gap-px`.
const ROW_GAP = 1;
// A shelf shows less than this much of its rows when only its header is in view.
const MIN_VISIBLE_ROWS = 36;

export type SidebarShelf = "working" | "snoozed" | "settled";

/**
 * Keeps the shelf headers and the Working rows at the bottom edge of the sidebar while the list
 * scrolls under them. They stay in the list and only turn sticky, so dragging and keyboard order
 * still see one column. The list styles `data-docked` children.
 */
export function createSidebarDock(list: HTMLUListElement) {
  const scroller = list.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
  let docked: HTMLElement[] = [];
  let enabled = true;
  const observed = new Map<HTMLElement, () => void>();

  const undock = (node: HTMLElement) => {
    observed.get(node)?.();
    observed.delete(node);
    delete node.dataset.docked;
    node.style.bottom = "";
  };
  const layout = () => {
    const next: HTMLElement[] = [];
    if (enabled && scroller) {
      const rows: HTMLElement[] = [];
      let shelf: string | undefined;
      let height = 0;
      for (const node of list.children) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.dataset.sidebarShelf !== undefined) {
          shelf = node.dataset.sidebarShelf;
          next.push(node);
          height += node.offsetHeight + ROW_GAP;
        } else if (shelf === "working") {
          rows.push(node);
        }
      }
      const visibleRows: HTMLElement[] = [];
      for (const row of rows) {
        height += row.offsetHeight + ROW_GAP;
        if (height > scroller.clientHeight * MAX_DOCK_SHARE) break;
        visibleRows.push(row);
      }
      // Working is the first shelf, so its rows follow the first header.
      next.splice(1, 0, ...visibleRows);
    }
    // Whole-pixel heights would shift the dock by a fraction where it meets its place in the list.
    const heights = next.map((node) => node.getBoundingClientRect().height);
    const kept = new Set(next);
    for (const node of docked) {
      if (!kept.has(node)) undock(node);
    }
    let bottom = 0;
    for (let index = next.length - 1; index >= 0; index--) {
      const node = next[index]!;
      node.dataset.docked = index === 0 ? "first" : "";
      node.style.bottom = `${bottom}px`;
      bottom += heights[index]! + ROW_GAP;
      if (!observed.has(node)) observed.set(node, observeResize(node, layout));
    }
    list.style.setProperty("--sidebar-dock-height", `${bottom}px`);
    docked = next;
  };
  const stopObservingScroller = scroller ? observeResize(scroller, layout) : undefined;
  layout();

  return {
    update(nextEnabled: boolean) {
      enabled = nextEnabled;
      layout();
    },
    /** Scrolls to a shelf's rows when they are below the visible list. Returns whether it scrolled. */
    reveal(shelf: SidebarShelf) {
      const header = docked.find((node) => node.dataset.sidebarShelf === shelf);
      const firstRow = header?.nextElementSibling;
      if (!scroller || !header || !(firstRow instanceof HTMLElement)) return false;
      if (firstRow.dataset.docked !== undefined) return false;
      const bounds = scroller.getBoundingClientRect();
      const top = firstRow.getBoundingClientRect().top;
      const visibleBottom = bounds.bottom - Number.parseFloat(header.style.bottom);
      if (top <= visibleBottom - MIN_VISIBLE_ROWS) return false;
      const before = scroller.scrollTop;
      scroller.scrollTop += top - (bounds.top + bounds.height / 2);
      return scroller.scrollTop !== before;
    },
    dispose() {
      stopObservingScroller?.();
      for (const node of docked) undock(node);
      list.style.removeProperty("--sidebar-dock-height");
    },
  };
}
