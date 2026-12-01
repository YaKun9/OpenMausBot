import { chmod, lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyResourcesBeforeStart, type DesktopResources } from "./container-limits.ts";

const UPDATE_CHECK = "CUA_DRIVER_RS_UPDATE_CHECK=false";
export const CUA_START_ENV_ARGS = ["-e", UPDATE_CHECK] as const;
export const CUA_EXEC_ENV_ARGS = [
  "-e", "CUA_DRIVER_INSTALL_CHANNEL=python_package",
  "-e", "CUA_DRIVER_RS_TELEMETRY_ENABLED=0",
  ...CUA_START_ENV_ARGS,
] as const;

/** Docker and Podman can copy a file from a stopped container. The driver's startup check begins before it accepts MCP connections. */
async function prepareCuaDaemonStart(container: string, run: (args: string[]) => Promise<unknown>): Promise<void> {
  const launcher = `${container}:/usr/local/bin/start-openmausbot-cua-driver.sh`;
  const staging = await mkdtemp(join(tmpdir(), "openmausbot-cua-start-"));
  const file = join(staging, "launcher");
  try {
    await run(["cp", launcher, file]);
    const info = await lstat(file);
    if (!info.isFile()) throw new Error("The managed Cua launcher must be a regular file.");
    const source = await readFile(file);
    const shebang = Buffer.from("#!/bin/sh\n");
    const setting = Buffer.from(`export ${UPDATE_CHECK}\n`);
    if (!source.subarray(0, shebang.length).equals(shebang)) throw new Error("The managed Cua launcher must start with #!/bin/sh.");
    if (source.subarray(shebang.length, shebang.length + setting.length).equals(setting)) return;
    await writeFile(file, Buffer.concat([shebang, setting, source.subarray(shebang.length)]));
    await chmod(file, info.mode & 0o777);
    await run(["cp", file, launcher]);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export async function startCuaContainer(
  container: string,
  resources: DesktopResources,
  run: (args: string[], timeoutMs?: number) => Promise<unknown>,
): Promise<void> {
  await prepareCuaDaemonStart(container, run);
  await applyResourcesBeforeStart(container, resources, run);
  await run(["start", container], 2 * 60_000);
}
