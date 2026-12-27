import { useAtomValue } from "@effect/atom-react";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import {
  limitsNotice,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react";

import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { useClientSettings } from "../../hooks/useSettings";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { primaryServerProvidersAtom, serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { providerClients } from "../settings/providerDriverMeta";
import { PROVIDER_PRESENTATION } from "./usageProviders";

const MAX_BARS = 3;
const NEAR_LIMIT_REMAINING_PERCENT = 10;
// refreshUsageLimits reads at most every five minutes; a shorter tick only keeps that on time.
const REFRESH_TICK_MS = 60_000;

/** Bars for the first providers' tightest limits, and a tooltip with every provider's limits. */
export function useUsageLimitBars() {
  const gt = useGT();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const environmentId = usePrimaryEnvironmentId();
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  useLiveRefresh(
    environmentId &&
      (() => {
        const input = { limitsOnly: true, fresh: false };
        void refreshUsageLimits(
          environmentId,
          () => refreshProviders({ environmentId, input }),
          true,
        );
      }),
    { key: `sidebar-usage:${environmentId}`, intervalMs: REFRESH_TICK_MS, refreshOnShow: true },
  );
  const percentLabel = (remaining: number) =>
    showUsed ? gt`${{ used: 100 - remaining }}% used` : gt`${{ remaining }}% left`;
  const providers = useAtomValue(primaryServerProvidersAtom).flatMap((provider) => {
    const { driver, usageLimits: limits } = provider;
    if (!provider.enabled || !limits || limitsNotice(limits) !== null) return [];
    return {
      id: provider.instanceId,
      name: provider.displayName ?? providerClients.get(driver)?.label ?? String(driver),
      color:
        normalizeProviderAccentColor(provider.accentColor) ??
        Object.values(PROVIDER_PRESENTATION).find((entry) => entry.driverKind === driver)?.color ??
        "var(--foreground)",
      remaining: Math.min(...limits.windows.map(remainingPercent)),
      windows: limits.windows,
    };
  });
  if (providers.length === 0) return null;
  return {
    label: [
      gt`Usage limits`,
      ...providers.map(({ name, remaining }) => `${name}: ${percentLabel(remaining)}`),
    ].join(". "),
    tooltip: (
      <div className="flex flex-col gap-1.5">
        {providers.map(({ id, name, color, windows }) => (
          <div key={id} className="flex flex-col">
            <span className="flex items-center gap-1.5 text-foreground">
              <span
                aria-hidden
                className="size-2 rounded-full"
                style={{ backgroundColor: color }}
              />
              {name}
            </span>
            {windows.map((window) => (
              <span key={window.id} className="ps-3.5 text-muted-foreground tabular-nums">
                {window.label}: {percentLabel(remainingPercent(window))}
              </span>
            ))}
          </div>
        ))}
      </div>
    ),
    icon: (
      <span aria-hidden className="flex">
        {providers.slice(0, MAX_BARS).map(({ id, color, remaining }) => (
          <span
            key={id}
            data-near-limit={remaining <= NEAR_LIMIT_REMAINING_PERCENT ? "" : undefined}
            className="rounded-sm border border-transparent p-px data-near-limit:border-destructive"
          >
            <span className="flex h-3.5 w-1.5 items-end overflow-hidden rounded-xs bg-muted-foreground/25 forced-colors:outline">
              <span
                className="w-full forced-colors:bg-[Highlight]"
                style={{
                  height: `${usageLimitDisplayPercent(remaining, showUsed)}%`,
                  backgroundColor: color,
                }}
              />
            </span>
          </span>
        ))}
      </span>
    ),
  };
}
