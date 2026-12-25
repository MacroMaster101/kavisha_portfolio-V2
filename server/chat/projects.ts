import { REPO_STACKS } from '../../src/data/repoStacks.js';
import { PROJECT_LIST, PROJECT_METADATA } from '../../src/data/socialPreviews.js';

// Repos described by hand in ./knowledge.ts, with the start of their entry there. Every
// other public repo is described to the chatbot from the daily GitHub snapshot, so a new
// project is known without a code change. After writing an entry for one, add it here.
export const DESCRIBED_REPOS: Record<string, string> = {
  'mazora-network': 'Mazora Network',
  vero_salon_website: 'Vero Salon website',
  'just-for-fun-website': 'Just For Fun (J4FN) website',
  travel_genie: 'TravelGenie web',
  travel_genie_app: 'TravelGenie mobile app',
  denguerisk: 'DengueRisk',
  'web-voting-system': 'Campus E-Voting system',
  brakmasra: 'Brakmasra',
  astrapair: 'AstraPair',
  'pacman-search-visualizer': 'Pac-Man search visualizer',
  salon_vero_app: 'Vero Salon mobile app',
  'weekly-report-dashboard': 'Weekly report dashboard',
  'job-hunting-tracker': 'Job hunting tracker',
  stremio_discord_rich_presence: 'Stremio Discord Rich Presence',
  'valheim-auto-cleanup': 'Valheim auto cleanup',
  discord_music_bot: 'Discord music bot',
  'discord-j4fn-server-bot': 'J4FN Discord server bot',
  'discord-youtube-status-bot': 'Discord YouTube status bot',
  it24101927_lab11_project: 'CampusEats',
  'ecocycle-webapp': 'EcoCycle',
  it3091_ml_assignment: 'Late-delivery risk predictor',
  'skillbridge-lk': 'SkillBridge LK',
  thilak_products_website: 'Thilak Products website',
  'home-tutor': 'Home Tutor',
  'kavisha_portfolio-v2': 'This portfolio',
  kavisha_portfolio: 'Earlier portfolio',
};

const spacedName = (repo: string) => repo.replace(/[-_]+/g, ' ');

/** Knowledge entries for public repos that ./knowledge.ts doesn't describe yet. */
export function newProjectsSection(
  projects = PROJECT_LIST,
  metadata: Record<string, { allLanguages: string[] }> = PROJECT_METADATA,
): string {
  const entries = projects
    .filter((project) => !Object.hasOwn(DESCRIBED_REPOS, project.name.toLowerCase()))
    .map(({ name, description, homepage }) => {
      const languages = metadata[name.toLowerCase()]?.allLanguages ?? [];
      return `- ${spacedName(name)}${homepage ? ` (${homepage})` : ''}: ${description ?? 'no description published yet.'}${languages.length ? ` Languages: ${languages.join(', ')}.` : ''}`;
    });
  return entries.length ? `\n\n## Newest projects (from GitHub)\n${entries.join('\n')}` : '';
}

// GitHub reports these as languages, but they are build glue rather than project tech.
const NOT_TECH = new Set(['Dockerfile', 'Shell', 'PowerShell', 'Batchfile', 'Makefile', 'Procfile', 'PLpgSQL', 'Inno Setup', 'NSIS']);
const TECH_NAMES: Record<string, string> = { 'Jupyter Notebook': 'Jupyter' };

/**
 * Which projects use each technology, worked out here from the site's stacks and GitHub's
 * languages. Left to scan the entries itself, the model misses some and adds others.
 */
export function technologyIndex(
  projects: { name: string; homepage?: string | null }[] = PROJECT_LIST,
  stacks: Record<string, string[]> = REPO_STACKS,
  metadata: Record<string, { allLanguages: string[] }> = PROJECT_METADATA,
): string {
  const byTech = new Map<string, Set<string>>();
  for (const { name, homepage } of projects) {
    const repo = name.toLowerCase();
    const techs = [...(stacks[repo] ?? []), ...(metadata[repo]?.allLanguages ?? []).filter((language) => !NOT_TECH.has(language))];
    if (techs.includes('Next.js')) techs.push('React');
    if (techs.includes('Vercel Cron') || /\.vercel\.app\/?$/.test(homepage ?? '')) techs.push('Vercel');
    for (const raw of techs) {
      const tech = TECH_NAMES[raw] ?? raw;
      byTech.set(tech, (byTech.get(tech) ?? new Set()).add(DESCRIBED_REPOS[repo] ?? spacedName(name)));
    }
  }
  if (byTech.size === 0) return '';
  const lines = [...byTech].sort(([a], [b]) => a.localeCompare(b)).map(([tech, names]) => `- ${tech}: ${[...names].join('; ')}`);
  return `\n\n## Projects by technology\n${lines.join('\n')}`;
}
