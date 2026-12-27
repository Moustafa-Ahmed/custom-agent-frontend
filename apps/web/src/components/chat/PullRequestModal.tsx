import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { lazy, Suspense, use, useState } from "react";

import type { DraftId } from "../../composerDraftStore";
import type { ShortcutMatchContext } from "../../keybindings";
import { trackRequiredChunkLoad } from "../../lib/chunkReloadGuard";
import {
  type OpenPullRequest,
  pullRequestSurface,
  type PullRequestSurface,
  useRightPanelStore,
} from "../../rightPanelStore";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { pullRequestPanelContext } from "../pullRequest/pullRequestDetail.logic";
import { PullRequestDetailGhost } from "../pullRequest/PullRequestGhosts";
import { PullRequestsUnavailableState } from "../pullRequest/PullRequestsUnavailableState";
import { SurfaceModal } from "../SurfaceModalHost";
import { BackgroundThreadContext } from "./backgroundThread";
import {
  closeOverlayWhenPanelOpens,
  closeThreadOverlay,
  makeThreadOverlayAtom,
  useThreadOverlay,
} from "./ChatOverlayHosts";
import { loadPullRequestDetailPanel } from "./rightPanelSurfacePreload";

const PullRequestDetailPanel = lazy(() => trackRequiredChunkLoad(loadPullRequestDetailPanel));

const pullRequestModalAtom = makeThreadOverlayAtom<PullRequestSurface>("pull-request-modal");
closeOverlayWhenPanelOpens(pullRequestModalAtom);

/** Takes the same arguments as the side panel's `openPullRequest`. */
export const openPullRequestModal: OpenPullRequest = (threadRef, target) => {
  const { revealUrl } = target;
  appAtomRegistry.set(pullRequestModalAtom, {
    threadKey: scopedThreadKey(threadRef),
    value: { ...pullRequestSurface(target), ...(revealUrl === undefined ? {} : { revealUrl }) },
  });
};

interface PullRequestModalHostProps {
  readonly threadRef: ScopedThreadRef;
  readonly environmentId: EnvironmentId;
  readonly composerDraftTarget: ScopedThreadRef | DraftId;
  readonly getShortcutContext: () => ShortcutMatchContext;
  readonly pullRequest: Parameters<typeof pullRequestPanelContext>[0] & {
    readonly capabilityKnown: boolean;
    readonly supported: boolean;
  };
}

/** A pull request over the chat, apart from the side panel's own tabs. Key it by thread. */
export function PullRequestModalHost(props: PullRequestModalHostProps) {
  const shown = useThreadOverlay(pullRequestModalAtom, scopedThreadKey(props.threadRef));
  // Stays mounted once opened, so closing it does not drop an unsaved comment.
  const [last, setLast] = useState(shown);
  if (shown !== null && shown !== last) setLast(shown);
  const surface = shown ?? last;
  return surface ? <PullRequestModal {...props} surface={surface} open={shown !== null} /> : null;
}

function PullRequestModal({
  threadRef,
  environmentId: threadEnvironmentId,
  composerDraftTarget,
  getShortcutContext,
  pullRequest,
  surface,
  open,
}: PullRequestModalHostProps & { readonly surface: PullRequestSurface; readonly open: boolean }) {
  const gt = useGT();
  const background = use(BackgroundThreadContext);
  const environmentId = (surface.environmentId as EnvironmentId | undefined) ?? threadEnvironmentId;
  const [settledSurface, setSettledSurface] = useState<PullRequestSurface | null>(null);
  return (
    <SurfaceModal
      label={gt`Pull request`}
      open={open}
      setOpen={(next) => {
        if (next) openPullRequestModal(threadRef, surface);
        else closeThreadOverlay(pullRequestModalAtom);
      }}
      openInSidePanel={() => {
        closeThreadOverlay(pullRequestModalAtom);
        useRightPanelStore.getState().openPullRequest(threadRef, surface);
      }}
      openPullRequest={openPullRequestModal}
      hiddenWhenClosed
    >
      {/* Stops its reads and listeners while closed, as for a thread kept under Settings. */}
      <BackgroundThreadContext value={background || !open}>
        {!pullRequest.capabilityKnown ? (
          <PullRequestDetailGhost />
        ) : !pullRequest.supported ? (
          <PullRequestsUnavailableState
            title={gt`Pull requests unavailable`}
            error={gt`Update this environment's T3 Code server to browse pull requests.`}
          />
        ) : (
          <Suspense fallback={<PullRequestDetailGhost />}>
            <PullRequestDetailPanel
              key={surface.id}
              environmentId={environmentId}
              threadRef={threadRef}
              reference={{
                projectId: surface.projectId as ProjectId,
                ...(surface.host ? { host: surface.host } : {}),
                repository: surface.repository,
                number: surface.number,
              }}
              context={pullRequestPanelContext(pullRequest, surface)}
              composerDraftTarget={composerDraftTarget}
              shortcutsEnabled={open}
              getShortcutContext={getShortcutContext}
              revealUrl={surface === settledSurface ? undefined : surface.revealUrl}
              onRevealSettled={() => setSettledSurface(surface)}
              onSelectPullRequest={({ host, ...reference }) =>
                openPullRequestModal(threadRef, {
                  ...(surface.environmentId === undefined
                    ? {}
                    : { environmentId: surface.environmentId }),
                  ...reference,
                  ...(host ? { host } : {}),
                })
              }
            />
          </Suspense>
        )}
      </BackgroundThreadContext>
    </SurfaceModal>
  );
}
