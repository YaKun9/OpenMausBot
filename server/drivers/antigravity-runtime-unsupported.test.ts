import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./antigravity-release.ts", async (importOriginal) => ({
  ...await importOriginal<typeof import("./antigravity-release.ts")>(),
  resolveAntigravityReleaseAsset: () => null,
}));

// Nor a native CLI build: no channel target for this platform.
vi.mock("./antigravity-cli-release.ts", async (importOriginal) => ({
  ...await importOriginal<typeof import("./antigravity-cli-release.ts")>(),
  antigravityCliTarget: () => null,
}));

const { resolveAntigravityRuntime } = await import("./antigravity-runtime.ts");

describe("Antigravity on a platform Google publishes no runtime for", () => {
  const directories: string[] = [];
  afterEach(() => {
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  });
  function dataDir() {
    const directory = mkdtempSync(join(tmpdir(), "omb-agy-unsupported-"));
    directories.push(directory);
    return directory;
  }

  it("names the missing runtime and the Classic files for a saved agy path that does not exist", async () => {
    const directory = dataDir();
    const error = await resolveAntigravityRuntime(join(directory, "agy"), { PATH: "" }, directory).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ status: 409 });
    const message = (error as Error).message;
    expect(message).toMatch(/Google does not publish/u);
    expect(message).toMatch(/agy_acp_server/u);
    expect(message).toMatch(/localharness_external/u);
  });

  it("keeps the plain message when no custom path was set", async () => {
    await expect(resolveAntigravityRuntime(undefined, { PATH: "" }, dataDir()))
      .rejects.toThrow(/Google does not publish an Antigravity runtime for .+\. Set a custom executable path\./u);
  });
});
