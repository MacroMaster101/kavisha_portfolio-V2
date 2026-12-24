import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { GITHUB_URL } from '../../data/contact';
import { useTheme } from '../../contexts/useTheme';
import { isProfileRepo, type GithubRepo } from '../../lib/github';
import {
  activityMonths,
  activityStats,
  fetchActivityFeed,
  fetchContributionDays,
  CONTRIBUTION_COLORS,
  type ActivityEntry,
  type ContributionDay,
} from '../../lib/githubActivity';

const ContributionSkyline = lazy(() => import('./ContributionSkyline'));

const REFRESH_MS = 5 * 60 * 1000;
const FEED_LIMIT = 8;
const STARTED_LIMIT = 4;

// Without WebGL (or if the 3D chunk fails to load): the familiar flat calendar.
function FlatCalendar({ days, colors }: { days: ContributionDay[]; colors: readonly string[] }) {
  return (
    <div className="flex h-full items-center overflow-x-auto px-4">
      <div className="mx-auto grid grid-flow-col grid-rows-7 gap-[3px]">
        {days.map((day, i) => (
          <span
            key={day.date}
            title={`${day.count} on ${day.date}`}
            style={{
              backgroundColor: colors[day.level],
              gridRowStart: i === 0 ? new Date(`${day.date}T00:00:00`).getDay() + 1 : undefined,
            }}
            className="h-3 w-3 rounded-[2px]"
          />
        ))}
      </div>
    </div>
  );
}

class SkylineBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

const formatDate = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en', options);

function Timeline({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="mb-5 text-lg font-semibold text-slate-900 dark:text-slate-100">{title}</h4>
      <ol className="relative space-y-5 border-l border-slate-300 pl-6 dark:border-slate-700">{children}</ol>
    </div>
  );
}

function TimelineItem({ index, children }: { index: number; children: ReactNode }) {
  return (
    <motion.li
      initial={{ opacity: 0, x: -12 }}
      whileInView={{ opacity: 1, x: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.35, delay: Math.min(index, 6) * 0.05 }}
      className="relative text-sm text-slate-600 dark:text-slate-400"
    >
      <span className="absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full bg-brand-primary ring-4 ring-page dark:ring-page-dark" />
      {children}
    </motion.li>
  );
}

const repoLink = (name: string) => (
  <a
    key={name}
    href={`${GITHUB_URL}/${name}`}
    target="_blank"
    rel="noopener noreferrer"
    className="font-medium text-slate-900 hover:text-brand-primary dark:text-slate-200 dark:hover:text-brand-primary"
  >
    {name}
  </a>
);

