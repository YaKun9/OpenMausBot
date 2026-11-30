import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const origin = "http://127.0.0.1:48993";
function preload({ enabled = true, remote = false } = {}) {
  let bridge; const invoked = [];
  vm.runInNewContext(readFileSync(new URL("./preload.cjs", import.meta.url), "utf8"), {
    process: { platform: "fixture", argv: [`--omb-local-origin=${origin}`, ...(enabled ? ["--omb-company-desktop=1"] : [])] },
    location: { origin: remote ? "https://remote.example.test" : origin }, TextEncoder, localStorage: { getItem: () => null },
    require: () => ({ webUtils: {}, contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } },
      ipcRenderer: { on() {}, removeListener() {}, send() {}, invoke: (...args) => { invoked.push(args); return Promise.resolve({ status: "signed-out" }); } } }),
  });
  return { bridge, invoked };
}
test("local and remote pages have no official account or purchase bridge", () => {
  for (const options of [{}, { remote: true }, { enabled: false }]) {
    const { bridge } = preload(options);
    for (const name of ["cloudAccount", "cloudAdd", "cloudPlan", "accounts", "accountSheet"]) assert.equal(bridge[name], undefined, name);
  }
});

test("the desktop does not restore an official account or register its sign-in callbacks", () => {
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(main, /createCloudAccountClient|createDesktopRing|installAccounts\(|installCloudBuy\(|installCloudPlanIpc\(|installTeamJoin\(|createCloudEntry\(/);
  assert.doesNotMatch(main, /ipcMain\.handle\(["'` ](?:cloud-account|accounts):/);
});
