import bundledReleasesJson from "../../announcements/releases.json" with { type: "json" };
import { parseReleaseFeed, type ReleaseFeed } from "../../shared/release-notes.ts";

const parsedBundle = parseReleaseFeed(bundledReleasesJson, { strict: true, nowMs: Number.MAX_SAFE_INTEGER / 2 });
if (!parsedBundle.ok) throw new Error(`The bundled release notes are invalid (${parsedBundle.error})`);
export const BUNDLED_RELEASES: ReleaseFeed = parsedBundle.feed;
