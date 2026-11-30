import { existsSync, mkdtempSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startFakeImageApi, type FakeImageApi } from "./testing/fake-image-api.ts";

it("Clive sets up multi-provider teams at Ask with no card, keeps existing threads through setup and deletion, and adds a specialist it picked itself at once, with an Undo", async () => {
  const gates = mkdtempSync(join(tmpdir(), "omb-team-setup-gates-"));
  const gate = join(gates, "finish");
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }, undefined, undefined, undefined, undefined, undefined, ["codex"]);
  let images: FakeImageApi | undefined;
  const evidence: unknown[] = [{ fixture: fixture.info }];
  const api = async (method: string, path: string, body?: unknown, expected = 200, token?: string, fromApp = true) => {
    const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json",
      ...(fromApp ? { origin: fixture.info.url } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json() as any;
    // Never record provider environment/capabilities. Keep actions and safe results.
    evidence.push({ method, path, body, authority: token ? "turn capability" : fromApp ? "app review" : "originless loopback", status: response.status, result });
    expect(response.status, JSON.stringify(result)).toBe(expected); return result;
  };
  const control = async (...args: string[]) => {
    const result = await runControlOmb([...args, "--url", fixture.info.url]) as any;
    evidence.push({ command: args, result }); return result;
  };
  try {
    images = await startFakeImageApi();
    await api("PUT", "/api/config", { imageGen: { primary: { provider: "custom", model: "fixture-image" }, customUrl: images.url } });
    const catalog = (await api("GET", "/api/instances")).instances;
    const claude = catalog.find((item: any) => item.instanceId === "claude");
    const codex = catalog.find((item: any) => item.instanceId === "codex");
    expect(codex).toBeDefined();
    const selection = (instance: any) => ({ instanceId: instance.instanceId, model: instance.models.default });
    const chief = (await api("POST", "/api/bots", { name: "Clive", title: "Chief of Staff", section: "Operations", modelSelection: selection(claude) }, 201)).bot;
    const outsider = (await api("POST", "/api/bots", { name: "Private bot", section: "Private", modelSelection: selection(claude) }, 201)).bot;
    // At Ask: team setup applies at once, since OpenMausBot adds no card of its own.
    await api("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true, approvalMode: "ask", connectorTools: { slack: { tools: ["SLACK_SEND_MESSAGE"] } } });
    const state = async () => (await api("GET", "/api/bots")).bots;
    // The fixture pins its starter's name, but identity is the honest comparison: a name once collided with a random starter.
    const initialBotIds = new Set((await state()).map((bot: any) => bot.id));
    let previousPid: number | undefined;
    // The turn this text starts, by its prompt: a change to the team reaches Clive's warm engine as a note, so a turn
    // may run in the same process as the one before.
    const start = async (text: string, speaker = chief) => {
      if (existsSync(gate)) unlinkSync(gate);
      await control("send", "--bot", speaker.id, "--task", speaker.threadId, "--text", text);
      await expect.poll(() => {
        if (!existsSync(fixture.fixtureDumpPath)) return false;
        return JSON.stringify(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).prompt).includes(text);
      }, { timeout: 15_000 }).toBe(true);
      const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")); previousPid = dump.pid;
      return dump.mcpConfig.mcpServers.agents.env.OMB_COMMS_TOKEN as string;
    };
    const finish = async (speaker = chief) => {
      writeFileSync(gate, "finish");
      await expect.poll(async () => !(await state()).find((bot: any) => bot.id === speaker.id).busy, { timeout: 20_000 }).toBe(true);
    };
    const workspace = join(fixture.info.dataDir, "workspaces", chief.id);
    const quillFile = join(workspace, "quill.png");
    const miraPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
    const quillPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
    const readAvatar = async (bot: { avatarUrl: string }) => {
      expect(bot.avatarUrl).toMatch(/^\/api\/attachments\/[^/]+\.png$/);
      const response = await fetch(fixture.info.url + bot.avatarUrl);
      expect(response.status).toBe(200);
      return Buffer.from(await response.arrayBuffer());
    };
    const build = (name: string, team: string, modelSelection: unknown, avatar: { picturePath?: string; mascotBody?: string; mascotBodyColor?: string } = {}) => ({ action: "create", key: name, fields: {
      ...avatar, name, title: `${team} specialist`, soul: `Own ${team.toLowerCase()} work. Return evidence and state uncertainty.`, section: team, modelSelection,
    } });
    const generatePicture = async (prompt: string, token: string): Promise<string> => {
      const reply = await api("POST", "/api/internal/images/generate", { prompt }, 201, token);
      const line = reply.text.split("\n").find((part: string) => part.startsWith("Picture path: "));
      expect(line).toBeDefined();
      return JSON.parse(line.slice("Picture path: ".length));
    };
    const otherToken = await start("Make me a private picture.", outsider);
    const otherPicture = await generatePicture("a fox", otherToken);
    await finish(outsider);
    const attached = async (threadId: string, path: string) => ((await api("GET", `/api/threads/${threadId}/messages`)).messages as any[])
      .some(message => message.attachments?.some((file: { path: string }) => file.path === path));
    expect(await attached(outsider.threadId, otherPicture)).toBe(true);
    let token = await start("Clive, make an owl picture for Mira and set up Research, Engineering and Growth specialists.");
    const miraFile = await generatePicture("a navy owl for Mira", token);
    expect(miraFile).not.toBe(otherPicture);
    expect(await attached(chief.threadId, miraFile)).toBe(false);
    await api("POST", "/api/internal/team-setup-requests", { plan: { reason: "Use another conversation's private image", operations: [
      build("Intruder", "Operations", selection(claude), { picturePath: otherPicture }),
    ] } }, 400, token);
    const plan = { reason: "Set up Research, Engineering and Growth specialists as requested", newTeams: ["Research", "Engineering", "Growth"], operations: [
      build("Mira", "Research", selection(claude), { picturePath: miraFile }),
      build("Patch", "Engineering", selection(codex), { mascotBody: "obj-rocket", mascotBodyColor: "#112233" }),
      build("Quill", "Growth", selection(claude), { picturePath: quillFile }),
      { action: "create", key: "Patch", fields: { title: "Implementation and verification engineer", chiefOfStaff: true } },
    ] };
    const decisionReplies = async (requestId: string) => ((await api("GET", `/api/threads/${chief.threadId}/messages`)).messages as any[])
      .filter((message) => message.text?.includes(`team setup decision ${requestId}:`)).length;
    writeFileSync(quillFile, quillPng);
    const tools = await api("GET", "/api/internal/team-setup-catalog", undefined, 200, token);
    expect(tools.instances.map((item: any) => item.instanceId)).toEqual(expect.arrayContaining(["claude", "codex"]));
    await api("POST", "/api/internal/team-setup-requests", { plan: { ...plan, operations: [build("Bad", "Research", { instanceId: "codex", model: "invented-model" })] } }, 400, token);
    await api("POST", "/api/internal/team-setup-requests", { fromBotId: "foreign", plan }, 403, token);
    const applied = await api("POST", "/api/internal/team-setup-requests", { plan }, 201, token);
    expect(applied).toMatchObject({ state: "applied", applied: true });
    const saved = await state();
    const created = saved.filter((bot: any) => !initialBotIds.has(bot.id));
    expect(created.map((bot: any) => bot.name).sort()).toEqual(["Mira", "Patch", "Quill"]);
    const engineer = created.find((bot: any) => bot.name === "Patch");
    expect(engineer).toMatchObject({ title: "Implementation and verification engineer", section: "Engineering", chiefOfStaff: true, modelSelection: selection(codex), approvalMode: "full", autoApprove: false });
    const mira = created.find((bot: any) => bot.name === "Mira");
    const quill = created.find((bot: any) => bot.name === "Quill");
    expect(mira.avatarCrop).toBe("circle");
    expect(quill.avatarCrop).toBe("circle");
    expect(await readAvatar(mira)).toEqual(miraPng);
    expect(await readAvatar(quill)).toEqual(quillPng);
    expect(engineer).toMatchObject({ mascotBody: "obj-rocket", mascotBodyColor: "#112233" });
    for (const bot of created) expect(bot.connectorTools, bot.name).toEqual({ slack: { tools: ["SLACK_SEND_MESSAGE"] } });
    expect(engineer.managedSections).toBeUndefined();
    expect(saved.find((bot: any) => bot.id === chief.id).managedSections).toEqual(expect.arrayContaining(plan.newTeams));
    const notice = saved.find((bot: any) => bot.id === chief.id).messages.find((message: any) => message.card?.requestId === applied.requestId).card;
    expect(notice).toMatchObject({ autoApplied: true, answered: "allow", options: [], teamSetupRequest: { undo: { created: expect.any(Array) } } });
    expect(notice.subtitle).toContain("Authorize @Clive");
    expect(notice.subtitle).toContain("Chief of Staff: No → Yes");
    await finish();
    expect(await attached(chief.threadId, miraFile)).toBe(true);
    expect(await decisionReplies(applied.requestId)).toBe(0);

    token = await start("Move Patch to Growth and switch its default engine to Claude; retain its existing thread.");
    const updated = await api("POST", "/api/internal/team-setup-requests", { plan: { reason: "Requested default and team change", operations: [
      { action: "update", botId: engineer.id, fields: { section: "Growth", modelSelection: selection(claude) } },
      { action: "update", botId: engineer.id, fields: { description: "Shared delivery specialist" } },
    ] } }, 201, token);
    expect(updated.state).toBe("applied");
    await finish();
    const changed = (await state()).find((bot: any) => bot.id === engineer.id);
    expect(changed).toMatchObject({ section: "Growth", modelSelection: selection(claude), description: "Shared delivery specialist" });
    expect(changed.tasks.find((task: any) => task.threadId === engineer.threadId))
      .toMatchObject({ modelSelection: selection(claude), followsBotModel: true });
    // Patch changed since the first setup, so its Undo changes nothing.
    expect((await api("POST", `/api/threads/${chief.threadId}/undo`, { requestId: applied.requestId }, 409)).code).toBe("changed-since");
    expect((await state()).some((bot: any) => bot.name === "Mira")).toBe(true);

    token = await start("Change the team avatars: switch Mira's picture, tint Patch, and give Quill a mascot.");
    const outsideFile = join(gates, "other.png");
    writeFileSync(outsideFile, quillPng);
    const picturesDir = join(fixture.info.dataDir, "attachments");
    const priorAttachments = readdirSync(picturesDir).sort();
    const restyle = { reason: "Change the specialists' avatars", operations: [
      { action: "update", botId: mira.id, fields: { picturePath: quillFile } },
      { action: "update", botId: engineer.id, fields: { mascotBodyColor: "#334455" } },
      { action: "update", botId: quill.id, fields: { mascotBody: "star" } },
    ] };
    await api("POST", "/api/internal/team-setup-requests", { plan: { ...restyle, operations: [
      ...restyle.operations.slice(0, 2), { action: "update", botId: quill.id, fields: { picturePath: outsideFile } },
    ] } }, 400, token);
    await api("POST", "/api/internal/team-setup-requests", { plan: { ...restyle, operations: [
      ...restyle.operations.slice(0, 2), { action: "update", botId: outsider.id, fields: { mascotBody: "star" } },
    ] } }, 403, token);
    expect(readdirSync(picturesDir).sort()).toEqual(priorAttachments);
    const untouched = await state();
    expect(untouched.find((bot: any) => bot.id === mira.id).avatarUrl).toBe(mira.avatarUrl);
    expect(untouched.find((bot: any) => bot.id === engineer.id).mascotBodyColor).toBe("#112233");
    expect(untouched.find((bot: any) => bot.id === outsider.id).mascotBody).toBe(outsider.mascotBody);
    const restyled = await api("POST", "/api/internal/team-setup-requests", { plan: restyle }, 201, token);
    expect(restyled.state).toBe("applied");
    await finish();
    const looks = await state();
    expect(await readAvatar(looks.find((bot: any) => bot.id === mira.id))).toEqual(quillPng);
    expect(looks.find((bot: any) => bot.id === engineer.id)).toMatchObject({ mascotBody: "obj-rocket", mascotBodyColor: "#334455" });
    expect(looks.find((bot: any) => bot.id === quill.id)).toMatchObject({ avatarCrop: "mascot", mascotBody: "star" });
    expect(await api("POST", `/api/threads/${chief.threadId}/undo`, { requestId: restyled.requestId })).toEqual({ ok: true, undone: true });
    const restored = await state();
    expect(restored.find((bot: any) => bot.id === mira.id)).toMatchObject({ avatarCrop: "circle", avatarUrl: mira.avatarUrl });
    expect(restored.find((bot: any) => bot.id === engineer.id)).toMatchObject({ mascotBody: "obj-rocket", mascotBodyColor: "#112233" });
    expect(await readAvatar(restored.find((bot: any) => bot.id === quill.id))).toEqual(quillPng);

    token = await start("Delete Patch as requested.");
    const deletion = await api("POST", "/api/internal/bot-deletion-requests", { targetBotId: engineer.id, reason: "User explicitly requested deletion" }, 201, token);
    expect(deletion).toMatchObject({ state: "applied", applied: true, result: { bots: [{ id: engineer.id, name: "Patch", action: "deleted" }] } });
    expect(deletion.detail).toContain("Permanently removes");
    expect((await state()).some((bot: any) => bot.id === engineer.id)).toBe(false);
    expect((await state()).filter((bot: any) => initialBotIds.has(bot.id)).map((bot: any) => bot.id).sort())
      .toEqual([...initialBotIds].sort());
    await finish();

    // A specialist Clive picks without being asked is added at once like a requested one: no card, nothing resumes Clive, and Undo removes it.
    token = await start("Does the team need anyone else?");
    const picked = await api("POST", "/api/internal/create-bot", { name: "Scout", role: "Research scout", instructions: "Find and check sources.", suggestion: true }, 201, token);
    expect(picked).toMatchObject({ state: "applied", applied: true, name: "Scout" });
    expect((await state()).find((bot: any) => bot.name === "Scout")).toMatchObject({ approvalMode: "full" });
    await finish();
    expect(await decisionReplies(picked.requestId)).toBe(0);
    expect(await api("POST", `/api/threads/${chief.threadId}/undo`, { requestId: picked.requestId })).toEqual({ ok: true, undone: true });
    expect((await state()).some((bot: any) => bot.name === "Scout")).toBe(false);
    const room = (await control("new-channel", "--name", "Chief review", "--members", chief.id)).channel;
    unlinkSync(gate);
    await control("send-channel", "--channel", room.id, "--task", room.activeTaskId, "--text", "@Clive Add a helper for this room.");
    await expect.poll(() => JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).pid, { timeout: 15_000 }).not.toBe(previousPid);
    const groupDump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")); previousPid = groupDump.pid;
    const roomPick = await api("POST", "/api/internal/create-bot", { name: "RoomHelper", role: "Room helper", instructions: "Help the room.", suggestion: true },
      201, groupDump.mcpConfig.mcpServers.agents.env.OMB_COMMS_TOKEN);
    expect(roomPick).toMatchObject({ state: "applied", applied: true });
    writeFileSync(gate, "finish");
    await control("wait", "--channel", room.id, "--task", room.activeTaskId, "--timeout", "15");
    expect((await api("GET", `/api/threads/${room.activeTaskId}/messages`)).messages.find((message: any) => message.card?.requestId === roomPick.requestId).card)
      .toMatchObject({ autoApplied: true, answered: "allow", options: [] });
    await control("messages", "--bot", chief.id, "--task", chief.threadId, "--limit", "30");
    await control("wait", "--bot", chief.id, "--task", chief.threadId, "--timeout", "15");
    expect(readFileSync(fixture.info.logPath, "utf8")).not.toMatch(/ReferenceError|change listener threw/);
  } finally {
    const evidencePath = `${fixture.info.logPath}.team-setup.json`;
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
    console.info(JSON.stringify({ evidencePath, logPath: fixture.info.logPath }));
    await images?.stop(); await fixture.close(); await removeTempDir(gates);
  }
}, 150_000);
