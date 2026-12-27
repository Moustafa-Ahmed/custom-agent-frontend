import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useGT } from "gt-react";
import { type CSSProperties, type ReactNode, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useNativeTitlebarHeight } from "~/lib/windowControlsOverlay";
import { DialogBackdrop } from "../ui/dialog";
import { usePortalContainer } from "../ui/portal-container";

export interface PullRequestModalControls {
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
}

// An atomic move keeps scroll positions, focus and iframes; a plain append resets them.
function moveInto(slot: HTMLElement, node: HTMLElement) {
  if (slot.isConnected && node.isConnected && slot.ownerDocument === node.ownerDocument) {
    if ("moveBefore" in slot) {
      slot.moveBefore(node, null);
      return;
    }
  }
  slot.append(node);
}

/**
 * Shows a side tab's pull request, and moves it into a large modal on request. One DOM node holds
 * the view and moves between the two places, so an unsaved comment survives both ways.
 */
export function PullRequestModalHost({
  children,
}: {
  children: (modal: PullRequestModalControls) => ReactNode;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [host] = useState(() => {
    const node = document.createElement("div");
    node.className = "h-full min-h-0 w-full";
    return node;
  });
  const sideSlotRef = useRef<HTMLDivElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  // Text selection that ends on the backdrop is not a dismissal.
  const backdropPressRef = useRef(false);
  const portalContainer = usePortalContainer();
  const nativeTitlebarHeight = useNativeTitlebarHeight();
  const attachSideSlot = (slot: HTMLDivElement) => {
    sideSlotRef.current = slot;
    moveInto(slot, host);
    return () => {
      sideSlotRef.current = null;
    };
  };
  const attachModalSlot = (slot: HTMLDivElement) => {
    moveInto(slot, host);
    return () => {
      if (sideSlotRef.current) moveInto(sideSlotRef.current, host);
    };
  };
  return (
    <DialogPrimitive.Root
      open={open}
      // The view's menus render outside the popup in React's tree, so a focus trap would fight them.
      modal={false}
      disablePointerDismissal
      onOpenChange={(nextOpen, eventDetails) => {
        if (nextOpen) return;
        if (eventDetails.reason === "escape-key") {
          const { event } = eventDetails;
          const target = event.target;
          // A menu or dialog above the modal, an editor's own layer, or an IME takes this Esc.
          if (
            event.defaultPrevented ||
            event.repeat ||
            event.isComposing ||
            event.keyCode === 229 ||
            (target instanceof Node &&
              target !== target.ownerDocument?.body &&
              !popupRef.current?.contains(target))
          ) {
            return eventDetails.cancel();
          }
        }
        setOpen(false);
      }}
    >
      <div ref={attachSideSlot} className="h-full min-h-0 w-full" />
      {createPortal(children({ open, setOpen }), host)}
      <DialogPrimitive.Portal container={portalContainer}>
        <DialogBackdrop />
        <DialogPrimitive.Viewport
          style={{ "--pr-modal-top": `max(2rem, ${nativeTitlebarHeight}px)` } as CSSProperties}
          // Electron drag regions ignore z-index, so a press above the modal would move the window.
          className="fixed inset-0 z-50 flex items-center justify-center p-8 pt-(--pr-modal-top) [-webkit-app-region:no-drag]"
          onPointerDown={(event) => {
            backdropPressRef.current = event.target === event.currentTarget;
          }}
          onClick={(event) => {
            if (backdropPressRef.current && event.target === event.currentTarget) setOpen(false);
            backdropPressRef.current = false;
          }}
        >
          <DialogPrimitive.Popup
            ref={popupRef}
            initialFocus={popupRef}
            aria-label={gt`Pull request`}
            aria-modal="true"
            data-slot="dialog-popup"
            className="relative flex size-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border bg-background text-foreground shadow-2xl/40 outline-none transition-opacity duration-150 ease-out [-webkit-app-region:no-drag] data-ending-style:opacity-0 data-starting-style:opacity-0"
          >
            <div ref={attachModalSlot} className="min-h-0 w-full flex-1" />
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
