import { augmentedPath } from "../env-path.ts";
import { BASH_MAX_TIMEOUT_MS } from "../system-prompt.ts";

export const CLAUDE_PRIVACY_ENV = {
  DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_ENABLE_TELEMETRY: "0",
} as const;

export function baseClaudeEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    BASH_MAX_TIMEOUT_MS: String(BASH_MAX_TIMEOUT_MS), ...source, ...CLAUDE_PRIVACY_ENV,
    PATH: augmentedPath(), NPM_CONFIG_LOGLEVEL: "error",
  };
}
