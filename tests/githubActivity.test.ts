import assert from 'node:assert/strict';
import test from 'node:test';
import { handleContributionsRequest, parseContributionCalendar } from '../server/github/contributions';
import { activityMonths, activityStats, parseActivityFeed, parseContributionDays } from '../src/lib/githubActivity';

const cell = (id: string, date: string, level: number, label: string) =>
  `<td tabindex="0" data-date="${date}" id="${id}" data-level="${level}" class="ContributionCalendar-day"></td>
   <tool-tip id="tip-${id}" for="${id}" class="sr-only">${label} on some day.</tool-tip>`;

const request = () => new Request('http://localhost/api/github-contributions');

function stubFetch(t: { after: (fn: () => void) => void }, respond: () => Response) {
  const original = globalThis.fetch;
  const log = console.error;
  globalThis.fetch = (async () => respond()) as typeof fetch;
  console.error = () => {};
  t.after(() => { globalThis.fetch = original; console.error = log; });
}

test('reads counts from the calendar tooltips and sorts days by date', () => {
  const html = cell('b', '2026-12-02', 4, '1,204 contributions') + cell('a', '2026-12-01', 0, 'No contributions')
    + cell('c', '2026-12-03', 1, '1 contribution') + '<td class="label">Mon</td>';
  assert.deepEqual(parseContributionCalendar(html), [
    { date: '2026-12-01', count: 0, level: 0 },
    { date: '2026-12-02', count: 1204, level: 4 },
    { date: '2026-12-03', count: 1, level: 1 },
  ]);
});

test('contributions endpoint: cacheable on success, uncached 502 when GitHub or its markup fails', async (t) => {
  const year = Array.from({ length: 365 }, (_, i) =>
    cell(`d${i}`, new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), 1, '2 contributions')).join('');
  let respond = () => new Response(year);
  stubFetch(t, () => respond());

  const ok = await handleContributionsRequest(request());
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('cache-control') ?? '', /s-maxage=300/);
  assert.equal(parseContributionDays(await ok.json()).length, 365);

  for (const failure of [() => new Response('', { status: 503 }), () => new Response('<html>redesigned</html>')]) {
    respond = failure;
    const failed = await handleContributionsRequest(request());
    assert.equal(failed.status, 502);
    assert.equal(failed.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await handleContributionsRequest(new Request('http://localhost/', { method: 'POST' }))).status, 405);
});

const days = (...counts: number[]) =>
  counts.map((count, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, count, level: count ? 1 : 0 }));

test('stats: a quiet today keeps the current streak, a quiet yesterday ends it', () => {
  const stats = activityStats(days(1, 1, 1, 0, 5, 2, 0));
  assert.deepEqual(
    [stats.total, stats.activeDays, stats.currentStreak, stats.longestStreak, stats.busiest?.date],
    [10, 5, 2, 3, '2026-12-05'],
  );
  assert.equal(activityStats(days(3, 0, 0)).currentStreak, 0);
  assert.equal(activityStats([]).busiest, null);
});

test('months: newest first, quiet ones dropped, with the repos started in each', () => {
  const months = activityMonths(
    [{ date: '2026-10-31', count: 0, level: 0 }, { date: '2026-11-01', count: 4, level: 1 }, { date: '2026-12-01', count: 2, level: 1 }],
    [{ name: 'new-app', created_at: '2026-11-09T00:00:00Z' }, { name: 'old-app', created_at: '2020-01-01T00:00:00Z' }, { name: 'undated' }],
  );
  assert.deepEqual(months, [
    { month: '2026-12', count: 2, started: [] },
    { month: '2026-11', count: 4, started: ['new-app'] },
  ]);
});

test('feed: groups by repo and day, sorts by time, and ignores noise and other owners', () => {
  const event = (type: string, repo: string, created_at: string, payload = {}) => ({ type, repo: { name: repo }, created_at, payload });
  const feed = parseActivityFeed([
    event('PushEvent', 'MacroMaster101/app', '2026-12-20T12:00:00Z'),
    event('PullRequestEvent', 'MacroMaster101/site', '2026-12-22T12:00:00Z', { action: 'merged' }),
    event('PullRequestEvent', 'MacroMaster101/site', '2026-12-22T12:05:00Z', { action: 'opened' }),
    event('PullRequestEvent', 'MacroMaster101/site', '2026-12-22T12:06:00Z', { action: 'merged' }),
    event('DeleteEvent', 'MacroMaster101/gone', '2026-12-22T12:00:00Z'),
    event('PushEvent', 'someone/else', '2026-12-22T12:00:00Z'),
    null,
  ]);
  assert.deepEqual(feed.map(({ repo, summary }) => [repo, summary]), [
    ['site', 'merged 2 pull requests · opened 1 pull request'],
    ['app', 'pushed 1 time'],
  ]);
});
