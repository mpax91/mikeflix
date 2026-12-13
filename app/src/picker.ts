import type { Item } from './api';
import { local } from './api';

/** The suggestion engine. Plain rules, no AI, ported from MikeOS's Tonight
 * and tuned for guests: time is a hard filter, who's watching sets the
 * guardrails, mood does most of the work, and what's in your glass (or
 * gummy) nudges it. Swipes teach each phone its own taste. */

export type Crowd = 'solo' | 'couple' | 'family' | 'crew';
export type Format = 'movie' | 'episodes' | 'short' | 'any';
export type Drink = 'sober' | 'beer' | 'red' | 'white' | 'cocktails' | 'gummies';
export type Gummy = 'nibble' | 'feeling' | 'couch';
export type Plate = 'pizza' | 'pasta' | 'takeout' | 'popcorn' | 'none';
export type Era = 'new' | 'classic' | 'any';
export type Weather = 'rain' | 'snow' | 'cold' | 'hot' | 'nice';

export interface Answers {
  crowd: Crowd;
  kids: boolean; // kids in the room → kid-safe ratings only
  era: Era;
  weather: Weather | null;
  fire: boolean;
  minutes: number; // 30 | 60 | 120 | 999
  format: Format;
  drinks: Drink[];
  gummy: Gummy | null;
  plate: Plate | null;
  vibes: string[];
  season: boolean; // lean into the current holiday
}

export const blankAnswers = (): Answers => ({ crowd: 'solo', kids: false, era: 'any', weather: null, fire: false, minutes: 120, format: 'any', drinks: [], gummy: null, plate: null, vibes: [], season: false });

export interface Card {
  item: Item;
  minutes: number; // what you'd actually watch (movie, or N episodes)
  episodes: number; // 0 for movies
  why: string;
  pairsWith: string | null;
  score: number;
}

// ---------- genre tables ----------
type Table = Record<string, number>;
const VIBES: Record<string, Table> = {
  laugh: { comedy: 1, animation: 0.6, sitcom: 1, 'talk show': 0.4, 'stand-up': 1 },
  thrill: { thriller: 1, action: 0.8, horror: 0.7, crime: 0.6, mystery: 0.6, suspense: 0.9 },
  captivated: { drama: 0.8, mystery: 0.8, 'science fiction': 0.7, 'sci-fi': 0.7, documentary: 0.5, history: 0.5, war: 0.5 },
  swoon: { romance: 1, comedy: 0.3, music: 0.4, musical: 0.5 },
  cozy: { family: 0.8, comedy: 0.6, animation: 0.6, romance: 0.5, fantasy: 0.4 },
  learn: { documentary: 1, history: 0.8, biography: 0.8, reality: 0.2 },
  weird: { 'science fiction': 0.7, 'sci-fi': 0.7, fantasy: 0.7, horror: 0.5, animation: 0.4 },
  epic: { adventure: 1, action: 0.7, fantasy: 0.7, war: 0.5, western: 0.6 },
};

const DRINKS: Record<string, Table> = {
  sober: { documentary: 0.3, drama: 0.3, mystery: 0.3, 'science fiction': 0.2 },
  beer: { comedy: 0.5, action: 0.5, sport: 0.6, adventure: 0.3 },
  red: { drama: 0.4, romance: 0.4, mystery: 0.3, history: 0.3, crime: 0.2 },
  white: { romance: 0.5, comedy: 0.4, music: 0.2 },
  cocktails: { crime: 0.6, thriller: 0.4, mystery: 0.3, comedy: 0.2 },
};
const GUMMIES: Record<Gummy, Table> = {
  nibble: { comedy: 0.3, animation: 0.3, fantasy: 0.2 },
  feeling: { comedy: 0.5, animation: 0.6, 'science fiction': 0.4, 'sci-fi': 0.4, fantasy: 0.4, music: 0.3, documentary: -0.4, history: -0.5, war: -0.4, drama: -0.2 },
  couch: { comedy: 0.6, animation: 0.8, family: 0.3, fantasy: 0.3, documentary: -0.6, drama: -0.4, mystery: -0.4, history: -0.6, war: -0.5 },
};
const CROWD: Record<Crowd, Table> = {
  solo: {},
  couple: { romance: 0.3, comedy: 0.2, crime: 0.15, mystery: 0.15 },
  family: { family: 0.8, animation: 0.7, adventure: 0.4, comedy: 0.3, fantasy: 0.3 },
  crew: { comedy: 0.5, action: 0.4, horror: 0.3, thriller: 0.2, sport: 0.3 },
};

