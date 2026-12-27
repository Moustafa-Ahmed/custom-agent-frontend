import { useAtomValue } from "@effect/atom-react";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  openFirstPullRequestListLines,
  resolveThreadCurrentPullRequestLink,
} from "@t3tools/client-runtime/thread-pull-requests";
import { percentOf } from "@t3tools/client-runtime/host-storage";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import {
  limitsNotice,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { ChevronUpIcon, CpuIcon, FileDiffIcon, MemoryStickIcon } from "lucide-react";
import type { ComponentProps, MouseEvent, ReactNode } from "react";

import { selectThreadBranchBaseRef, useDiffPanelStore } from "../../diffPanelStore";
import { useChangesTotals } from "../../hooks/useChangesTotals";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { usePullRequestChecksRefresh } from "../../hooks/usePullRequestChecksRefresh";
import { useClientSettings } from "../../hooks/useSettings";
import { type ThreadWorkspace, useThreadWorkspaceRevision } from "../../hooks/useWorkspaceRevision";
import { formatBytes } from "../../lib/formatBytes";
import { useOpenPrLink } from "../../lib/openPullRequestLink";
import { cn } from "../../lib/utils";
import { textDirection } from "../../textDirection";
import { useQuietThreadShell, useServerConfigs } from "../../state/entities";
import { useEnvironmentLabel, useEnvironmentMachineKind } from "../../state/environments";
import { pullRequestEnvironment } from "../../state/pullRequests";
import { useEnvironmentQuery } from "../../state/query";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { vcsEnvironment } from "../../state/vcs";
import { BranchToolbarBranchSelector } from "../BranchToolbarBranchSelector";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { PullRequestChecksPopover } from "../pullRequest/PullRequestChecksPopover";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import {
  pullRequestChecksState,
  resolvePullRequestState,
} from "../pullRequest/pullRequestPresentation";
import { providerClients } from "../settings/providerDriverMeta";
import { ChangeRequestStatusIcon, useLinkedPullRequestStatus } from "../ThreadStatusIndicators";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { barColor } from "../usage/UsageLimits";
import { ComposerControl } from "./ComposerControl";
import { useDiffTotalFormat } from "./DiffStatLabel";
import { openPullRequestModal } from "./PullRequestModal";
import { toneOf, useMachineLoad } from "./ThreadDetailsMachineLoad";
import type { ThreadDetailsPrRow } from "./ThreadDetailsPrRow";
import { ThreadDetailsThreadPrRows } from "./ThreadDetailsPrRows";
import { openUsageLimits } from "./ThreadDetailsUsage";

const MAX_USAGE_BARS = 5;
const NEAR_LIMIT_REMAINING_PERCENT = 10;
// refreshUsageLimits reads at most every five minutes; a shorter tick only keeps that on time.
const USAGE_REFRESH_TICK_MS = 60_000;

interface ThreadStatusBarProps extends Omit<
  ComponentProps<typeof BranchToolbarBranchSelector>,
  "displayMode" | "renderAfterBranch" | "className" | "ref"
> {
  readonly gitCwd: string | null;
  readonly isGitRepo: boolean;
  /** Its worktree does not exist yet, so `gitCwd` is a checkout whose changes it will not get. */
  readonly awaitsNewWorktree: boolean;
  readonly workspace: ThreadWorkspace;
  readonly onOpenChanges: () => void;
}

export function ThreadStatusBar({
  gitCwd,
  isGitRepo,
  awaitsNewWorktree,
  workspace,
  onOpenChanges,
  ...branchProps
}: ThreadStatusBarProps) {
  const gt = useGT();
  const { environmentId, threadId } = branchProps;
  const threadRef = { environmentId, threadId };
  return (
    <div
      role="group"
      aria-label={gt`Status bar`}
      data-thread-status-bar
      className={cn(
        "@container/status-bar box-content flex h-8 shrink-0 items-center justify-between gap-2 border-t border-sidebar-border bg-sidebar text-xs text-muted-foreground tabular-nums sm:h-7",
        // The sidebar's hover, filling the bar's height instead of the composer's rounded pill.
        "[&_:is(a,button)]:h-8 [&_:is(a,button)]:rounded-none sm:[&_:is(a,button)]:h-7 [&_:is(a,button):active]:scale-none! [&_:is(a,button):hover]:bg-sidebar-row-hover [&_:is(a,button)[data-popup-open]]:bg-sidebar-row-hover",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center overflow-x-clip">
        {isGitRepo && gitCwd !== null ? (
          <BranchToolbarBranchSelector
            {...branchProps}
            className="min-w-0"
            renderAfterBranch={(branch) => (
              <>
                {awaitsNewWorktree ? null : (
                  <StatusBarGit
                    threadRef={threadRef}
                    cwd={gitCwd}
                    workspace={workspace}
                    onOpenChanges={onOpenChanges}
                  />
                )}
                <ThreadDetailsThreadPrRows
                  {...branch}
                  threadRef={threadRef}
                  CurrentRow={StatusBarPullRequest}
                />
                <StatusBarMorePullRequests threadRef={threadRef} />
              </>
            )}
          />
        ) : null}
      </div>
      <div className="flex shrink-0 items-center">
        <StatusBarUsage environmentId={environmentId} />
        <StatusBarMachine environmentId={environmentId} />
      </div>
    </div>
  );
}

function StatusBarGit({
  threadRef,
  cwd,
  workspace,
  onOpenChanges,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string;
} & Pick<ThreadStatusBarProps, "workspace" | "onOpenChanges">) {
  const gt = useGT();
  const format = useDiffTotalFormat();
  const { environmentId } = threadRef;
  const { data: gitStatus } = useEnvironmentQuery(
    vcsEnvironment.status({ environmentId, input: { cwd } }),
  );
  const totals = useChangesTotals({
    enabled: true,
    environmentId,
    cwd,
    gitStatus,
    baseRef: useDiffPanelStore((state) => selectThreadBranchBaseRef(state, threadRef)),
    workspaceMutationId: useThreadWorkspaceRevision(workspace),
  });
  const additions = totals?.insertions ?? 0;
  const deletions = totals?.deletions ?? 0;
  const ahead = gitStatus?.aheadCount ?? 0;
  const behind = gitStatus?.behindCount ?? 0;
  const syncLabel = gt`${{ ahead }} to push, ${{ behind }} to pull`;
  return (
    <>
      {ahead > 0 || behind > 0 ? (
        <SharedTooltipTrigger
          render={
            <span role="img" aria-label={syncLabel} className="me-1 flex shrink-0 gap-1">
              {ahead > 0 ? <span>↑{ahead}</span> : null}
              {behind > 0 ? <span>↓{behind}</span> : null}
            </span>
          }
          label={syncLabel}
        />
      ) : null}
      {additions > 0 || deletions > 0 ? (
        <SharedTooltipTrigger
          render={<ComposerControl size="xs" onClick={onOpenChanges} />}
          label={gt`Open diff`}
        >
          <span
            role="group"
            aria-label={gt`${{ additions }} additions, ${{ deletions }} deletions`}
            className="flex items-center gap-1.5 font-medium tabular-nums"
          >
            <FileDiffIcon aria-hidden className="size-3" />
            {additions > 0 ? (
              <span aria-hidden className="text-diff-addition-foreground">
                +{format(additions)}
              </span>
            ) : null}
            {deletions > 0 ? (
              <span aria-hidden className="text-diff-deletion-foreground">
                −{format(deletions)}
              </span>
            ) : null}
          </span>
        </SharedTooltipTrigger>
      ) : null}
    </>
  );
}

function StatusBarPullRequest(row: ComponentProps<typeof ThreadDetailsPrRow>) {
  const { environmentId, project, number } = row;
  const supportsChecks =
    useServerConfigs().get(environmentId)?.environment.capabilities.pullRequestChecks === true;
  const repository = sourceControlClients.repositorySelector(project?.repositoryIdentity);
  const target = row.reference ?? (repository === null ? null : { repository, number });
  // The checks alone cost GitHub one request; the whole pull request costs three.
  const query = useEnvironmentQuery(
    supportsChecks && project !== null && target !== null
      ? pullRequestEnvironment.checks({
          environmentId,
          input: { ...target, projectId: project.id },
        })
      : null,
  );
  const checks = query.data?.checks ?? [];
  const checksState = pullRequestChecksState(checks);
  usePullRequestChecksRefresh({
    refresh: () => {
      if (!query.isPending) query.refresh();
    },
    enabled: query.data?.state === "open",
    key: `status-bar-pr-checks:${environmentId}:${project?.id}:${target?.repository}:${number}`,
    checks,
  });
  return (
    <>
      <SharedTooltipTrigger
        render={<ComposerControl size="xs" aria-label={row.label} onClick={row.onOpen} />}
        label={row.label}
      >
        {row.pr ? (
          <ChangeRequestStatusIcon
            state={row.pr.state}
            isDraft={row.pr.isDraft}
            className={cn("size-3", row.status?.colorClass)}
          />
        ) : (
          <PullRequestGlyph.pullRequest className="size-3" />
        )}
        #{row.number}
      </SharedTooltipTrigger>
      {checksState !== null ? (
        <PullRequestChecksPopover
          checksState={checksState}
          checks={checks}
          variant="count"
          render={<ComposerControl size="xs" />}
        />
      ) : null}
    </>
  );
}

/** The thread's other pull requests, drawn from what the client already has, so it opens complete. */
function StatusBarMorePullRequests({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const thread = useQuietThreadShell(threadRef);
  const openPrLink = useOpenPrLink(threadRef, openPullRequestModal);
  const links = thread?.pullRequests ?? [];
  const current = resolveThreadCurrentPullRequestLink(links);
  const rest = openFirstPullRequestListLines(links).filter(({ link }) => link !== current);
  if (!thread || rest.length === 0) return null;
  return (
    // Modal menus lock the page's scroll, which can move the chat.
    <Menu modal={false}>
      <MenuTrigger render={<ComposerControl size="xs" />}>
        <T>
          +<Var>{rest.length}</Var> more
        </T>
        <ChevronUpIcon aria-hidden className="size-3" />
      </MenuTrigger>
      <MenuPopup side="top" align="start" className="max-h-76.5 w-96">
        {rest.map(({ link }) => (
          <StatusBarPullRequestItem
            key={link.url}
            thread={thread}
            link={link}
            onOpen={(event) => openPrLink(event, link.url)}
          />
        ))}
      </MenuPopup>
    </Menu>
  );
}

function StatusBarPullRequestItem({
  thread,
  link,
  onOpen,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly link: ThreadPullRequestLink;
  readonly onOpen: (event: MouseEvent<HTMLElement>) => void;
}) {
  const m = useMessages();
  const pr = useLinkedPullRequestStatus(thread.environmentId, thread.projectId, link)?.pr ?? null;
  const state = pr && resolvePullRequestState({ state: pr.state, isDraft: pr.isDraft ?? false }, m);
  const Icon = state?.Icon ?? PullRequestGlyph.pullRequest;
  const title = pr?.title ?? link.repository;
  return (
    <MenuItem onClick={onOpen} aria-description={state?.label}>
      <Icon aria-hidden className={cn("size-3.5", state?.toneClassName)} />
      <MenuItemLabel className="flex-1" dir={textDirection(title)}>
        {title}
      </MenuItemLabel>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">#{link.number}</span>
    </MenuItem>
  );
}

function StatusBarUsage({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  useLiveRefresh(
    () => {
      void refreshUsageLimits(
        environmentId,
        () => refreshProviders({ environmentId, input: { limitsOnly: true, fresh: false } }),
        true,
      );
    },
    {
      key: `status-bar-usage:${environmentId}`,
      intervalMs: USAGE_REFRESH_TICK_MS,
      refreshOnShow: true,
    },
  );
  const percentLabel = (remaining: number) =>
    showUsed ? gt`${{ used: 100 - remaining }}% used` : gt`${{ remaining }}% left`;
  const bars = providers
    .flatMap((provider) => {
      const limits = provider.enabled ? provider.usageLimits : undefined;
      if (!limits || limitsNotice(limits) !== null) return [];
      return {
        id: provider.instanceId,
        name:
          provider.displayName ??
          providerClients.get(provider.driver)?.label ??
          String(provider.driver),
        color: normalizeProviderAccentColor(provider.accentColor) ?? barColor(provider.driver),
        remaining: Math.min(...limits.windows.map(remainingPercent)),
        windows: limits.windows,
      };
    })
    .slice(0, MAX_USAGE_BARS);
  if (bars.length === 0) return null;
  return (
    <SharedTooltipTrigger
      render={
        <ComposerControl
          size="xs"
          render={
            <Link
              to="/usage"
              onClick={openUsageLimits}
              aria-label={[
                gt`Usage limits`,
                ...bars.map((bar) => `${bar.name}: ${percentLabel(bar.remaining)}`),
              ].join(". ")}
            />
          }
        />
      }
      label={
        <div className="flex flex-col gap-1.5">
          {bars.map((bar) => (
            <div key={bar.id} className="flex flex-col">
              <span className="flex items-center gap-1.5 text-foreground">
                <span
                  aria-hidden
                  className="size-2 rounded-full"
                  style={{ backgroundColor: bar.color }}
                />
                {bar.name}
              </span>
              {bar.windows.map((window) => (
                <span key={window.id} className="ps-3.5 text-muted-foreground tabular-nums">
                  {window.label}: {percentLabel(remainingPercent(window))}
                </span>
              ))}
            </div>
          ))}
        </div>
      }
    >
      {bars.map((bar) => (
        <span
          key={bar.id}
          aria-hidden
          data-near-limit={bar.remaining <= NEAR_LIMIT_REMAINING_PERCENT ? "" : undefined}
          className="-mx-0.5 rounded-sm border border-transparent p-px data-near-limit:border-destructive"
        >
          <span className="flex h-3.5 w-1.5 items-end overflow-hidden rounded-xs bg-muted-foreground/25 forced-colors:outline">
            <span
              className="w-full forced-colors:bg-[Highlight]"
              style={{
                height: `${usageLimitDisplayPercent(bar.remaining, showUsed)}%`,
                backgroundColor: bar.color,
              }}
            />
          </span>
        </span>
      ))}
    </SharedTooltipTrigger>
  );
}

function StatusBarMachine({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const name = useEnvironmentLabel(environmentId);
  const kind = useEnvironmentMachineKind(environmentId);
  const { snapshot, pressure } = useMachineLoad(environmentId) ?? {};
  const cpu = percentText(snapshot?.cpuUtilization);
  const totalMemory = snapshot?.totalMemoryBytes ?? 0;
  const usedMemory = totalMemory - (snapshot?.availableMemoryBytes ?? 0);
  const memory = percentText(totalMemory > 0 ? usedMemory / totalMemory : null);
  const cpuLabel = gt({ context: "machine load row label" })`CPU`;
  const memoryLabel = gt({ context: "machine load row label" })`Memory`;
  return (
    <>
      {name === null ? null : (
        <StatusBarInfo label={name} className="hidden @xl/status-bar:flex">
          <EnvironmentMachineIcon kind={kind} className="size-3 shrink-0" />
          <span dir={textDirection(name)} className="max-w-40 truncate">
            {name}
          </span>
        </StatusBarInfo>
      )}
      <StatusBarInfo label={`${cpuLabel}: ${cpu}`} tone={toneOf(pressure?.cpu)}>
        <CpuIcon aria-hidden className="size-3" />
        {/* Wide enough for most readings, so a new one does not move the items beside it. */}
        <span className="min-w-[3ch]">{cpu}</span>
      </StatusBarInfo>
      <StatusBarInfo
        label={`${memoryLabel}: ${snapshot ? `${formatBytes(usedMemory)} / ${formatBytes(totalMemory)}` : memory}`}
        tone={toneOf(pressure?.memory)}
      >
        <MemoryStickIcon aria-hidden className="size-3" />
        <span className="min-w-[3ch]">{memory}</span>
      </StatusBarInfo>
    </>
  );
}

const percentText = (share: number | null | undefined) =>
  share == null ? "–" : `${percentOf(share)}%`;

/** An item that only informs: focusable for its tooltip, without the hover of a control. */
function StatusBarInfo({
  label,
  tone = null,
  className,
  children,
}: {
  readonly label: string;
  readonly tone?: ReturnType<typeof toneOf>;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          tabIndex={0}
          aria-label={label}
          className={cn(
            "flex h-6 items-center gap-1 rounded-(--control-radius) px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            // Only the icon takes the tone: a theme's warning color need not be readable as text here.
            tone && "text-sidebar-foreground",
            tone === "error" && "[&>svg]:text-error",
            tone === "warning" && "[&>svg]:text-warning",
            className,
          )}
        />
      }
      label={label}
    >
      {children}
    </SharedTooltipTrigger>
  );
}
