import { APP_VERSION, REPO_URL } from './about';

export type UpdateInfo = { version: string; name: string; notes: Note[]; url: string; apk: string | null; sha256: string | null };
export type Note = { kind: 'h' | 'li' | 'p'; text: string };

const API = REPO_URL.replace('https://github.com/', 'https://api.github.com/repos/') + '/releases/latest';

/** "v1.2.3" -> [1,2,3]. Anything unparsable counts as 0. */
const parts = (v: string) => v.replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);

export function isNewer(latest: string, current: string): boolean {
  const a = parts(latest), b = parts(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

/** Turns GitHub release markdown into a few plain lines: headings, bullets and paragraphs. */
export function parseNotes(body: string | null | undefined): Note[] {
  const out: Note[] = [];
  for (const raw of (body ?? '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const clean = (t: string) => t.replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
    if (/^#{1,6}\s/.test(line)) out.push({ kind: 'h', text: clean(line.replace(/^#+\s*/, '')) });
    else if (/^[-*]\s/.test(line)) out.push({ kind: 'li', text: clean(line.slice(2)) });
    else out.push({ kind: 'p', text: clean(line) });
  }
  return out.slice(0, 40);
}

/**
 * Asks GitHub for the latest release. Returns the release when it is newer than this build,
 * null when we are up to date, and throws when the check could not be made (offline etc.).
 * This is the app's only internet request; it sends nothing but a standard HTTPS GET.
 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(API, { headers: { Accept: 'application/vnd.github+json' }, signal: ctl.signal });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const r = await res.json();
    const version = String(r.tag_name ?? '').replace(/^v/i, '');
    if (!version || r.draft || r.prerelease || !isNewer(version, APP_VERSION)) return null;
    const apk = (r.assets ?? []).find((a: { name?: string; digest?: string }) => a.name?.toLowerCase().endsWith('.apk'));
    return {
      version,
      name: r.name || `Glow v${version}`,
      notes: parseNotes(r.body),
      url: r.html_url || `${REPO_URL}/releases/latest`,
      apk: apk?.browser_download_url ?? null,
      sha256: typeof apk?.digest === 'string' && apk.digest.startsWith('sha256:') ? apk.digest : null,
    };
  } finally {
    clearTimeout(timer);
  }
}
