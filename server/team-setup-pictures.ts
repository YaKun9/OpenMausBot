import { basename } from "node:path";
import { attachmentNameIndex } from "./message-db.ts";
import type { Turn } from "./app-settings/host.ts";
import type { createPictureFiles } from "./app-settings/picture-file.ts";
import { parseTeamSetupToolPlan, TeamSetupError, type TeamSetupRequestService } from "./team-setup-requests.ts";

type Setup = Parameters<TeamSetupRequestService["submit"]>[0];

export async function submitTeamSetupTool(
  service: TeamSetupRequestService, pictures: ReturnType<typeof createPictureFiles>, turn: Turn,
  args: Setup, requireActive: () => void,
) {
  const plan = parseTeamSetupToolPlan(args.plan);
  const target = (op: typeof plan.operations[number]) => op.action === "create" ? `new:${op.key}` : op.botId;
  const lastPicture = new Map(plan.operations.filter(op => op.fields.picturePath).map(op => [target(op), op]));
  const stored = new Map<string, string>();
  let retained = false;
  try {
    const operations = [];
    for (const op of plan.operations) {
      const { picturePath, ...fields } = op.fields;
      let avatarUrl: string | undefined;
      if (picturePath && lastPicture.get(target(op)) === op) {
        avatarUrl = stored.get(picturePath);
        if (!avatarUrl) {
          requireActive();
          const image = await pictures.take(turn, picturePath);
          if ("refusal" in image) throw new TeamSetupError(image.refusal);
          avatarUrl = image.avatarUrl;
          stored.set(picturePath, avatarUrl);
        }
      }
      operations.push({ ...op, fields: avatarUrl ? { ...fields, avatarUrl } : fields });
    }
    requireActive();
    const outcome = await service.submitPlan({ ...args, plan: { ...plan, operations }, copiedPictures: [...stored.values()] });
    retained = outcome.state === "applied" || outcome.state === "pending";
    return outcome;
  } finally {
    if (!retained) for (const url of stored.values()) pictures.discard(url);
  }
}

export function releaseUnappliedPictures(
  urls: readonly string[], threadId: string, messageId: string, kept: ReadonlySet<string> | null,
  discard: (url: string) => void,
) {
  if (!kept) return;
  for (const url of urls) {
    const name = basename(url);
    if (!kept.has(name) && !attachmentNameIndex.referencedOutside(name, threadId, messageId)) discard(url);
  }
}
