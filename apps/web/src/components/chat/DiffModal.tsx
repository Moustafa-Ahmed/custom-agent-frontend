import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import type { DraftId } from "../../composerDraftStore";
import { type ThreadWorkspace, useThreadWorkspaceRevision } from "../../hooks/useWorkspaceRevision";
import { lazyPanel } from "../../lib/lazyPanel";
import { useRightPanelStore } from "../../rightPanelStore";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { SurfaceModal } from "../SurfaceModalHost";
import {
  closeOverlayWhenPanelOpens,
  closeThreadOverlay,
  makeThreadOverlayAtom,
  useThreadOverlay,
} from "./ChatOverlayHosts";

const DiffPanel = lazyPanel(() => import("../DiffPanel"));

// A diff slower than this shows its loading state instead of an empty backdrop.
const MAX_REVEAL_DELAY_MS = 600;

const diffModalAtom = makeThreadOverlayAtom<true>("diff-modal");
closeOverlayWhenPanelOpens(diffModalAtom);

export function openDiffModal(threadRef: ScopedThreadRef): void {
  appAtomRegistry.set(diffModalAtom, { threadKey: scopedThreadKey(threadRef), value: true });
}

export const preloadDiffModal = DiffPanel.preload;

interface DiffModalHostProps {
  readonly threadRef: ScopedThreadRef;
  /** Null for a new thread that has no server thread yet. */
  readonly serverThreadRef: ScopedThreadRef | null;
  readonly composerDraftTarget: ScopedThreadRef | DraftId;
  readonly workspace: ThreadWorkspace;
}

/** The diff over the chat, apart from the side panel's own diff tab. Key it by thread. */
export function DiffModalHost(props: DiffModalHostProps) {
  const open = useThreadOverlay(diffModalAtom, scopedThreadKey(props.threadRef)) !== null;
  // Stays mounted once opened, so closing it does not drop an unsaved comment.
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened ? <DiffModal {...props} open={open} /> : null;
}

function DiffModal({
  threadRef,
  serverThreadRef,
  composerDraftTarget,
  workspace,
  open,
}: DiffModalHostProps & { readonly open: boolean }) {
  const gt = useGT();
  const revision = useThreadWorkspaceRevision(workspace);
  const [revealed, setRevealed] = useState(false);
  if (!open && revealed) setRevealed(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timer that shows a slow diff's loading state
  useEffect(() => {
    if (!open || revealed) return;
    const timer = setTimeout(() => setRevealed(true), MAX_REVEAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [open, revealed]);
  return (
    <SurfaceModal
      label={gt`Diff`}
      open={open}
      setOpen={(next) => (next ? openDiffModal(threadRef) : closeThreadOverlay(diffModalAtom))}
      openInSidePanel={() => {
        closeThreadOverlay(diffModalAtom);
        useRightPanelStore.getState().open(threadRef, "diff");
      }}
      onContentReady={() => setRevealed(true)}
      revealed={revealed}
      hiddenWhenClosed
    >
      <DiffPanel
        mode="embedded"
        threadRef={serverThreadRef}
        composerDraftTarget={composerDraftTarget}
        workspaceMutationId={revision}
        visible={open}
      />
    </SurfaceModal>
  );
}
