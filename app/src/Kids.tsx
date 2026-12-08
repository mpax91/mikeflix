import { useMemo, useState } from 'react';
import type { Item } from './api';
import { local } from './api';
import { Loading } from './Home';
import { currentSeason, inSeason } from './picker';
import { go, useStore } from './store';
import { Row } from './ui';

/** Kids Corner: enter the kids' ages, get rows that fit the youngest one.
 * Plain rules on content ratings + genres, nothing fancy. */

const RATING_AGE: Record<string, number> = {
  'TV-Y': 0,
  G: 0,
  'TV-G': 3,
  'TV-Y7': 5,
  'TV-Y7-FV': 6,
  PG: 7,
  'TV-PG': 8,
  'PG-13': 13,
  'TV-14': 14,
};
const NOT_FOR_KIDS = /^(horror|thriller|crime|war)$/i;

/** Youngest age a title is OK for, or null if it's not a kids' title. */
export function minAge(it: Item): number | null {
  const cr = (it.cr ?? '').replace(/^\w+\//, '').toUpperCase();
  const age = RATING_AGE[cr];
  if (age == null) return null;
  if (age < 13 && it.g.some((g) => NOT_FOR_KIDS.test(g))) return null;
  return age;
}

export function getKidAges(): number[] {
  return local.get<number[]>('kidsAges', []);
}

export function kidsLabel(ages: number[]): string {
  const s = [...ages].sort((a, b) => a - b);
  if (!s.length) return '';
  if (s.length === 1) return `age ${s[0]}`;
  return `ages ${s.slice(0, -1).join(', ')} & ${s[s.length - 1]}`;
}

const score = (i: Item) => i.ir ?? i.r ?? 0;
const has = (it: Item, ...gs: string[]) => it.g.some((g) => gs.includes(g.toLowerCase()));

/** Rows for a set of ages (fits the youngest). */
export function kidsRows(items: Item[], ages: number[]) {
  const youngest = Math.min(...ages);
  // "Family" on a show usually means a family sitcom (Full House), so for
  // shows only animation, kids' genres or a TV-Y rating count as kid-made.
  const kidMade = (i: Item) =>
    has(i, 'animation', 'kids', 'children') || /^TV-Y/i.test((i.cr ?? '').replace(/^\w+\//, '')) || (i.k === 'm' && has(i, 'family'));
  const ok = items.filter((i) => {
    const a = minAge(i);
    if (a == null || a > youngest) return false;
    // Little kids: only things actually made for kids, not just "TV-G".
    if (youngest <= 7 && !kidMade(i)) return false;
    return true;
  });
  // Closest to their age first, so a 9-year-old isn't buried in baby shows.
  const fit = (i: Item) => {
    const a = minAge(i) ?? 0;
    return -Math.abs(Math.min(youngest, 12) - Math.max(a, youngest <= 4 ? 0 : 5)) * 0.3 + score(i) / 3 + (kidMade(i) ? 1.5 : 0);
  };
  const byFit = (l: Item[]) => [...l].sort((a, b) => fit(b) - fit(a));
  const shows = ok.filter((i) => i.k === 's');
  const movies = ok.filter((i) => i.k === 'm');
  const season = currentSeason();
  const rows: { key: string; title: string; sub?: string; items: Item[] }[] = [
    { key: 'shows', title: youngest <= 4 ? 'Little ones’ shows' : 'Shows they’ll love', sub: 'episodes to binge', items: byFit(shows.filter((s) => s.min > 0 && s.min <= 35)) },
    { key: 'movies', title: 'Movie night', items: byFit(movies.filter((m) => !has(m, 'documentary'))) },
    { key: 'everyone', title: 'Grown-ups will like these too', sub: 'highly rated', items: [...ok].filter((i) => score(i) >= 7.6 && !has(i, 'documentary')).sort((a, b) => score(b) - score(a)) },
    { key: 'animated', title: 'Animated favorites', items: byFit(ok.filter((i) => has(i, 'animation'))) },
    { key: 'quick', title: 'Quick ones', sub: 'under 30 minutes', items: byFit(shows.filter((s) => s.min > 0 && s.min <= 15)).concat(byFit(movies.filter((m) => m.min > 0 && m.min <= 30))) },
    { key: 'season', title: season ? `${season.icon} ${season.label} for kids` : '', items: season ? byFit(ok.filter((i) => inSeason(season, i))) : [] },
    { key: 'learn', title: 'Learn something', items: byFit(ok.filter((i) => has(i, 'documentary'))) },
    { key: 'new', title: 'New for kids', items: [...ok].sort((a, b) => (b.a ?? '').localeCompare(a.a ?? '')) },
  ];
  return { rows: rows.filter((r) => r.title && r.items.length >= 2).map((r) => ({ ...r, items: r.items.slice(0, 20) })), total: ok.length };
}

export function Kids() {
  const { items } = useStore();
  const [ages, setAges] = useState<number[]>(getKidAges());
  const [adding, setAdding] = useState(ages.length === 0);
  const save = (a: number[]) => {
    setAges(a);
    local.set('kidsAges', a);
  };
  const data = useMemo(() => (items && ages.length ? kidsRows(items, ages) : null), [items, ages]);
  if (!items) return <Loading />;

  return (
    <div className="page page--kids">
      <header className="kidshead">
        <button className="qbar__back" onClick={() => go('')} aria-label="Back">
          ←
        </button>
        <div>
          <h1>Kids Corner</h1>
          <p>{ages.length ? `Picks that fit ${kidsLabel(ages)}` : 'Tell us their ages and we’ll find what fits.'}</p>
        </div>
      </header>

      <div className="kidlist">
        {[...ages]
          .map((a, i) => ({ a, i }))
          .sort((x, y) => x.a - y.a)
          .map(({ a, i }) => (
            <button key={i} className="kid" onClick={() => save(ages.filter((_, j) => j !== i))} aria-label={`Remove age ${a}`}>
              <span className="kid__face">{a <= 3 ? '👶' : a <= 8 ? '🧒' : a <= 12 ? '👦' : '🧑'}</span>
              <b>{a}</b>
              <small>✕</small>
            </button>
          ))}
        {!adding ? (
          <button className="kid kid--add" onClick={() => setAdding(true)}>
            <span className="kid__face">＋</span>
            <b>Add</b>
          </button>
        ) : null}
      </div>
      {adding ? (
        <div className="agepick">
          <p>How old {ages.length ? 'is the next one' : 'is your kid'}?</p>
          <div className="agepick__grid">
            {Array.from({ length: 17 }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                onClick={() => {
                  save([...ages, n]);
                  setAdding(false);
                }}
              >
                {n}
              </button>
            ))}
          </div>
          {ages.length ? (
            <button className="link" onClick={() => setAdding(false)}>
              Cancel
            </button>
          ) : null}
        </div>
      ) : null}

      {data ? (
        <>
          <p className="kidsnote">
            {data.total.toLocaleString()} titles rated for {Math.min(...ages) <= 1 ? 'the littlest' : `age ${Math.min(...ages)}`} and up{ages.length > 1 ? ', so everyone can watch together' : ''}.
          </p>
          {data.rows.map((r) => (
            <Row key={r.key} title={r.title} sub={r.sub} items={r.items} />
          ))}
        </>
      ) : null}
    </div>
  );
}
