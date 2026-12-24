import { GITHUB_API_HEADERS, GITHUB_OWNER, REPO_NAME_RE, type GithubRepo } from './github';

// Data behind the GitHub activity view: the contribution calendar (through our own
// /api/github-contributions) and the public event feed (straight from GitHub).

export interface ContributionDay {
  date: string; // YYYY-MM-DD
  count: number;
  level: number; // GitHub's 0–4 shade
}

// Colours by activity level: GitHub's own greens, with the dark set brightened because its
// darkest shades vanish on 3D bars against this site's near-black page.
export const CONTRIBUTION_COLORS: Record<'dark' | 'light', readonly string[]> = {
  dark: ['#222c40', '#14733f', '#1f9d4d', '#34d160', '#86f7a0'],
  light: ['#dbe2ea', '#9be9a8', '#40c463', '#30a14e', '#216e39'],
};

export interface ActivityStats {
  total: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  busiest: ContributionDay | null;
}

export interface ActivityEntry {
  date: string; // YYYY-MM-DD, visitor's time zone
  repo: string;
  summary: string;
}

export interface ActivityMonth {
  month: string; // YYYY-MM
  count: number;
  started: string[]; // repos created that month
}

const TIMEOUT_MS = 10_000;
const EVENTS_URL = `https://api.github.com/users/${GITHUB_OWNER}/events/public?per_page=100`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function parseContributionDays(value: unknown): ContributionDay[] {
  if (!isRecord(value) || !Array.isArray(value.days)) return [];
  return value.days.filter((day): day is ContributionDay =>
    isRecord(day) &&
    typeof day.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day.date) &&
    Number.isInteger(day.count) && (day.count as number) >= 0 &&
    Number.isInteger(day.level) && (day.level as number) >= 0 && (day.level as number) <= 4,
  );
}

export function activityStats(days: ContributionDay[]): ActivityStats {
  let total = 0;
  let activeDays = 0;
  let run = 0;
  let longestStreak = 0;
  let busiest: ContributionDay | null = null;
  for (const day of days) {
    total += day.count;
    run = day.count > 0 ? run + 1 : 0;
    if (day.count > 0) activeDays += 1;
    longestStreak = Math.max(longestStreak, run);
    if (day.count > (busiest?.count ?? 0)) busiest = day;
  }
  // A quiet today doesn't end the streak; the day isn't over yet.
  let currentStreak = 0;
  let index = days.length - 1;
  if (days[index]?.count === 0) index -= 1;
  while (index >= 0 && days[index].count > 0) { currentStreak += 1; index -= 1; }
  return { total, activeDays, currentStreak, longestStreak, busiest };
}

// Newest month first.
export function activityMonths(
  days: ContributionDay[],
  repos: Pick<GithubRepo, 'name' | 'created_at'>[],
): ActivityMonth[] {
  const months = new Map<string, ActivityMonth>();
  for (const { date, count } of days) {
    const key = date.slice(0, 7);
    const month = months.get(key) ?? { month: key, count: 0, started: [] };
    month.count += count;
    months.set(key, month);
  }
  for (const repo of repos) {
    if (repo.created_at) months.get(repo.created_at.slice(0, 7))?.started.push(repo.name);
  }
  return [...months.values()].filter((m) => m.count > 0 || m.started.length > 0).reverse();
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const localDate = (iso: string) => {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

// Groups raw public events into one entry per repo per day, newest first. Branch deletions,
// stars and other noise are left out.
export function parseActivityFeed(value: unknown): ActivityEntry[] {
  if (!Array.isArray(value)) return [];
  type Group = { date: string; repo: string; at: number; pushes: number; opened: number; merged: number; issues: number; releases: string[]; created: boolean };
  const groups = new Map<string, Group>();

  for (const event of value) {
    if (!isRecord(event) || !isRecord(event.repo) || !isRecord(event.payload)) continue;
    if (typeof event.repo.name !== 'string' || typeof event.created_at !== 'string') continue;
    const at = Date.parse(event.created_at);
    const [owner, repo] = event.repo.name.split('/');
    if (Number.isNaN(at) || owner !== GITHUB_OWNER || !REPO_NAME_RE.test(repo ?? '')) continue;

    const date = localDate(event.created_at);
    const key = `${date}/${repo}`;
    const group = groups.get(key) ??
      { date, repo, at, pushes: 0, opened: 0, merged: 0, issues: 0, releases: [], created: false };
    const { payload } = event;
    if (event.type === 'PushEvent') group.pushes += 1;
    else if (event.type === 'PullRequestEvent' && payload.action === 'opened') group.opened += 1;
    else if (event.type === 'PullRequestEvent' && payload.action === 'merged') group.merged += 1;
    else if (event.type === 'IssuesEvent' && payload.action === 'opened') group.issues += 1;
    else if (event.type === 'ReleaseEvent' && isRecord(payload.release) && typeof payload.release.tag_name === 'string') {
      group.releases.push(payload.release.tag_name.slice(0, 80));
    } else if (event.type === 'CreateEvent' && payload.ref_type === 'repository') group.created = true;
    else continue;
    group.at = Math.max(group.at, at);
    groups.set(key, group);
  }

  return [...groups.values()]
    .sort((a, b) => b.at - a.at)
    .map(({ date, repo, pushes, opened, merged, issues, releases, created }) => ({
      date,
      repo,
      summary: [
        created && 'created the repository',
        releases.length > 0 && `released ${releases.join(', ')}`,
        merged > 0 && `merged ${plural(merged, 'pull request')}`,
        opened > 0 && `opened ${plural(opened, 'pull request')}`,
        pushes > 0 && `pushed ${plural(pushes, 'time')}`,
        issues > 0 && `opened ${plural(issues, 'issue')}`,
      ].filter(Boolean).join(' · '),
    }));
}

export async function fetchContributionDays(): Promise<ContributionDay[]> {
  const response = await fetch('/api/github-contributions', { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Contributions returned ${response.status}`);
  const days = parseContributionDays(await response.json());
  if (days.length === 0) throw new Error('No contribution data');
  return days;
}

export async function fetchActivityFeed(): Promise<ActivityEntry[]> {
  const response = await fetch(EVENTS_URL, {
    headers: GITHUB_API_HEADERS,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GitHub API returned ${response.status}`);
  return parseActivityFeed(await response.json());
}
