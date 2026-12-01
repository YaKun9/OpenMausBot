import { validateAntigravityRuntime } from "./drivers/antigravity-acp.ts";
import { antigravityCliTarget } from "./drivers/antigravity-cli-release.ts";
import {
  antigravityNothingInstalled, installAntigravityRuntime, isAntigravityNativeAlias, resolveSystemAntigravityCli, type AntigravityInstallOptions,
} from "./drivers/antigravity-runtime.ts";

export async function ensureFirstAntigravityCli(cli: string | undefined, options: Pick<AntigravityInstallOptions, "baseDir" | "fetchImpl" | "cliRelease" | "validate"> & { env?: NodeJS.ProcessEnv } = {}): Promise<boolean> {
  if (cli && cli !== "agy" && !isAntigravityNativeAlias(cli)) return false;
  if (!antigravityCliTarget(process.platform, process.arch)) return false;
  const env = options.env ?? process.env;
  if (!await antigravityNothingInstalled(options.baseDir, env) || await resolveSystemAntigravityCli(env, cli)) return false;
  await installAntigravityRuntime({ ...options, native: true, validate: options.validate ?? validateAntigravityRuntime });
  return true;
}
