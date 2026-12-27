import {
  branchChangesStatusRevision,
  revisionedQuery,
} from "@t3tools/client-runtime/state/revisionedQuery";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { VcsStatusResult } from "@t3tools/contracts/git";

import { resolveChangesTotals } from "../components/GitActionsControl.logic";
import { useDiffPanelSessionStore } from "../diffPanelStore";
import { useFilesystemReadAccess } from "../state/filesystem";
import { useEnvironmentQuery } from "../state/query";
import { reviewEnvironment } from "../state/review";
import { useClientSettings } from "./useSettings";

/** Line totals that match the Diff panel's branch comparison. */
export function useChangesTotals({
  enabled,
  environmentId,
  cwd,
  gitStatus,
  baseRef,
  workspaceMutationId,
}: {
  readonly enabled: boolean;
  readonly environmentId: EnvironmentId | null;
  readonly cwd: string | null;
  readonly gitStatus: VcsStatusResult | null;
  /** The ref to compare against, when the viewer picked one. */
  readonly baseRef: string | null;
  readonly workspaceMutationId: string | null;
}) {
  const ignoreWhitespaceSetting = useClientSettings((settings) => settings.diffIgnoreWhitespace);
  const ignoreWhitespace =
    useDiffPanelSessionStore((state) => state.ignoreWhitespace) ?? ignoreWhitespaceSetting;
  const { canReadFiles } = useFilesystemReadAccess(environmentId);
  // Same input and workspace revision as the Diff panel's branch query, so both read one
  // cached result, under the same status detail.
  const statusRevision = branchChangesStatusRevision(gitStatus) ?? null;
  const preview = useEnvironmentQuery(
    enabled &&
      (gitStatus?.isRepo ?? true) &&
      canReadFiles &&
      statusRevision !== null &&
      environmentId !== null &&
      cwd !== null
      ? revisionedQuery(
          reviewEnvironment.diffPreview({
            environmentId,
            input: {
              cwd,
              ...(baseRef ? { baseRef } : {}),
              ignoreWhitespace,
              metadataOnly: true,
              sourceKind: "branch-range",
            },
          }),
          workspaceMutationId,
          { detail: statusRevision },
        )
      : null,
  );
  return resolveChangesTotals(
    gitStatus,
    preview.data?.sources.find((source) => source.kind === "branch-range"),
  );
}
