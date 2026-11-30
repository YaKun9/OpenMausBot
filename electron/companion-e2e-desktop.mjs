import { companionState, postCompanionMessage, setCompanionE2EHooks } from "./companion.mjs";
import { COMPANION_INSTALLATION_CREDENTIAL_FIELD, companionCredentialsFor, resolveCompanionControlPlaneURL } from "./companion-account-service.mjs";
import { createCompanionE2E } from "./companion-e2e.mjs";
export { deviceCounts } from "./companion-e2e.mjs";
import { createControlPlaneClient } from "./control-plane-client.mjs";

const signedOut = () => Promise.reject(Object.assign(new Error("signed out"), { code: "signed_out" }));

/** The desktop app's end-to-end connection, wired to its sidecar, its account and the power monitor. Its remote route needs an explicitly configured control plane. */
export function createDesktopCompanionE2E({ appVersion, readCredentials, updateCredentials, powerMonitor, log, onState }) {
  const baseURL = resolveCompanionControlPlaneURL();
  let client = null;
  try {
    client = baseURL ? createControlPlaneClient({ baseURL }) : null;
  } catch {
    client = null;
  }
  const e2e = createCompanionE2E({
    readCredentials,
    updateCredentials,
    fetchGrant: (devices) => {
      const credential = companionCredentialsFor(readCredentials(), baseURL)[COMPANION_INSTALLATION_CREDENTIAL_FIELD];
      return client && credential ? client.relayToken(credential, { appVersion, devices }) : signedOut();
    },
    companionState,
    post: postCompanionMessage,
    log,
    onState,
  });
  setCompanionE2EHooks({ initialMessage: () => e2e.message(), tokenRejected: e2e.tokenRejected, changed: () => void e2e.reconcile() });
  powerMonitor?.on("resume", () => e2e.resumed());
  return e2e;
}
