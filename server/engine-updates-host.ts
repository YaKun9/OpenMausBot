import { join } from "node:path";

import { DATA_DIR } from "./config.ts";
import type { AnyProviderDriver } from "./contracts.ts";
import { validateAntigravityRuntime } from "./drivers/antigravity-acp.ts";
import { ANTIGRAVITY_CLI_FIRST } from "./drivers/antigravity-cli-install.ts";
import { antigravityCliTarget } from "./drivers/antigravity-cli-release.ts";
import {
  antigravityCliUpdate, antigravityManagedInstallAvailable, antigravityNothingInstalled, antigravityOlderRuntime, installAntigravityRuntime,
  isAntigravityNativeAlias, isAntigravityPinnedAlias, resolveSystemAntigravityCli, type AntigravityInstallOptions,
} from "./drivers/antigravity-runtime.ts";
import { resolveAntigravityReleaseAsset } from "./drivers/antigravity-release.ts";
import { antigravityRuntimesRoot } from "./engine-roots.ts";
import { createEngineUpdater, enginePlans, type EngineUpdater, type ManagedRuntime } from "./engine-updates.ts";

type Selection = { instanceId?: string } | undefined;

interface AntigravityUpdateAccount {
  cli: string;
  environment?: Record<string, string>;
  inUse: boolean;
}

export function antigravityUpdateAccounts(
  instances: Readonly<Record<string, { driver: string; config?: unknown; environment?: Record<string, string> }>>,
  selections: Iterable<Selection>,
): AntigravityUpdateAccount[] {
  const selected = new Set(Array.from(selections, selection => selection?.instanceId));
  return Object.entries(instances).flatMap(([id, entry]) => {
    if (entry.driver !== "antigravityAgent") return [];
    const cli = (entry.config as { cli?: string } | undefined)?.cli ?? "agy";
    return [{ cli, environment: entry.environment, inUse: id !== "antigravity" || isAntigravityNativeAlias(cli) || selected.has(id) }];
  });
}

/** The channel whose copy is older is the one installed, and what it installed is reported by that copy's own version.
 * On a computer with no Antigravity runtime at all, the CLI is installed from its channel when the server is opted in
 * (OMB_ANTIGRAVITY_NATIVE_CLI=1) or Antigravity is in use here; otherwise nothing is downloaded until the card's install. */
export function antigravityManagedRuntime(
  accounts: () => readonly AntigravityUpdateAccount[],
  options: Pick<AntigravityInstallOptions, "baseDir" | "fetchImpl" | "cliRelease" | "validate"> & {
    latest?: NonNullable<Parameters<typeof antigravityCliUpdate>[0]>["latest"];
    /** The opt-in, read at start; given in tests. */
    cliFirst?: boolean;
    /** An install starts or ends: the cards read the engine again. */
    changed?: () => void;
    env?: NodeJS.ProcessEnv;
  } = {},
): ManagedRuntime {
  const firstInstall = async (inUse: boolean): Promise<boolean> =>
    antigravityCliTarget(process.platform, process.arch) !== null
    && ((options.cliFirst ?? ANTIGRAVITY_CLI_FIRST) || inUse)
    && await antigravityNothingInstalled(options.baseDir, options.env);
  return {
    older: async (skip = []) => {
      const managed: AntigravityUpdateAccount[] = [];
      for (const account of accounts()) {
        const env = { ...(options.env ?? process.env), ...account.environment };
        if (!await resolveSystemAntigravityCli(env, account.cli)) managed.push(account);
      }
      if (!managed.length) return null;
      const native = managed.filter(account => !isAntigravityPinnedAlias(account.cli));
      if (!skip.includes("native") && native.length) {
        if (await firstInstall(native.some(account => account.inUse))) return { version: "none", channel: "native", first: true };
        const cli = await antigravityCliUpdate({ configuredClis: native.map(account => account.cli), baseDir: options.baseDir, latest: options.latest });
        if (cli) return { version: cli, channel: "native" };
      }
      const pinned = skip.includes("pinned") ? null : await antigravityOlderRuntime(options.baseDir);
      return pinned ? { version: pinned, channel: "pinned" } : null;
    },
    install: async (channel) => {
      options.changed?.();
      try {
        return (await installAntigravityRuntime({
          validate: options.validate ?? validateAntigravityRuntime,
          baseDir: options.baseDir,
          fetchImpl: options.fetchImpl,
          ...(channel === "native" ? { native: true, cliRelease: options.cliRelease } : channel === "pinned" ? { asset: resolveAntigravityReleaseAsset() } : {}),
        })).version ?? undefined;
      } finally {
        options.changed?.();
      }
    },
    folder: antigravityRuntimesRoot(options.baseDir ?? DATA_DIR),
  };
}

function managedRuntimes(accounts: () => readonly AntigravityUpdateAccount[], changed: () => void): Record<string, ManagedRuntime> {
  if (!antigravityManagedInstallAvailable()) return {};
  return { antigravityAgent: antigravityManagedRuntime(accounts, { changed }) };
}

/** The server's engine updater; `start()` it once the server is up. */
export function engineUpdatesFor(deps: {
  drivers: readonly AnyProviderDriver[];
  turnRunning(): boolean;
  configuredClis(): readonly string[];
  antigravityAccounts(): readonly AntigravityUpdateAccount[];
  updated(): void;
}): EngineUpdater {
  return createEngineUpdater({
    plans: enginePlans(deps.drivers, managedRuntimes(deps.antigravityAccounts, deps.updated)),
    statePath: join(DATA_DIR, "providers", "engine-updates.json"),
    turnRunning: deps.turnRunning,
    configuredClis: deps.configuredClis,
    updated: deps.updated,
  });
}
