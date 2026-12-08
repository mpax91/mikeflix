import { useMemo } from 'react';
import type { Item } from './api';
import { currentSeason, getTaste, inSeason } from './picker';
import { go, openTitle, useStore } from './store';
import { Poster, Row, meta } from './ui';

const byAdded = (a: Item, b: Item) => (b.a ?? '').localeCompare(a.a ?? '');
const has = (it: Item, ...gs: string[]) => it.g.some((g) => gs.includes(g.toLowerCase()));

function shuffleDaily<T>(arr: T[], salt: string): T[] {
  // Same order all day, new order tomorrow.
  const day = new Date().toDateString() + salt;
  const h = (s: string) => [...s].reduce((a, c) => (a * 33 + c.charCodeAt(0)) | 0, 7);
  return [...arr].sort((x, y) => h(day + JSON.stringify(x).slice(0, 40)) - h(day + JSON.stringify(y).slice(0, 40)));
}

export function Home() {
  const { items, config, list, byId } = useStore();
  const rows = useMemo(() => {
    if (!items) return null;
    const movies = items.filter((i) => i.k === 'm');
    const shows = items.filter((i) => i.k === 's');
    const season = currentSeason();
    const taste = getTaste();
    const favGenre = Object.entries(taste).sort((a, b) => b[1] - a[1])[0];
    const hero = shuffleDaily(
      items.filter((i) => i.p && (i.r ?? 0) >= 7 && i.s).sort(byAdded).slice(0, 40),
      'hero',
    ).slice(0, 6);
    return {
      hero,
      season,
      seasonal: season ? shuffleDaily(items.filter((i) => inSeason(season, i)), 's').slice(0, 24) : [],
      newMovies: [...movies].sort(byAdded).slice(0, 20),
      newShows: [...shows].sort(byAdded).slice(0, 20),
      top: [...items].filter((i) => (i.r ?? 0) > 0).sort((a, b) => (b.r ?? 0) - (a.r ?? 0)).slice(0, 10),
      quick: shuffleDaily(shows.filter((s) => s.min > 0 && s.min <= 30 && (s.eps ?? 0) >= 10 && has(s, 'comedy', 'animation', 'reality')), 'q').slice(0, 20),
      family: shuffleDaily(items.filter((i) => has(i, 'family', 'animation') && /^(G|PG|TV-Y7?|TV-G|TV-PG)$/i.test((i.cr ?? '').replace(/^\w+\//, ''))), 'f').slice(0, 20),
      thrill: shuffleDaily(movies.filter((m) => has(m, 'thriller', 'horror', 'action')), 't').slice(0, 20),
      laughs: shuffleDaily(movies.filter((m) => has(m, 'comedy')), 'l').slice(0, 20),
      docs: shuffleDaily(items.filter((m) => has(m, 'documentary')), 'd').slice(0, 20),
      gems: shuffleDaily(items.filter((i) => (i.r ?? 0) >= 7.5 && i.a && Date.now() - Date.parse(i.a) > 365 * 86400000), 'g').slice(0, 20),
      forYou: favGenre && favGenre[1] > 2 ? { genre: favGenre[0], items: shuffleDaily(items.filter((i) => i.g.includes(favGenre[0])), 'y').slice(0, 20) } : null,
      counts: { movies: movies.length, shows: shows.length },
    };
  }, [items]);

  if (!rows) return <Loading />;
  const hero = rows.hero[0];
  const mine = list.map((id) => byId.get(id)).filter(Boolean) as Item[];

  return (
    <div className="page page--home">
      <header className="topbar">
        <div className="brand">
          <span className="brand__mark">▶</span>
          {config.appName}
        </div>
        <button className="topbar__search" onClick={() => go('search')} aria-label="Search">
          <svg viewBox="0 0 24 24" width="22" height="22"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
        </button>
      </header>

      {hero ? (
        <button className="hero" onClick={() => openTitle(hero.id)}>
          <Poster id={hero.id} title={hero.t} has={!!hero.p} w={720} className="hero__bg" />
          <div className="hero__shade" />
          <div className="hero__body">
            <span className="eyebrow">Tonight's spotlight</span>
            <h1>{hero.t}</h1>
            <p className="hero__meta">{[meta(hero), hero.g.slice(0, 2).join(' / ')].filter(Boolean).join(' · ')}</p>
          </div>
        </button>
      ) : null}

      <button className="pickpromo" onClick={() => go('pick')}>
        <span className="pickpromo__dice">🎲</span>
        <span>
          <b>Can't decide?</b>
          <small>Play the Movie Night Machine. 60 seconds to the perfect pick.</small>
        </span>
        <span className="pickpromo__go">Play</span>
      </button>

      {rows.season && rows.seasonal.length >= 4 ? <Row title={`${rows.season.icon} ${rows.season.label} vault`} items={rows.seasonal} /> : null}
      {mine.length ? <Row title="★ My List" items={mine.slice(0, 20)} /> : null}
      <Row title="Just added: movies" items={rows.newMovies} />
      <Row title="Fresh episodes & shows" items={rows.newShows} />
      <Row title="Top 10 on the server" items={rows.top} rank />
      {rows.forYou ? <Row title={`Because you like ${rows.forYou.genre}`} items={rows.forYou.items} /> : null}
      <Row title="Quick laughs" sub="under 30 min" items={rows.quick} />
      <Row title="Comedy night" items={rows.laughs} />
      <Row title="Edge of your seat" items={rows.thrill} />
      <Row title="Hidden gems" sub="highly rated, easy to miss" items={rows.gems} />
      <Row title="Family friendly" items={rows.family} />
      <Row title="Learn something" items={rows.docs} />

      <footer className="homefoot">
        {rows.counts.movies.toLocaleString()} movies · {rows.counts.shows.toLocaleString()} shows
        <button className="link" onClick={() => go('requests')}>
          Missing something? Request it →
        </button>
      </footer>
    </div>
  );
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
