function parseCodexReleaseVersion(value: string): { parts: number[]; prerelease: boolean } | null {
  const match = /^(?:.*\bcodex-cli\s+)?v?(\d+)\.(\d+)\.(\d+)(-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$/i.exec(value.trim());
  return match ? { parts: match.slice(1, 4).map(Number), prerelease: Boolean(match[4]) } : null;
}

export function codexVersionBehind(installed: string, latest: string): boolean {
  const a = parseCodexReleaseVersion(installed);
  const b = parseCodexReleaseVersion(latest);
  if (!a || !b || b.prerelease) return false;
  for (let i = 0; i < 3; i++) {
    if (a.parts[i] !== b.parts[i]) return a.parts[i] < b.parts[i];
  }
  return a.prerelease;
}
