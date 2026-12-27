import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useGT } from "gt-react";
import { PanelRightIcon, PictureInPicture2Icon } from "lucide-react";
import { createContext, type CSSProperties, type ReactNode, use, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { isElementOfAnyWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";
import { useNativeTitlebarHeight } from "~/lib/windowControlsOverlay";
import { Button } from "./ui/button";
import { DialogBackdrop } from "./ui/dialog";
import { usePortalContainer } from "./ui/portal-container";
import type { OpenPullRequest } from "../rightPanelStore";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

interface SurfaceModalControls {
  /** Where a pull request link inside the view opens, instead of the side panel. */
  readonly openPullRequest?: OpenPullRequest | undefined;
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
  /** Set for a modal that did not come from a side tab: opens the view as one. */
  readonly openInSidePanel?: (() => void) | undefined;
  /** The view calls it once it shows its content instead of placeholders. */
  readonly onContentReady?: (() => void) | undefined;
}

const SurfaceModalContext = createContext<SurfaceModalControls | null>(null);

/** Null where the view has no modal, as on the pull requests page. */
export const useSurfaceModal = () => use(SurfaceModalContext);

// An atomic move keeps scroll positions, focus and iframes; a plain append resets them.
function moveInto(slot: HTMLElement, node: HTMLElement) {
  if (slot.isConnected && node.isConnected && "moveBefore" in slot) slot.moveBefore(node, null);
  else slot.append(node);
}

/**
 * Shows a side tab's view, and moves it into a large modal on request. One DOM node holds
 * the view and moves between the two places, so an unsaved comment survives both ways.
 */
export function SurfaceModalHost({
  label,
  visible,
  children,
}: {
  label: string;
  /** False once the side panel hides, which also ends the modal. */
  visible: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (open && !visible) setOpen(false);
  return (
    <SurfaceModal label={label} open={open} setOpen={setOpen}>
      {children}
    </SurfaceModal>
  );
}

/**
 * While closed, the view stays mounted in place, or out of sight with `hiddenWhenClosed`. That
 * keeps its layout, because `display: none` would drop scroll positions and virtualized rows.
 */
export function SurfaceModal({
  label,
  open,
  setOpen,
  hiddenWhenClosed = false,
  revealed = true,
  openInSidePanel,
  onContentReady,
  openPullRequest,
  children,
}: SurfaceModalControls & {
  label: string;
  hiddenWhenClosed?: boolean;
  /** False keeps the open modal transparent, over its backdrop, until the view has loaded. */
  revealed?: boolean;
  children: ReactNode;
}) {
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
  const returnToSide = () => {
    const slot = sideSlotRef.current;
    if (slot && host.parentElement !== slot) moveInto(slot, host);
  };
  const attachModalSlot = (slot: HTMLDivElement) => {
    moveInto(slot, host);
    return returnToSide;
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
          const [source = null] = event.composedPath();
          // The code text marks every Esc as used, even with nothing to close.
          const inCode =
            isElementOfAnyWindow(source) &&
            source.closest("[data-content]") !== null &&
            source.closest("[data-search-panel]") === null;
          // A menu or dialog above the modal, an editor's own layer, or an IME takes this Esc.
          if (
            (event.defaultPrevented && !inCode) ||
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
      // Runs before the popup leaves the document; a move after that would reset scroll positions.
      onOpenChangeComplete={(nextOpen) => {
        if (!nextOpen) returnToSide();
      }}
    >
      <div
        ref={attachSideSlot}
        inert={hiddenWhenClosed}
        className={
          hiddenWhenClosed
            ? "pointer-events-none invisible fixed inset-8 -z-10 opacity-0"
            : "h-full min-h-0 w-full"
        }
      />
      {createPortal(
        <SurfaceModalContext
          value={{ open, setOpen, openInSidePanel, onContentReady, openPullRequest }}
        >
          {children}
        </SurfaceModalContext>,
        host,
      )}
      <DialogPrimitive.Portal container={portalContainer}>
        <DialogBackdrop animated={false} />
        <DialogPrimitive.Viewport
          style={{ "--surface-modal-top": `max(2rem, ${nativeTitlebarHeight}px)` } as CSSProperties}
          // Electron drag regions ignore z-index, so a press above the modal would move the window.
          className="fixed inset-0 z-50 flex items-center justify-center p-8 pt-(--surface-modal-top) [-webkit-app-region:no-drag]"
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
            aria-label={label}
            aria-modal="true"
            data-slot="dialog-popup"
            // Find and the other panel shortcuts act on the view, not on the chat behind it.
            data-preview-panel-mode="modal"
            className={cn(
              "relative flex size-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border bg-background text-foreground shadow-2xl/40 outline-none [-webkit-app-region:no-drag]",
              !revealed && "opacity-0",
            )}
          >
            <div ref={attachModalSlot} className="min-h-0 w-full flex-1" />
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function SurfaceModalToggle({ size }: { size: "icon-xs" | "icon-sm" }) {
  const gt = useGT();
  const modal = useSurfaceModal();
  if (!modal) return null;
  const { open, setOpen, openInSidePanel } = modal;
  const label = openInSidePanel
    ? gt`Open in side panel`
    : open
      ? gt`Return to side panel`
      : gt`Open in a modal`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size={size}
          variant="ghost"
          aria-label={label}
          onClick={openInSidePanel ?? (() => setOpen(!open))}
        />
      }
      label={open && !openInSidePanel ? gt`Return to side panel (Esc)` : label}
    >
      {open ? (
        <PanelRightIcon className="size-3.5" />
      ) : (
        <PictureInPicture2Icon className="size-3.5" />
      )}
    </SharedTooltipTrigger>
  );
}