const WEATHER: Record<Weather, Table> = {
  rain: { drama: 0.3, mystery: 0.4, romance: 0.3, crime: 0.3, thriller: 0.2 },
  snow: { family: 0.4, romance: 0.3, fantasy: 0.3, animation: 0.2, adventure: 0.2 },
  cold: { drama: 0.2, romance: 0.3, mystery: 0.3, family: 0.2 },
  hot: { action: 0.3, adventure: 0.4, comedy: 0.3, horror: 0.2 },
  nice: { comedy: 0.2, adventure: 0.2, music: 0.2 },
};
const WEATHER_WORDS: Partial<Record<Weather, RegExp>> = {
  rain: /\b(rain|storm|noir|detective|london|seattle)/i,
  snow: /\b(snow|winter|ski|frozen|ice|alaska|arctic|christmas)/i,
  hot: /\b(summer|beach|heat|desert|island|surf|shark)/i,
};
const THIS_YEAR = new Date().getFullYear();

const KID_OK = new Set(['G', 'PG', 'TV-Y', 'TV-Y7', 'TV-Y7-FV', 'TV-G', 'TV-PG']);
const kidOk = (cr: string | null) => !!cr && KID_OK.has(cr.replace(/^(gb|us|ca)\//i, '').toUpperCase());
const ADULT = /^(R|NC-17|TV-MA|X)$/i;

function gscore(genres: string[], t: Table): number {
  let s = 0;
  for (const g of genres) s += t[g.toLowerCase()] ?? 0;
  return s;
}

// ---------- seasons ----------
export interface Season {
  id: string;
  label: string;
  icon: string;
  words: RegExp;
  genres?: string[];
}
const SEASONS: Season[] = [
  { id: 'valentines', label: "Valentine's", icon: '💘', words: /\b(valentine|love story|romance|wedding|first date)/i, genres: ['romance'] },
  { id: 'stpatricks', label: "St. Paddy's", icon: '☘️', words: /\b(irish|ireland|dublin|boston|leprechaun)/i },
  { id: 'summer', label: 'Summer', icon: '☀️', words: /\b(summer|beach|camp|vacation|surf|road trip|shark)/i },
  { id: 'halloween', label: 'Halloween', icon: '🎃', words: /\b(halloween|haunt|witch|ghost|zombie|vampire|monster|werewolf|possess|demon|slasher|trick or treat)/i, genres: ['horror'] },
  { id: 'thanksgiving', label: 'Thanksgiving', icon: '🦃', words: /\b(thanksgiving|turkey|pilgrim|family dinner|home for the holidays)/i },
  { id: 'christmas', label: 'Christmas', icon: '🎄', words: /\b(christmas|xmas|santa|north pole|grinch|elf|elves|holiday|mistletoe|reindeer|nutcracker|scrooge|snowman|hanukkah|noel|winter wonderland)/i },
];
export function currentSeason(d = new Date()): Season | null {
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const nov1 = new Date(d.getFullYear(), 10, 1).getDay();
  const tday = 1 + ((4 - nov1 + 7) % 7) + 21;
  const id =
    m === 2 && day <= 14 ? 'valentines'
    : m === 3 && day >= 10 && day <= 17 ? 'stpatricks'
    : m === 7 || (m === 6 && day >= 20) || (m === 8 && day <= 20) ? 'summer'
    : m === 10 ? 'halloween'
    : m === 11 && day <= tday ? 'thanksgiving'
    : m === 11 || m === 12 ? 'christmas'
    : null;
  return SEASONS.find((s) => s.id === id) ?? null;
}
export function inSeason(s: Season | null, it: Item): boolean {
  if (!s) return false;
  if (s.words.test(it.t) || s.words.test(it.s)) return true;
  return !!s.genres && it.g.some((g) => s.genres!.includes(g.toLowerCase()));
}

// ---------- taste (per phone) ----------
type Taste = Record<string, number>;
export function getTaste(): Taste {
  return local.get<Taste>('taste', {});
}
export function learn(item: Item, dir: 'yes' | 'no' | 'star') {
  const t = getTaste();
  const w = dir === 'star' ? 2 : dir === 'yes' ? 1 : -0.6;
  for (const g of item.g) t[g] = Math.max(-20, Math.min(20, (t[g] ?? 0) * 0.97 + w));
  local.set('taste', t);
}
function tasteScore(genres: string[], t: Taste): number {
  const vals = Object.values(t);
  if (!genres.length || !vals.length) return 0.5;
  const max = Math.max(1, ...vals.map(Math.abs));
  return (genres.reduce((a, g) => a + (t[g] ?? 0) / max, 0) / genres.length + 1) / 2;
}
export function recentWinners(): string[] {
  return local.get<{ id: string; at: number }[]>('winners', [])
    .filter((w) => Date.now() - w.at < 21 * 86400000)
    .map((w) => w.id);
}
export function saveWinner(id: string) {
  const list = local.get<{ id: string; at: number }[]>('winners', []).filter((w) => Date.now() - w.at < 90 * 86400000);
  list.push({ id, at: Date.now() });
  local.set('winners', list);
}

// ---------- filtering ----------
// "Something short": any movie under an hour, or a real stand-up special.
const isSpecial = (it: Item) => it.k === 'm' && ((it.min > 0 && it.min <= 60) || /stand-?up (special|set|performance)|comedy special/i.test(it.s));

export function eligible(items: Item[], a: Partial<Answers>, exclude: Set<string> = new Set()): Item[] {
  const minutes = a.minutes ?? 999;
  const window = minutes >= 600 ? Infinity : minutes + 5;
  const couchCap = a.gummy === 'couch' ? 105 : Infinity;
  return items.filter((it) => {
    if (exclude.has(it.id) || it.min <= 0) return false;
    if (a.kids && !kidOk(it.cr)) return false;
    if (a.era === 'new' && (it.y ?? 0) < THIS_YEAR - 4) return false;
    if (a.era === 'classic' && (!it.y || it.y > THIS_YEAR - 20)) return false;
    const fmt = a.format ?? 'any';
    if (it.k === 'm') {
      const special = isSpecial(it);
      if (fmt === 'episodes') return false;
      if (fmt === 'short' && !special) return false;
      if (fmt === 'movie' && special) return false;
      if (it.min > window || it.min > couchCap) return false;
    } else {
      if (fmt === 'movie' || fmt === 'short') return false;
      if (it.min > window) return false;
      if ((it.eps ?? 0) === 0) return false;
    }
    return true;
  });
}

// ---------- scoring ----------
const DAY = 86400000;
function fitScore(used: number, minutes: number): number {
  if (minutes >= 600) return used >= 85 && used <= 160 ? 1 : 0.7;
  const ratio = used / (minutes + 5);
  return Math.max(0, Math.min(1, 1 - Math.abs(0.85 - ratio) * 1.5));
}

const PHRASES: [string, string][] = [
  ['stand-up', 'stand-up to unwind with'],
  ['comedy', 'easy laughs'],
  ['animation', 'silly and gorgeous'],
  ['thriller', 'edge-of-your-seat'],
  ['horror', 'a good scare'],
  ['action', 'big and loud'],
  ['adventure', 'a proper adventure'],
  ['crime', 'a good crime story'],
  ['mystery', 'a mystery to chew on'],
  ['romance', 'a swoon'],
  ['documentary', "you'll learn something"],
  ['science fiction', 'a little mind-bending'],
  ['fantasy', 'pure escape'],
  ['family', 'cozy and easy'],
  ['drama', 'something to sink into'],
];

const DRINK_WORD: Record<string, string> = { beer: 'a cold beer', red: 'a glass of red', white: 'something crisp', cocktails: 'a stiff drink', sober: 'a clear head' };
const GUMMY_WORD: Record<Gummy, string> = { nibble: 'half a gummy', feeling: 'a good buzz', couch: 'full couch-lock' };
const WEATHER_WORD: Record<Weather, string> = { rain: 'rain on the windows', snow: 'snow coming down', cold: 'a cold night', hot: 'the AC cranked', nice: 'the windows open' };
const PLATE_WORD: Record<string, string> = { pizza: 'pizza', pasta: 'a bowl of pasta', takeout: 'takeout', popcorn: 'a big bowl of popcorn' };

export function pairsWithLine(a: Answers): string | null {
  const bits: string[] = [];
  for (const d of a.drinks) if (DRINK_WORD[d]) bits.push(DRINK_WORD[d]);
  if (a.gummy) bits.push(GUMMY_WORD[a.gummy]);
  if (a.plate && PLATE_WORD[a.plate]) bits.push(PLATE_WORD[a.plate]);
  if (a.weather) bits.push(WEATHER_WORD[a.weather]);
  if (a.fire) bits.push('a crackling fire');
  if (a.kids && !bits.length) bits.push('juice boxes and blankets');
  if (!bits.length) return null;
  const last = bits.pop()!;
  return `Pairs with ${bits.length ? bits.join(', ') + ' and ' + last : last}.`;
}

export function score(it: Item, a: Answers, taste: Taste): { score: number; why: string; used: number; episodes: number } {
  const g = it.g;
  const vibe = a.vibes.length ? Math.max(...a.vibes.map((v) => Math.min(1, gscore(g, VIBES[v] ?? {})))) : 0.5;
  let pair = 0;
  for (const d of a.drinks) if (DRINKS[d]) pair += gscore(g, DRINKS[d]);
  if (a.gummy) pair += gscore(g, GUMMIES[a.gummy]);
  if (a.plate === 'pasta' && /\b(ital|rome|tuscan|sicil|naples|venice|mafia|mob)/i.test(it.s)) pair += 0.3;
  if (a.plate === 'pizza' && /\b(new york|brooklyn|pizza|chicago|turtle)/i.test(it.s)) pair += 0.3;
  if (a.plate === 'takeout' && /\b(china|chinese|tokyo|japan|hong kong|thai|korea)/i.test(it.s)) pair += 0.3;
  if (a.weather) {
    pair += gscore(g, WEATHER[a.weather]);
    const w = WEATHER_WORDS[a.weather];
    if (w && (w.test(it.t) || w.test(it.s))) pair += 0.35;
  }
  if (a.fire) pair += gscore(g, { romance: 0.3, family: 0.2, drama: 0.2, fantasy: 0.2 }) + (/\b(cabin|christmas|winter|castle)/i.test(it.s) ? 0.2 : 0);
  pair = Math.max(-1, Math.min(1, pair));
  const crowd = Math.max(-0.5, Math.min(1, gscore(g, CROWD[a.crowd]) - (a.crowd === 'couple' && g.some((x) => /^(family|kids)$/i.test(x)) ? 0.4 : 0)));
  const quality = (it.ir ?? it.r) != null ? Math.min(1, (it.ir ?? it.r)! / 10) : 0.6;
  let used = it.min;
  let episodes = 0;
  if (it.k === 's') {
    const window = a.minutes >= 600 ? 150 : a.minutes + 5;
    episodes = Math.max(1, Math.min(a.minutes >= 600 ? 4 : 6, Math.floor(window / Math.max(1, it.min))));
    used = it.min * episodes;
  }
  const fit = fitScore(used, a.minutes);
  const age = it.a ? (Date.now() - Date.parse(it.a)) / DAY : 9999;
  const fresh = age <= 30 ? 1 : age <= 120 ? 0.75 : 0.55;
  const ts = tasteScore(g, taste);
  const season = currentSeason();
  const seasonal = inSeason(season, it);
  const seasonPts = seasonal ? (a.season ? 30 : 4) : 0;
  const adultPenalty = a.crowd === 'family' && !a.kids && ADULT.test(it.cr ?? '') ? -8 : 0;
  const s = 38 * vibe + 12 * pair + 10 * crowd + 15 * quality + 10 * fit + 8 * fresh + 8 * ts + 6 * Math.random() + seasonPts + adultPenalty;

  const bits: string[] = [];
  if (seasonal && season) bits.push(`a ${season.label} pick`);
  const ranked = a.vibes.length ? PHRASES.filter(([pg]) => a.vibes.some((v) => (VIBES[v] ?? {})[pg] !== undefined)) : PHRASES;
  const phrase = [...ranked, ...PHRASES].find(([pg]) => g.some((x) => x.toLowerCase().startsWith(pg)));
  if (phrase) bits.push(phrase[1]);
  if (it.k === 'm' && a.minutes < 600) {
    const spare = a.minutes - it.min;
    bits.push(spare >= 8 ? `done with ${spare} min to spare` : 'fits just right');
  }
  if (it.k === 's') bits.push(`${episodes} episode${episodes > 1 ? 's' : ''} fits your time`);
  if (a.era === 'classic' && it.y) bits.push(`a ${Math.floor(it.y / 10) * 10}s classic`);
  if (a.era === 'new' && it.y && it.y >= THIS_YEAR - 1) bits.push('brand new');
  if (age <= 30) bits.push('new on MikeFlix');
  const rating = it.ir ?? it.r;
  if (rating != null && rating >= 7.8) bits.push(`${it.ir != null ? 'IMDb ' : 'rated '}${rating.toFixed(1)}`);
  if (ts >= 0.75) bits.push('right up your alley lately');
  const why = bits.slice(0, 3).join(' · ');
  return { score: s, why: why.charAt(0).toUpperCase() + why.slice(1), used, episodes };
}

/** Build a deck: score everything that fits, keep genres varied, then take
 * a weighted sample from the top so two runs never feel identical. */
export function buildDeck(items: Item[], a: Answers, size = 10, exclude: Set<string> = new Set()): Card[] {
  const taste = getTaste();
  const recent = new Set(recentWinners());
  const pool = eligible(items, a, new Set([...exclude, ...recent]));
  const scored = pool.map((it) => ({ it, ...score(it, a, taste) })).sort((x, y) => y.score - x.score);
  const season = currentSeason();
  let ranked = scored;
  if (a.season && season) {
    const seasonal = scored.filter((s) => inSeason(season, s.it));
    if (seasonal.length >= 6) ranked = seasonal;
  }
  const top = ranked.slice(0, 50);
  const out: typeof top = [];
  const perGenre = new Map<string, number>();
  const cap = Math.max(3, Math.ceil(size / 3));
  const bag = [...top];
  while (out.length < size && bag.length) {
    const min = bag[bag.length - 1].score;
    const weights = bag.map((b) => Math.pow(b.score - min + 5, 2));
    const total = weights.reduce((x, y) => x + y, 0);
    let r = Math.random() * total;
    let i = 0;
    while (r > weights[i] && i < bag.length - 1) r -= weights[i++];
    const pick = bag.splice(i, 1)[0];
    const lead = pick.it.g[0] ?? '?';
    if ((perGenre.get(lead) ?? 0) >= cap && bag.length > size - out.length) continue;
    perGenre.set(lead, (perGenre.get(lead) ?? 0) + 1);
    out.push(pick);
  }
  const pairs = pairsWithLine(a);
  return out.map((o) => ({ item: o.it, minutes: o.used, episodes: o.episodes, why: o.why, pairsWith: pairs, score: o.score }));
}

/** "Surprise me": no questions, read the clock. */
export function quickAnswers(d = new Date()): Answers {
  const h = d.getHours() + d.getMinutes() / 60;
  const a = blankAnswers();
  a.minutes = h < 20.5 ? 120 : h < 22 ? 60 : 30;
  return a;
}
