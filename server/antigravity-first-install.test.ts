import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as tar from "tar";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AntigravityCliReleaseAsset } from "./drivers/antigravity-cli-release.ts";
import { resolveAntigravityReleaseAsset } from "./drivers/antigravity-release.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const WINDOWS = process.platform === "win32";
const pinned = resolveAntigravityReleaseAsset();
const ORIGIN = "https://storage.googleapis.com/antigravity-public/antigravity-cli/";
const scratch: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.resetModules();
  while (scratch.length) await removeTempDir(scratch.pop()!);
});

function folder(): string {
  const directory = mkdtempSync(join(tmpdir(), "omb-antigravity-first-"));
  scratch.push(directory);
  return directory;
}

/** A CLI release as Google's channel names it, and a fetch that serves only its bytes. */
async function channel(version = "1.5.8") {
  const source = folder();
  writeFileSync(join(source, "antigravity"), `#!/bin/sh\necho ${version}\n`, { mode: 0o755 });
  const archive = join(folder(), "cli.tar.gz");
  await tar.c({ gzip: true, file: archive, cwd: source, portable: true }, ["antigravity"]);
  const bytes = readFileSync(archive);
  const asset: AntigravityCliReleaseAsset = {
    version, url: `${ORIGIN}${version}-1/fixture`, sha512: createHash("sha512").update(bytes).digest("hex"),
    executable: { name: "antigravity" }, format: "tar.gz",
  };
  const asked: string[] = [];
  const fetchImpl = (async (url: string | URL | Request) => {
    asked.push(String(url));
    if (String(url) !== asset.url) return new Response("missing", { status: 404 });
    const response = new Response(bytes);
    Object.defineProperty(response, "url", { value: String(url) });
    return response;
  }) as typeof fetch;
  return { asset, fetchImpl, asked };
}

/** A data folder with the Classic (pinned) runtime installed and one account signed in on it. */
function classicComputer() {
  const baseDir = folder();
  const pinnedDir = join(baseDir, "tools", "antigravity-acp", `${process.platform}-${process.arch}`, "versions", pinned!.sha256);
  mkdirSync(pinnedDir, { recursive: true });
  for (const file of [pinned!.executable, pinned!.harness]) {
    writeFileSync(join(pinnedDir, file.name), "");
    truncateSync(join(pinnedDir, file.name), file.bytes);
    chmodSync(join(pinnedDir, file.name), 0o755);
  }
  writeFileSync(join(pinnedDir, ".install-complete.json"), JSON.stringify({ sha256: pinned!.sha256, version: pinned!.version, executable: pinned!.executable, harness: pinned!.harness }));
  const token = join(baseDir, "providers", "antigravity", "acp_token.json");
  mkdirSync(join(token, ".."), { recursive: true });
  writeFileSync(token, "{}");
  return { baseDir, pinnedDir, token };
}

async function install(baseDir: string, served: Awaited<ReturnType<typeof channel>>, cli = "agy") {
  const { ensureFirstAntigravityCli } = await import("./antigravity-first-install.ts");
  return ensureFirstAntigravityCli(cli, { baseDir, env: { HOME: baseDir, PATH: "" }, fetchImpl: served.fetchImpl, cliRelease: served.asset, validate: async () => {} });
}

describe.skipIf(WINDOWS)("first use of the Antigravity CLI", () => {
  it("installs a missing native CLI once, with no release lookup when it is already present", async () => {
    const baseDir = folder();
    const served = await channel();
    expect(await install(baseDir, served)).toBe(true);
    const { resolveAntigravityRuntime } = await import("./drivers/antigravity-runtime.ts");
    await expect(resolveAntigravityRuntime(undefined, { PATH: "" }, baseDir)).resolves.toMatchObject({ version: "1.5.8", harnessPath: null });
    expect(await install(baseDir, served)).toBe(false);
    expect(served.asked).toEqual([served.asset.url]);
  });

  it("does not substitute a downloaded native CLI for a custom command or Classic", async () => {
    const baseDir = folder();
    const served = await channel();
    expect(await install(baseDir, served, "/custom/acp")).toBe(false);
    expect(await install(baseDir, served, "agy_acp_server")).toBe(false);
    expect(served.asked).toEqual([]);
  });

  it("shows the install already in progress to another account and shares it with the install button", async () => {
    const baseDir = folder();
    const served = await channel();
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const runtime = await import("./drivers/antigravity-runtime.ts");
    const started = install(baseDir, { ...served, fetchImpl: async (url) => { await held; return served.fetchImpl(url); } });
    await vi.waitFor(() => expect(runtime.antigravityInstallRunning(baseDir)).toBe(true));
    const fromCard = runtime.installAntigravityRuntime({ baseDir, native: true, validate: async () => {} });
    release();
    expect(await started).toBe(true);
    await expect(fromCard).resolves.toMatchObject({ version: "1.5.8" });
    expect(served.asked).toEqual([served.asset.url]);
  });

  it.skipIf(!pinned)("leaves an installed Classic runtime and its sign-in untouched", async () => {
    const { baseDir, pinnedDir, token } = classicComputer();
    const served = await channel();
    expect(await install(baseDir, served)).toBe(false);
    expect(served.asked).toEqual([]);
    expect(existsSync(token)).toBe(true);
    const { resolveAntigravityRuntime } = await import("./drivers/antigravity-runtime.ts");
    await expect(resolveAntigravityRuntime(undefined, { PATH: "" }, baseDir)).resolves.toMatchObject({ executablePath: join(pinnedDir, pinned!.executable.name), version: pinned!.version });
  });
});
