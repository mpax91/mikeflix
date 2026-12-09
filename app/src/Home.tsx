import { useMemo } from 'react';
import type { Item } from './api';
import { getKidAges, kidsLabel, kidsRows } from './Kids';
import { MIKES_PICKS } from './picks';
import { currentSeason, inSeason } from './picker';
import { StatsHero } from './StatsHero';
import { go, isSeen, setDrawer, useStore } from './store';
import { Row, Wordmark } from './ui';

const byAdded = (a: Item, b: Item) => (b.a ?? '').localeCompare(a.a ?? '');
const has = (it: Item, ...gs: string[]) => it.g.some((g) => gs.includes(g.toLowerCase()));
const score = (i: Item) => i.ir ?? i.r ?? 0;
const kidSafe = (i: Item) => /^(G|PG|TV-Y|TV-Y7|TV-G|TV-PG)$/i.test((i.cr ?? '').replace(/^\w+\//, ''));

/** Same order all day, a new order tomorrow, so rows feel alive. */
function daily<T extends { id: string }>(arr: T[], salt: string): T[] {
  const day = new Date().toDateString() + salt;
  const h = (s: string) => [...s].reduce((a, c) => (a * 33 + c.charCodeAt(0)) | 0, 7);
  return [...arr].sort((x, y) => h(day + x.id) - h(day + y.id));
}
function pickOfDay<T>(arr: T[], salt: string): T | undefined {
  if (!arr.length) return undefined;
  const d = Math.floor(Date.now() / 86400000);
  const h = [...salt].reduce((a, c) => a + c.charCodeAt(0), 0);
  return arr[(d + h) % arr.length];
}

interface RowDef {
  key: string;
  title: string;
  sub?: string;
  items: Item[];
  rank?: boolean;
  to?: string;
  progress?: Record<string, number>;
  special?: boolean;
}

export function Home() {
  const { items, byId, list, trending, me, plex, seen } = useStore();

  const rows = useMemo<RowDef[] | null>(() => {
    if (!items) return null;
    const movies = items.filter((i) => i.k === 'm');
    const shows = items.filter((i) => i.k === 's');
    const watched: Record<string, number> = { ...(me?.watched ?? {}) };
    for (const id of seen) watched[id] = 1;
    const unseen = (i: Item) => !isSeen({ me, seen }, i.id);
    const out: RowDef[] = [];
    const add = (r: RowDef, min = 5) => {
      const seen = new Set<string>();
      r.items = r.items.filter((i) => !seen.has(i.id) && seen.add(i.id)).slice(0, 20);
      if (r.items.length >= min) out.push(r);
    };

    if (me?.cont?.length) {
      const progress: Record<string, number> = {};
      const contItems = me.cont
        .map((c) => {
          progress[c.id] = c.pct;
          return byId.get(c.id);
        })
        .filter(Boolean) as Item[];
      add({ key: 'cont', title: `Continue watching${plex ? ` for ${plex.name.split(' ')[0]}` : ''}`, items: contItems, progress }, 1);
    }

    const picks = MIKES_PICKS.map((p) => byId.get(p.id) ?? items.find((i) => i.t === p.title && (!p.year || i.y === p.year))).filter(Boolean) as Item[];
    add({ key: 'picks', title: "Mike's Picks", sub: 'hand-chosen', items: picks, special: true }, 3);

    const top = trending.map((id) => byId.get(id)).filter(Boolean) as Item[];
    add({ key: 'top', title: 'Top 10 on MikeFlix', sub: 'what everyone’s watching', items: top.slice(0, 10), rank: true }, 5);

    add({ key: 'new', title: 'New on MikeFlix', items: [...items].sort(byAdded) });

    const season = currentSeason();
    if (season) add({ key: 'season', title: `${season.icon} ${season.label} vault`, items: daily(items.filter((i) => inSeason(season, i)), 's') });

    // "Because you watched": a recent watch, then same director/cast/genres.
    if (Object.keys(watched).length) {
      const seed = pickOfDay(
        items.filter((i) => watched[i.id] && (i.c?.length || i.d?.length)),
        'byw',
      );
      if (seed) {
        const people = new Set([...(seed.c ?? []).slice(0, 5), ...(seed.d ?? [])]);
        const similar = items
          .filter((i) => i.id !== seed.id && unseen(i))
          .map((i) => ({ i, s: [...(i.c ?? []), ...(i.d ?? [])].filter((p) => people.has(p)).length * 3 + i.g.filter((g) => seed.g.includes(g)).length + score(i) / 10 }))
          .sort((a, b) => b.s - a.s)
          .map((x) => x.i);
        add({ key: 'byw', title: `Because you watched ${seed.t}`, items: similar });
      }
    }

    add({ key: 'acclaim', title: 'Critically acclaimed', sub: '90%+ on Rotten Tomatoes', items: daily(items.filter((i) => (i.rc ?? 0) >= 90 && unseen(i)), 'a') });
    add({ key: 'binge', title: 'Binge-worthy series', items: daily(shows.filter((s) => (s.ss ?? 0) >= 3 && score(s) >= 8 && unseen(s)), 'b') });
    add({ key: 'laughs', title: 'Laugh-out-loud comedies', items: daily(movies.filter((m) => has(m, 'comedy') && score(m) >= 7 && unseen(m)), 'l'), to: 'search/genre/Comedy' });

    const studios = new Map<string, number>();
    for (const i of items) if (i.st) studios.set(i.st, (studios.get(i.st) ?? 0) + 1);
    const studio = pickOfDay([...studios.entries()].filter(([, n]) => n >= 10).map(([s]) => s), 'studio');
    if (studio) add({ key: 'studio', title: `From ${studio}`, sub: 'studio spotlight', items: daily(items.filter((i) => i.st === studio), 'st'), to: `search/studio/${encodeURIComponent(studio)}` });

    // No stand-up genre exists in the library, so: comedy + documentary.
    const standup = /stand-?up (special|comedy|set|performance|show)|comedy special/i;
    add({ key: 'comedydocs', title: 'Comedy docs & specials', items: daily(items.filter((i) => (has(i, 'comedy') && has(i, 'documentary')) || (has(i, 'comedy') && standup.test(i.s))), 'cd') });
    add({ key: 'crime', title: 'True crime', items: daily(items.filter((i) => has(i, 'documentary') && has(i, 'crime')), 'tc') });
    add({ key: 'thrill', title: 'Edge of your seat', items: daily(movies.filter((m) => has(m, 'thriller', 'horror') && score(m) >= 6.8 && unseen(m)), 't') });

    const people = new Map<string, number>();
    for (const i of items) for (const p of (i.c ?? []).slice(0, 4)) people.set(p, (people.get(p) ?? 0) + 1);
    const actor = pickOfDay([...people.entries()].filter(([, n]) => n >= 6).map(([p]) => p), 'actor');
    if (actor) add({ key: 'actor', title: `Starring ${actor}`, sub: 'actor spotlight', items: items.filter((i) => (i.c ?? []).includes(actor)).sort((a, b) => (b.y ?? 0) - (a.y ?? 0)), to: `search/person/${encodeURIComponent(actor)}` });

    add({ key: 'quick', title: 'Under 90 minutes', items: daily(movies.filter((m) => m.min > 0 && m.min <= 90 && score(m) >= 7 && unseen(m)), 'q') });
    add({ key: 'throw', title: "'80s & '90s throwbacks", items: daily(movies.filter((m) => (m.y ?? 0) >= 1980 && (m.y ?? 0) < 2000 && score(m) >= 7), 'th') });
    add({ key: 'scifi', title: 'Mind-bending sci-fi', items: daily(items.filter((i) => has(i, 'science fiction', 'sci-fi')), 'sf'), to: 'search/genre/Science%20Fiction' });

    const directors = new Map<string, number>();
    for (const i of movies) for (const d of i.d ?? []) directors.set(d, (directors.get(d) ?? 0) + 1);
    const director = pickOfDay([...directors.entries()].filter(([, n]) => n >= 5).map(([d]) => d), 'dir');
    if (director) add({ key: 'director', title: `Directed by ${director}`, items: movies.filter((m) => (m.d ?? []).includes(director)).sort((a, b) => (b.y ?? 0) - (a.y ?? 0)), to: `search/person/${encodeURIComponent(director)}` });

    add({ key: 'family', title: 'Family movie night', items: daily(items.filter((i) => kidSafe(i) && has(i, 'family', 'animation')), 'f') });
    add({ key: 'docs', title: 'Fascinating documentaries', items: daily(items.filter((i) => has(i, 'documentary') && !has(i, 'crime') && score(i) >= 7), 'd'), to: 'search/genre/Documentary' });
    add({ key: 'sport', title: 'Sports stories', items: daily(items.filter((i) => has(i, 'sport')), 'sp') });
    const topIds = new Set(trending);
    add({ key: 'gems', title: 'Hidden gems', sub: 'highly rated, easy to miss', items: daily(items.filter((i) => score(i) >= 7.6 && !topIds.has(i.id) && i.a && Date.now() - Date.parse(i.a) > 365 * 86400000 && unseen(i)), 'g') });
    return out;
  }, [items, byId, trending, me, plex, seen]);

  if (!rows) return <Loading />;
  const mine = list.map((id) => byId.get(id)).filter(Boolean) as Item[];
  const counts = { movies: items!.filter((i) => i.k === 'm').length, shows: items!.filter((i) => i.k === 's').length };

  return (
    <div className="page page--home">
      <header className="topbar">
        <button className="topbar__menu" onClick={() => setDrawer(true)} aria-label="Menu and settings">
          {plex?.thumb ? (
            <img src={plex.thumb} alt="" />
          ) : (
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          )}
        </button>
        <Wordmark size={34} />
        <button className="topbar__search" onClick={() => go('search')} aria-label="Search">
          <svg viewBox="0 0 24 24" width="22" height="22"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
        </button>
      </header>

      <StatsHero items={items!} />

      <button className="pickpromo" onClick={() => go('pick')}>
        <span className="pickpromo__dice">🎲</span>
        <span>
          <b>Can't agree on what to watch?</b>
          <small>The Movie Night Machine: answer a few questions, everyone swipes, and it finds your match.</small>
        </span>
        <span className="pickpromo__go">Match</span>
      </button>

      {rows.slice(0, 2).map((r) => (
        <Row key={r.key} title={r.title} sub={r.sub} items={r.items} rank={r.rank} to={r.to} progress={r.progress} special={r.special} />
      ))}
      {mine.length ? <Row title="★ My List" items={mine.slice(0, 20)} to="list" /> : null}
      {rows.slice(2, 3).map((r) => (
        <Row key={r.key} title={r.title} sub={r.sub} items={r.items} rank={r.rank} to={r.to} progress={r.progress} special={r.special} />
      ))}
      <KidsTeaser items={items!} />
      {rows.slice(3).map((r) => (
        <Row key={r.key} title={r.title} sub={r.sub} items={r.items} rank={r.rank} to={r.to} progress={r.progress} special={r.special} />
      ))}

      <footer className="homefoot">
        {counts.movies.toLocaleString()} movies · {counts.shows.toLocaleString()} shows
        <button className="link" onClick={() => go('requests')}>
          Missing something? Request it →
        </button>
      </footer>
    </div>
  );
}

/** Kids row on home: picks for the saved ages, or a nudge to set them. */
function KidsTeaser({ items }: { items: Item[] }) {
  const ages = getKidAges();
  const data = useMemo(() => (ages.length ? kidsRows(items, ages) : null), [items, ages.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) {
    return (
      <button className="kidspromo" onClick={() => go('kids')}>
        <span className="kidspromo__icon">🧸</span>
        <span>
          <b>Kids Corner</b>
          <small>Add your kids' ages and get shows and movies that fit.</small>
        </span>
        <span className="kidspromo__go">›</span>
      </button>
    );
  }
  // Interleave the kids rows (shows, movies, animated…) into one mixed row.
  const mixed: Item[] = [];
  const seen = new Set<string>();
  for (let k = 0; mixed.length < 20 && k < 20; k++)
    for (const r of data.rows) {
      const it = r.items[k];
      if (it && !seen.has(it.id)) {
        seen.add(it.id);
        mixed.push(it);
      }
    }
  return mixed.length ? <Row title="🧸 For the kids" sub={kidsLabel(ages)} items={mixed} to="kids" /> : null;
}

export function Loading() {
  const { error } = useStore();
  return (
    <div className="loading">
      {error ? (
        <>
          <div className="loading__icon">📡</div>
          <p>Couldn't reach the server.</p>
          <small>{error}</small>
          <button className="btn" onClick={() => location.reload()}>
            Try again
          </button>
        </>
      ) : (
        <>
          <div className="loading__reel" />
          <p>Rolling film…</p>
        </>
      )}
    </div>
  );
}
