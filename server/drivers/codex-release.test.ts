import { describe, expect, it } from "vitest";
import { codexVersionBehind } from "./codex-release.ts";

describe("Codex stable releases", () => {
  it("compares releases without mistaking newer nightlies or unknown wrappers for old builds", () => {
    for (const version of ["codex-cli 0.154.0", "0.155.0-alpha.16", "0.156.1-beta.1"]) {
      expect(codexVersionBehind(version, "0.156.1")).toBe(true);
    }
    for (const version of ["0.156.1", "0.156.1+build.1", "0.157.0-alpha.1", "1.0.0", "custom nightly", "0.154.0.4"]) {
      expect(codexVersionBehind(version, "0.156.1")).toBe(false);
    }
    expect(codexVersionBehind("0.154.0", "0.157.0-alpha.1")).toBe(false);
  });
});
