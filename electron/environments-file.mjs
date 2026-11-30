// The saved servers' file (environments.json): read back with each local environment's folder checked, written whole
// through a temporary file so a crash never leaves half a list.
import environmentsModule from "./environments.cjs";

const { LOCAL_ID, parseEnvironments, serializeEnvironments } = environmentsModule;
export const ENVIRONMENTS_SAVE_FAILED = "environments-save-failed";

/**
 * @param {{ file(): string, fs: typeof import("node:fs"), path: typeof import("node:path"), log?(line: string): void }} deps
 */
export function createEnvironmentsFile({ file, fs, path, log = () => {} }) {
  let cloudPlaces = [];
  return {
    read() {
      try {
        const state = parseEnvironments(fs.readFileSync(file(), "utf8"));
        cloudPlaces = state.environments.filter(entry => entry.home || entry.cloud || entry.team);
        const places = state.environments.filter(entry => !entry.home && !entry.cloud && !entry.team);
        return {
          ...state,
          activeId: cloudPlaces.some(entry => entry.id === state.activeId) ? LOCAL_ID : state.activeId,
          environments: places.map((entry) =>
            entry.kind === "local" ? { ...entry, missing: !fs.existsSync(entry.dataDir) } : { ...entry, missing: false }),
        };
      } catch {
        return { environments: [], activeId: LOCAL_ID };
      }
    },
    write(state) {
      const target = file();
      const temporary = `${target}.${process.pid}.tmp`;
      if (cloudPlaces.some(cloud => state.environments.some(place => place.id === cloud.id || place.origin === cloud.origin))) {
        throw new Error("This connection is already saved as a MausBot Cloud.");
      }
      try {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(temporary, serializeEnvironments({ ...state, environments: [...cloudPlaces, ...state.environments] }), { mode: 0o600 });
        fs.renameSync(temporary, target);
      } catch (error) {
        try { fs.rmSync(temporary, { force: true }); } catch {}
        log(`environments save failed: ${error?.message ?? error}`);
        throw Object.assign(new Error("Could not save server connections on this computer. Please try again."), { code: ENVIRONMENTS_SAVE_FAILED });
      }
    },
  };
}
