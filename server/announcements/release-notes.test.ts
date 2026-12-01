import { expect, it } from "vitest";
import { compareVersions } from "../../shared/announcements.ts";
import { BUNDLED_RELEASES } from "./release-notes.ts";

it("bundles the repository's file: newest first, at most twenty, and well under the size an install reads", () => {
  expect(BUNDLED_RELEASES.releases.length).toBeGreaterThan(0);
  expect(BUNDLED_RELEASES.releases.length).toBeLessThanOrEqual(20);
  const versions = BUNDLED_RELEASES.releases.map((entry) => entry.version);
  expect([...versions].sort((a, b) => compareVersions(b, a) ?? 0)).toEqual(versions);
  expect(Buffer.byteLength(JSON.stringify(BUNDLED_RELEASES))).toBeLessThan(128 * 1024);
});
