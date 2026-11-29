import { Section } from '../ui/Section';

interface Edu {
  degree: string;
  institution: string;
  period: string;
  location: string;
  /** Crest of the institution, served from /public/logos. */
  logo: string;
  description: string;
  badges?: string[];
  /** What the voice guide says for this entry, so it lights up as it is named. */
  spoken: string;
}

// What the voice guide says for each badge.
const SPOKEN_BADGES: Record<string, string> = {
  'AI Specialization': 'Artificial Intelligence',
  'IEEE Member': 'I triple E',
};

const education: Edu[] = [
  {
    degree: 'B.Sc. (Hons) in Information Technology',
    spoken: 'Bachelor of Science Honours',
    institution: 'Sri Lanka Institute of Information Technology (SLIIT)',
    period: '2024 — Present',
    location: 'Malabe, Sri Lanka',
    logo: '/logos/sliit.webp',
    description:
      'Specializing in Artificial Intelligence. Relevant coursework: OOP, Data Structures & Algorithms, Database Management Systems, Web Development, Software Engineering, AI, and Machine Learning Fundamentals. IEEE Student Member.',
    badges: ['AI Specialization', 'IEEE Member'],
  },
  {
    degree: 'G.C.E. Advanced Level',
    spoken: 'Advanced Levels',
    institution: "St. Mary's National College, Veyangoda",
    period: '2021 — 2023',
    location: 'Veyangoda, Sri Lanka',
    logo: '/logos/st-marys-veyangoda.webp',
    description:
      'Completed the G.C.E. Advanced Level examination in the Physical Science stream.',
    badges: ['Combined Mathematics', 'Physics', 'ICT'],
  },
  {
    degree: 'G.C.E. Ordinary Level',
    spoken: 'Ordinary Levels',
    institution: "St. Mary's National College, Veyangoda",
    period: '2020',
    location: 'Veyangoda, Sri Lanka',
    logo: '/logos/st-marys-veyangoda.webp',
    description: 'Completed the G.C.E. Ordinary Level examination in 9 subjects.',
  },
];

export function Education() {
  return (
    <Section id="education" title="Academic Journey">
      <ol className="relative border-l-2 border-slate-200 dark:border-slate-800 ml-3 md:ml-4 space-y-12">
        {education.map((edu, i) => (
          <li key={i} className="relative pl-8 md:pl-12 group">
            {/* Marker */}
            <span className="absolute -left-[9px] top-1 w-4 h-4 rounded-full bg-white dark:bg-page-dark border-2 border-brand-primary group-hover:scale-125 transition-transform" />

            <div className="flex items-start gap-4">
              <div className="shrink-0 w-14 h-14 md:w-16 md:h-16 flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
                <img
                  src={edu.logo}
                  alt={`${edu.institution} crest`}
                  width={64}
                  height={64}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="font-mono text-sm text-brand-primary mb-1">{edu.period}</p>
                <h3 data-narration-term={edu.spoken} className="text-lg md:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug w-fit rounded">
                  {edu.degree}
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  {edu.institution} <span className="text-slate-400 dark:text-slate-600">·</span> {edu.location}
                </p>
              </div>
            </div>
            <p className="mt-3 text-[15px] text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
              {edu.description}
            </p>
            {edu.badges && (
              <ul className="mt-4 flex flex-wrap gap-2">
                {edu.badges.map(b => (
                  <li
                    key={b}
                    data-narration-term={SPOKEN_BADGES[b]}
                    className="px-3 py-1 text-xs font-mono rounded-full bg-brand-primary/10 text-brand-primary border border-brand-primary/20"
                  >
                    {b}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </Section>
  );
}
