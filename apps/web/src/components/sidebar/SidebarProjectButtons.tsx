import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { T } from "gt-react";

import { cn } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { ProjectFavicon } from "../ProjectFavicon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const MAX_PROJECT_BUTTONS = 4;
const BUTTON_CLASS =
  "relative flex h-7 cursor-pointer items-center justify-center rounded-md text-xs font-medium text-sidebar-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const UNSELECTED_CLASS = "opacity-40 hover:opacity-100 focus-visible:opacity-100";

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
  const openCounts = new Map<string, number>();
  for (const thread of filterVisibleThreadListThreads(props.threads, {
    delegatedUnderParent: props.delegatedUnderParent,
  })) {
    if (thread.settledOverride === "settled" || effectiveSnoozed(thread, { now })) continue;
    const key = `${thread.environmentId}:${thread.projectId}`;
    openCounts.set(key, (openCounts.get(key) ?? 0) + 1);
  }
  const filtered = selectedKeys.length > 0;
  const shown = projects
    .map((project) => ({
      project,
      selected: selectedKeys.includes(project.projectKey),
      count: project.memberProjectRefs.reduce(
        (total, ref) => total + (openCounts.get(`${ref.environmentId}:${ref.projectId}`) ?? 0),
        0,
      ),
    }))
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
        className={cn(BUTTON_CLASS, "mr-1 px-0.5", filtered && UNSELECTED_CLASS)}
        onClick={() => props.onSelect([])}
      >
        <T>All</T>
      </button>
      {shown.map(({ project, selected, count }) => (
        <SharedTooltipTrigger
          key={project.projectKey}
          label={project.displayName}
          render={
            <button
              type="button"
              aria-label={`${project.displayName}: ${count}`}
              aria-pressed={selected}
              className={cn(BUTTON_CLASS, "w-8", filtered && !selected && UNSELECTED_CLASS)}
              onClick={(event) => {
                if (event.shiftKey) props.onToggle(project.projectKey);
                else
                  props.onSelect(selected && selectedKeys.length === 1 ? [] : [project.projectKey]);
              }}
            />
          }
        >
          <ProjectFavicon
            project={project}
            fallbackProjects={groupIconFallbacks(project.memberProjects, project)}
            className="size-5"
          />
          <span className="absolute right-0 bottom-0 min-w-3 rounded-full bg-sidebar px-0.5 text-center text-3xs leading-3 tabular-nums">
            {count}
          </span>
        </SharedTooltipTrigger>
      ))}
    </div>
  );
}
