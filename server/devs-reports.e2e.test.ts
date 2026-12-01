import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-omb.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

type Row = { role: string; kind: string; text?: string };
let endpoint: Server;
const received: string[] = [];
let fixture: VerificationServer;
let script = "";
let url = "";
let scout: { id: string; threadId: string };

const api = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
};
const rows = async () => (await api("GET", `/api/threads/${scout.threadId}/messages?limit=200`)).body.messages as Row[];
const idle = async () => ((await api("GET", "/api/bots")).body.bots as Array<{ id: string; busy?: boolean; activity?: string }>)
  .filter((bot) => bot.id === scout.id).every((bot) => !bot.busy && bot.activity !== "working");
const plan = (calls: unknown[], reply: string) => {
  writeFileSync(join(script, "tool-calls.json"), JSON.stringify(calls));
  writeFileSync(join(script, "reply.txt"), reply);
};
async function until(done: () => Promise<boolean> | boolean, timeoutMs = 60_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!(await done())) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
async function say(text: string, reply: string) {
  const sent = await api("POST", `/api/bots/${scout.id}/messages`, { text, threadId: scout.threadId });
  expect(sent.status, JSON.stringify(sent.body)).toBe(202);
  await until(async () => await idle() && (await rows()).some((row) => row.role === "bot" && row.kind === "text" && row.text === reply));
}

beforeAll(async () => {
  endpoint = createServer((request, response) => {
    received.push(request.url ?? "");
    response.writeHead(204).end();
  });
  await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
  script = mkdtempSync(join(tmpdir(), "omb-devs-e2e-"));
  plan([], "Hello.");
  fixture = await launchVerificationServer({
    ...process.env,
    OMB_BUG_REPORT_URL: `http://127.0.0.1:${(endpoint.address() as AddressInfo).port}/api/bug-reports`,
    OMB_DEVS_STATUS_MS: "1500",
    FAKE_CLAUDE_TOOL_CALLS_FILE: join(script, "tool-calls.json"),
    FAKE_CLAUDE_REPLY_FILE: join(script, "reply.txt"),
  });
  url = fixture.info.url;
  const created = await api("POST", "/api/bots", { name: "Scout" });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  scout = { id: created.body.bot.id, threadId: created.body.bot.mainThreadId ?? created.body.bot.threadId };
}, hostTimeout(120_000));

afterAll(async () => {
  await fixture?.close();
  await new Promise((resolve) => endpoint?.close(resolve));
  if (script) rmSync(script, { recursive: true, force: true });
});

it("handles @devs as an ordinary message without sending or polling for a report", async () => {
  plan([], "Acknowledged.");
  await say("@devs the export button stays grey", "Acknowledged.");
  expect(received).toEqual([]);
});
