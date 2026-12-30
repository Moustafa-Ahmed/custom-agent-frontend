import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { T, useMessages } from "gt-react";

import { cn } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useUiStateStore } from "~/uiStateStore";
import { ProjectFavicon } from "../ProjectFavicon";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { FOLDER_DOT_LABEL } from "./SidebarProjectFolderHeader";

const MAX_PROJECT_BUTTONS = 4;
const BUTTON_CLASS =
  "group/project-button relative flex h-7 cursor-pointer items-center justify-center rounded-md text-xs font-medium text-sidebar-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
// On the button's content, so the dot stays bright while its project is not selected.
const UNSELECTED_CLASS =
  "opacity-40 group-hover/project-button:opacity-100 group-focus-visible/project-button:opacity-100";

/** One-click project filters for the projects with the most open threads. */
export function SidebarProjectButtons(props: {
  readonly projects: readonly SidebarProjectSnapshot[];
  readonly selectedKeys: readonly string[];
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly now: string;
  readonly onSelect: (keys: readonly string[]) => void;
  readonly onToggle: (key: string) => void;
}) {
  const { projects, selectedKeys, now } = props;
  const m = useMessages();
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const openThreads = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of filterVisibleThreadListThreads(props.threads, {
    delegatedUnderParent: props.delegatedUnderParent,
  })) {
    if (thread.settledOverride === "settled" || effectiveSnoozed(thread, { now })) continue;
    const key = `${thread.environmentId}:${thread.projectId}`;
    const threadKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const lastVisitedAt =
      resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAtById[threadKey]) ?? null;
    const projectThreads = openThreads.get(key) ?? [];
    projectThreads.push({ ...thread, lastVisitedAt });
    openThreads.set(key, projectThreads);
  }
  const filtered = selectedKeys.length > 0;
  const shown = projects
    .map((project) => {
      const threads = project.memberProjectRefs.flatMap(
        (ref) => openThreads.get(`${ref.environmentId}:${ref.projectId}`) ?? [],
      );
      const resting = threads.filter((thread) => resolveSidebarFolderDot([thread]) !== "working");
      return {
        project,
        selected: selectedKeys.includes(project.projectKey),
        count: threads.length,
        // Anything that waits for the user, an unread result too, comes before work.
        dot: resolveSidebarFolderDot(resting) ?? resolveSidebarFolderDot(threads),
      };
    })
    .toSorted((a, b) => b.count - a.count)
    .filter(({ selected, count }, rank) => selected || (count > 0 && rank < MAX_PROJECT_BUTTONS))
    // By name, so a count that changes does not move the buttons.
    .toSorted((a, b) => a.project.displayName.localeCompare(b.project.displayName));
  if (!filtered && shown.length < 2) return null;

  return (
    <div className="-mx-2 mt-1 -mb-2 flex flex-wrap items-center gap-0.5 border-b border-sidebar-border px-4 pb-2">
      <button
        type="button"
        aria-pressed={!filtered}
        className={cn(BUTTON_CLASS, "mr-1 px-0.5")}
        onClick={() => props.onSelect([])}
      >
        <span className={cn(filtered && UNSELECTED_CLASS)}>
          <T>All</T>
        </span>
      </button>
      {shown.map(({ project, selected, count, dot }) => (
        <SharedTooltipTrigger
          key={project.projectKey}
          label={project.displayName}
          render={
            <button
              type="button"
              aria-label={`${project.displayName}: ${count}${dot ? m(FOLDER_DOT_LABEL[dot]) : ""}`}
              aria-pressed={selected}
              className={cn(BUTTON_CLASS, "w-8")}
              onClick={(event) => {
                if (event.shiftKey) props.onToggle(project.projectKey);
                else
                  props.onSelect(selected && selectedKeys.length === 1 ? [] : [project.projectKey]);
              }}
            />
          }
        >
          <span className={cn(filtered && !selected && UNSELECTED_CLASS)}>
            <ProjectFavicon
              project={project}
              fallbackProjects={groupIconFallbacks(project.memberProjects, project)}
              className="size-5"
            />
            <span className="absolute right-0 bottom-0 min-w-3 rounded-full bg-sidebar px-0.5 text-center text-3xs leading-3 tabular-nums">
              {count}
            </span>
          </span>
          {dot ? (
            <span
              className={cn(
                "absolute top-0 right-0.5 size-2.5 rounded-full border-2 border-sidebar",
                dot === "working"
                  ? "bg-info dark:bg-dot-working"
                  : "bg-success dark:bg-dot-attention",
              )}
            />
          ) : null}
        </SharedTooltipTrigger>
      ))}
    </div>
  );
}
