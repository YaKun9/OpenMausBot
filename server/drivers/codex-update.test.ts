import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { enginesBinDir } from "../engine-install.ts";
import { registerPathDir, unregisterPathDir } from "../env-path.ts";
import { codexAppCopyUpdateCommand, codexPinnedUpdate, codexUpdateCommand } from "./codex-update.ts";

const releases = vi.hoisted(() => ({ pinned: "0.167.0" as string | undefined }));
vi.mock("../engine-versions.ts", () => ({ pinnedNpmVersion: () => releases.pinned }));
afterEach(() => { releases.pinned = "0.167.0"; });

it("keeps the app updater when the installed CLI is older than the pinned version", () => {
  const update = codexPinnedUpdate("codex-cli 0.166.0", "codex", false);
  expect(update).toMatchObject({ title: "Update Codex to 0.167.0", command: "codex update" });
  expect(update?.serverInstall).not.toBe(false);
});

it("keeps the configured executable's update command when a terminal update is needed", () => {
  const cli = "'/Applications/My Codex/codex'";
  const update = codexPinnedUpdate("codex-cli 0.160.0", cli, false);
  // PowerShell runs a quoted path only behind its call operator, so the command differs by the host's platform.
  expect(codexUpdateCommand(cli, "darwin")).toBe("'/Applications/My Codex/codex' update");
  expect(codexUpdateCommand(cli, "win32")).toBe("& '/Applications/My Codex/codex' update");
  expect(update?.command).toBe(codexUpdateCommand(cli, process.platform));
});

it("does not show an update on My Cloud or for an already current copy", () => {
  expect(codexPinnedUpdate("codex-cli 0.160.0", "codex", true)).toBeUndefined();
  expect(codexPinnedUpdate("codex-cli 0.169.0", "codex", false)).toBeUndefined();
});

it("offers no update without a pinned target", () => {
  releases.pinned = undefined;
  expect(codexPinnedUpdate("codex-cli 0.160.0", "codex", false)).toBeUndefined();
});

it("updates the app's own npm copy in the app's folder, not npm's global copy that `codex update` installs into", () => {
  expect((codexPinnedUpdate("codex-cli 0.160.0", "codex", false))?.command).toBe("codex update");
  const bin = enginesBinDir();
  const shim = join(bin, process.platform === "win32" ? "codex.cmd" : "codex");
  mkdirSync(bin, { recursive: true });
  writeFileSync(shim, "", { mode: 0o755 });
  registerPathDir(bin);
  try {
    const update = codexPinnedUpdate("codex-cli 0.160.0", "codex", false);
    expect(update).toMatchObject({ title: "Update Codex to 0.167.0", command: codexAppCopyUpdateCommand("0.167.0") });
    expect(update?.command).toContain("@openai/codex@0.167.0");
  } finally {
    unregisterPathDir(bin);
    rmSync(shim, { force: true });
  }
});

it("quotes the app's folder and package for the shell that runs the copied command", () => {
  expect(codexAppCopyUpdateCommand("0.172.0", "C:\\Users\\O'Neil\\AppData\\Roaming\\OpenMausBot\\tools\\npm", "win32")).toBe(
    "npm install -g --prefix 'C:\\Users\\O''Neil\\AppData\\Roaming\\OpenMausBot\\tools\\npm' --loglevel=error --include=optional '--allow-scripts=@openai/codex' '@openai/codex@0.172.0'",
  );
  expect(codexAppCopyUpdateCommand("0.172.0", "/home/o'neil/My Data/tools/npm", "linux")).toBe(
    "npm install -g --prefix '/home/o'\\''neil/My Data/tools/npm' --loglevel=error --include=optional '--allow-scripts=@openai/codex' '@openai/codex@0.172.0'",
  );
});
