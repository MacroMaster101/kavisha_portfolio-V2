// GET /api/github-contributions: the public contribution calendar as JSON. GitHub's REST API
// has no calendar and its GraphQL one needs a token, so this reads the same public HTML
// fragment the profile page loads. The browser can't: GitHub sends no CORS headers for it.

const CALENDAR_URL = 'https://github.com/users/MacroMaster101/contributions';
const TIMEOUT_MS = 8000;
// A year is 365+ days; far fewer means GitHub changed the markup.
const MIN_DAYS = 300;

export interface ContributionDay {
  date: string;
  count: number;
  level: number;
}

const attribute = (tag: string, name: string) =>
  tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

export function parseContributionCalendar(html: string): ContributionDay[] {
  // Counts live in each cell's tooltip ("12 contributions on December 3rd."), linked by id.
  const counts = new Map<string, number>();
  for (const [, tag, text] of html.matchAll(/(<tool-tip\b[^>]*>)([^<]*)/g)) {
    const id = attribute(tag, 'for');
    const count = text.match(/^\s*([\d,]+|No) contributions?\b/)?.[1];
    if (id && count) counts.set(id, count === 'No' ? 0 : Number(count.replaceAll(',', '')));
  }

  const days: ContributionDay[] = [];
  for (const [tag] of html.matchAll(/<td\b[^>]*>/g)) {
    const date = attribute(tag, 'data-date');
    const level = Number(attribute(tag, 'data-level'));
    const count = counts.get(attribute(tag, 'id') ?? '');
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || count === undefined) continue;
    if (!Number.isInteger(level) || level < 0 || level > 4) continue;
    days.push({ date, count, level });
  }
  return days.sort((a, b) => a.date.localeCompare(b.date));
}

const json = (body: unknown, status: number, cacheControl: string, extra?: Record<string, string>) =>
  Response.json(body, { status, headers: { 'Cache-Control': cacheControl, ...extra } });

export async function handleContributionsRequest(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return json({ error: 'Method not allowed' }, 405, 'no-store', { Allow: 'GET' });
  }
  try {
    const response = await fetch(CALENDAR_URL, {
      headers: { 'User-Agent': 'portfolio-contributions' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
    const days = parseContributionCalendar(await response.text());
    if (days.length < MIN_DAYS) throw new Error(`calendar had only ${days.length} readable days`);
    // Vercel's CDN shares one copy between visitors, so GitHub sees a request every 5 minutes at most.
    return json({ days }, 200, 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
  } catch (error) {
    console.error('github-contributions:', error instanceof Error ? error.message : 'unknown error');
    return json({ error: 'Contributions are unavailable right now.' }, 502, 'no-store');
  }
}
