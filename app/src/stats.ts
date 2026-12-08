import type { Item } from './api';

/** Library stats for the home showcase, all computed on the phone from the
 * catalogue. Each slide is one big number plus a line of context; most can
 * be tapped to jump somewhere useful. */

export interface Slide {
  id: string;
  kicker: string;
  value: number; // what the big number counts up to
  prefix?: string;
  suffix?: string;
  display?: string; // overrides the number entirely (e.g. "1939 → 2026")
  line: string;
  chips?: string[];
  bars?: { label: string; n: number }[];
  open?: { title?: string; search?: string; path?: string };
}

/** Which streaming service a title's studio usually lives on. Conservative
 * on purpose: a title only counts when its studio clearly maps. */
const SERVICES: { name: string; re: RegExp; monthly: number }[] = [
  // Cheapest ad-free plans, checked Dec 2026 (Tom's Guide, Benzinga).
  { name: 'Disney+ & Hulu', re: /disney|pixar|marvel|lucasfilm|touchstone|20th century|national geographic|\bfx\b|fx productions|searchlight|abc studios|hulu/i, monthly: 20 },
  { name: 'HBO Max', re: /\bhbo\b|warner bros\. television|cinemax/i, monthly: 18.49 },
  { name: 'Peacock', re: /universal|\bnbc|\bucp\b|dreamworks|focus features|illumination/i, monthly: 17 },
  { name: 'Paramount+', re: /paramount|\bcbs\b|showtime|comedy central|nickelodeon|\bmtv\b/i, monthly: 14 },
  { name: 'Apple TV', re: /\bapple\b/i, monthly: 13 },
  { name: 'Prime Video', re: /amazon|\bmgm\b|metro-goldwyn/i, monthly: 12 },
  { name: 'Netflix', re: /netflix/i, monthly: 19.99 },
];

const fmt = (n: number) => Math.round(n).toLocaleString();

export function buildSlides(items: Item[]): Slide[] {
  const movies = items.filter((i) => i.k === 'm');
  const shows = items.filter((i) => i.k === 's');
  const episodes = shows.reduce((a, s) => a + (s.eps ?? 0), 0);
  const minutes = movies.reduce((a, m) => a + m.min, 0) + shows.reduce((a, s) => a + (s.eps ?? 0) * s.min, 0);
  const hours = minutes / 60;
  const days = hours / 24;

  const dated = items.filter((i) => i.y && i.y > 1900);
  const oldest = dated.reduce((a, b) => ((b.y ?? 9999) < (a.y ?? 9999) ? b : a), dated[0]);
  const newestYear = Math.max(...dated.map((i) => i.y ?? 0));
  const thisYear = new Date().getFullYear();

  const genres = new Map<string, number>();
  for (const i of items) for (const g of i.g) genres.set(g, (genres.get(g) ?? 0) + 1);
  const gc = (g: string) => genres.get(g) ?? 0;

  const studios = new Set(items.map((i) => i.st).filter(Boolean));
  const biggest = [...shows].sort((a, b) => (b.eps ?? 0) - (a.eps ?? 0))[0];
  const topRated = items.filter((i) => (i.r ?? 0) >= 8).length;
  const month = Date.now() - 30 * 86400000;
  const fresh = items.filter((i) => i.a && Date.parse(i.a) > month);
  const recentReleases = dated.filter((i) => (i.y ?? 0) >= thisYear - 1).length;

  const decades = new Map<number, number>();
  for (const i of dated) decades.set(Math.floor(i.y! / 10) * 10, (decades.get(Math.floor(i.y! / 10) * 10) ?? 0) + 1);

  const svc = SERVICES.map((s) => ({ ...s, n: items.filter((i) => i.st && s.re.test(i.st)).length })).filter((s) => s.n >= 3);
  const yearly = svc.reduce((a, s) => a + s.monthly, 0) * 12;

  const yrs = Math.floor(days / 365);
  const mos = Math.round((days - yrs * 365) / 30.4);
  const span = yrs ? `${yrs} year${yrs > 1 ? 's' : ''}${mos ? `, ${mos} month${mos > 1 ? 's' : ''}` : ''}` : `${Math.round(days)} days`;

  const slides: Slide[] = [
    {
      id: 'titles',
      kicker: 'On MikeFlix right now',
      value: items.length,
      suffix: ' titles',
      line: `${fmt(movies.length)} movies · ${fmt(shows.length)} shows · ${fmt(episodes)} episodes`,
    },
    {
      id: 'hours',
      kicker: 'Hours of entertainment',
      value: hours,
      suffix: ' hrs',
      line: `That's ${span} of nonstop watching. No sleep, no bathroom breaks.`,
    },
    {
      id: 'span',
      kicker: 'Spanning the decades',
      value: 0,
      display: `${oldest?.y ?? ''} → ${newestYear}`,
      line: `From ${oldest?.t ?? 'the classics'} to this year's releases. ${newestYear - (oldest?.y ?? newestYear)} years of film and TV.`,
      bars: [...decades.entries()].sort((a, b) => a[0] - b[0]).map(([d, n]) => ({ label: `'${String(d).slice(2)}`, n })),
      open: oldest ? { title: oldest.id } : undefined,
    },
    {
      id: 'savings',
      kicker: 'Every service, one place',
      value: yearly,
      prefix: '$',
      suffix: '/yr',
      line: `What streaming all this ad-free would cost across ${svc.length} services. Here: $0, and no ads.`,
      chips: svc.map((s) => s.name),
    },
    {
      id: 'binge',
      kicker: 'The ultimate binge',
      value: biggest?.eps ?? 0,
      suffix: ' episodes',
      line: biggest ? `${biggest.t} alone is ${Math.round(((biggest.eps ?? 0) * biggest.min) / 60 / 24)} days of TV across ${biggest.ss} seasons.` : '',
      open: biggest ? { title: biggest.id } : undefined,
    },
    {
      id: 'genres',
      kicker: 'Something for everyone',
      value: genres.size,
      suffix: ' genres',
      line: `${fmt(gc('Comedy'))} comedies, ${fmt(gc('Documentary'))} documentaries, ${fmt(gc('Horror'))} horror flicks${gc('Western') ? `, even ${gc('Western')} westerns` : ''}.`,
      open: { path: 'search' },
    },
    {
      id: 'studios',
      kicker: 'Big studios to tiny indies',
      value: studios.size,
      suffix: ' studios',
      line: 'Blockbusters, cult classics, and the weird stuff the algorithms never show you.',
    },
    {
      id: 'rated',
      kicker: 'Certified good',
      value: topRated,
      suffix: ' titles',
      line: 'rated 8 out of 10 or higher. Start anywhere.',
    },
  ];
  if (fresh.length)
    slides.push({
      id: 'fresh',
      kicker: 'Fresh this month',
      value: fresh.length,
      suffix: ' new',
      line: `Added in the last 30 days, plus ${recentReleases} releases from ${thisYear - 1}–${thisYear}. Missing something? Request it.`,
      open: { path: 'requests' },
    });
  return slides;
}

/** First slide stays put; the rest shuffle so each visit feels different. */
export function shuffleSlides(slides: Slide[]): Slide[] {
  const [first, ...rest] = slides;
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [first, ...rest];
}