// How I work on GitHub: the year as a 3D skyline, headline numbers, and two timelines.
// Mounted only while open, and refreshed every few minutes for as long as it is.
export function GitHubActivity({ repos }: { repos: GithubRepo[] }) {
  const { theme } = useTheme();
  const colors = CONTRIBUTION_COLORS[theme];
  const [days, setDays] = useState<ContributionDay[] | null>(null);
  const [feed, setFeed] = useState<ActivityEntry[] | null>(null);
  const [daysFailed, setDaysFailed] = useState(false);
  const [feedFailed, setFeedFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let loadedAt = 0;
    const load = () => {
      if (document.hidden) return;
      loadedAt = Date.now();
      fetchContributionDays()
        .then((next) => {
          if (!active) return;
          setDaysFailed(false);
          // Keep the same array when nothing changed, so the skyline isn't rebuilt.
          setDays((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
        })
        .catch(() => { if (active) setDaysFailed(true); });
      fetchActivityFeed()
        .then((next) => { if (active) { setFeed(next); setFeedFailed(false); } })
        .catch(() => { if (active) setFeedFailed(true); });
    };
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    // Nothing loads in a hidden tab, so catch up as soon as the visitor returns.
    const onVisible = () => { if (Date.now() - loadedAt >= REFRESH_MS) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const stats = useMemo(() => (days ? activityStats(days) : null), [days]);
  const months = useMemo(
    () => (days ? activityMonths(days, repos.filter((repo) => !repo.fork && !isProfileRepo(repo))) : []),
    [days, repos],
  );
  const busiestMonth = Math.max(1, ...months.map((month) => month.count));

  const figures = stats && [
    { value: stats.total.toLocaleString('en'), label: 'contributions this year' },
    { value: stats.activeDays, label: 'active days' },
    { value: stats.currentStreak, label: 'day streak now' },
    { value: stats.longestStreak, label: 'day longest streak' },
  ];

  return (
    <div className="mt-8">
      <div className="relative h-[340px] overflow-hidden rounded-xl border border-slate-200/70 bg-white/60 sm:h-[440px] dark:border-white/10 dark:bg-slate-900/40">
        {days ? (
          <SkylineBoundary fallback={<FlatCalendar days={days} colors={colors} />}>
            <Suspense fallback={<p role="status" className="flex h-full items-center justify-center font-mono text-sm text-slate-500">Building the skyline…</p>}>
              <ContributionSkyline days={days} theme={theme} />
            </Suspense>
          </SkylineBoundary>
        ) : (
          <p role="status" className="flex h-full items-center justify-center px-6 text-center font-mono text-sm text-slate-500">
            {daysFailed ? 'GitHub contributions are unavailable right now.' : 'Loading contributions from GitHub…'}
          </p>
        )}
        {days && (
          <p className="pointer-events-none absolute bottom-3 right-4 flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400">
            <span className="mr-1">Less</span>
            {colors.map((color) => <span key={color} className="h-3 w-3 rounded-[3px]" style={{ backgroundColor: color }} />)}
            <span className="ml-1">More</span>
          </p>
        )}
      </div>

      {figures && (
        <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 text-center sm:grid-cols-4">
          {figures.map(({ value, label }) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-xs text-slate-600 dark:text-slate-400">{label}</dt>
              <dd className="text-2xl font-bold text-slate-900 dark:text-slate-100">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-12 grid gap-12 md:grid-cols-2">
        <Timeline title="Latest work">
          {feed?.slice(0, FEED_LIMIT).map((entry, i) => (
            <TimelineItem key={`${entry.date}/${entry.repo}`} index={i}>
              <p>{repoLink(entry.repo)}</p>
              <p>{entry.summary}</p>
              <p className="mt-0.5 font-mono text-xs text-slate-500">{formatDate(entry.date, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
            </TimelineItem>
          ))}
          {!feed?.length && (
            <li className="text-sm text-slate-500">
              {feed ? 'No recent public activity.' : feedFailed ? 'The live feed is unavailable right now.' : 'Loading recent activity…'}
            </li>
          )}
        </Timeline>

        <Timeline title="Month by month">
          {months.map((month, i) => (
            <TimelineItem key={month.month} index={i}>
              <p className="flex justify-between gap-4">
                <span className="font-medium text-slate-900 dark:text-slate-200">{formatDate(`${month.month}-01`, { month: 'long', year: 'numeric' })}</span>
                <span className="font-mono text-xs">{month.count.toLocaleString('en')}</span>
              </p>
              <span className="mt-1.5 block h-1.5 rounded-full bg-slate-300/60 dark:bg-slate-800">
                <span
                  className="block h-full rounded-full bg-gradient-to-r from-green-700 to-green-400"
                  style={{ width: `${(month.count / busiestMonth) * 100}%` }}
                />
              </span>
              {month.started.length > 0 && (
                <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs">
                  <span>Started</span>
                  {month.started.slice(0, STARTED_LIMIT).map(repoLink)}
                  {month.started.length > STARTED_LIMIT && <span>+{month.started.length - STARTED_LIMIT} more</span>}
                </p>
              )}
            </TimelineItem>
          ))}
          {months.length === 0 && (
            <li className="text-sm text-slate-500">{daysFailed ? 'Unavailable right now.' : 'Loading…'}</li>
          )}
        </Timeline>
      </div>
    </div>
  );
}
