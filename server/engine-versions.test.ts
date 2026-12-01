import { describe, expect, it } from "vitest";
import { BUILT_IN_DRIVERS } from "./drivers/builtIn.ts";
import { ENGINE_VERSIONS, LATEST } from "./engine-versions.ts";
import { isNewerVersion } from "./engine-version.ts";
import { npmPackageOf } from "./engine-install.ts";

describe("the version table", () => {
  it("pins every engine installable on this platform, at or above its minimum, and a standalone engine at its pinned build", () => {
    for (const driver of BUILT_IN_DRIVERS) {
      const installs = Boolean(npmPackageOf(driver.install) || driver.install?.standalone || driver.install?.managed);
      if (installs) expect(ENGINE_VERSIONS[driver.driverKind], driver.driverKind).toBeDefined();
    }
    for (const [kind, pin] of Object.entries(ENGINE_VERSIONS)) {
      expect(BUILT_IN_DRIVERS.some((driver) => driver.driverKind === kind), kind).toBe(true);
      if (pin.target !== LATEST) expect(isNewerVersion(pin.minimum, pin.target), kind).toBe(false);
    }
    for (const driver of BUILT_IN_DRIVERS) {
      if (driver.install?.standalone) expect(ENGINE_VERSIONS[driver.driverKind]?.target).toBe(driver.install.standalone.version);
    }
  });
});

it("compares release versions numerically and never reports a malformed one", () => {
  expect(isNewerVersion("v0.1.93", "0.1.92")).toBe(true);
  expect(isNewerVersion("0.1.10", "0.1.9")).toBe(true);
  expect(isNewerVersion("v0.2.0", "0.1.99")).toBe(true);
  expect(isNewerVersion("v0.1.92", "0.1.92")).toBe(false);
  expect(isNewerVersion("v0.1.91", "0.1.92")).toBe(false);
  expect(isNewerVersion("nightly", "0.1.92")).toBe(false);
  expect(isNewerVersion("v0.1.93", "unknown")).toBe(false);
  expect(isNewerVersion("v0.1.93", "0.1.93-rc.1")).toBe(true);
  expect(isNewerVersion("v0.1.93-rc.2", "0.1.93-rc.1")).toBe(true);
  expect(isNewerVersion("v0.1.93-rc.10", "0.1.93-rc.9")).toBe(true);
  expect(isNewerVersion("v0.1.93-rc.1", "0.1.93")).toBe(false);
  expect(isNewerVersion("v0.1.93-rc.1", "0.1.93-rc.1")).toBe(false);
  expect(isNewerVersion("v0.1.93-rc.1.1", "0.1.93-rc.1")).toBe(true);
});
