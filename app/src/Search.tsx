import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item } from './api';
import { local } from './api';
import { Loading } from './Home';
import { go, isSeen, openTitle, useRoute, useStore } from './store';
import { Tile } from './ui';

/** Search everything: titles, actors, directors, studios, collections,
 * genres and years. With an empty box it's a full A–Z browse list with a
 * Plex-style letter strip on the right. */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const sortKey = (t: string) => norm(t).replace(/^(the|a|an) /, '');
const KIDS = /^(G|PG|TV-Y|TV-Y7|TV-Y7-FV|TV-G|TV-PG)$/i;
const KINDS = ['All', 'Movies', 'Shows', 'Kids'] as const;
type Kind = (typeof KINDS)[number];
type Sort = 'az' | 'rating' | 'year' | 'added';
const SORTS: { v: Sort; label: string }[] = [
  { v: 'az', label: 'A–Z' },
  { v: 'rating', label: 'Top rated' },
  { v: 'year', label: 'Newest' },
  { v: 'added', label: 'Recently added' },
];
const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
type Facet = 'person' | 'studio' | 'collection' | 'genre' | 'year';
const FACETS = ['person', 'studio', 'collection', 'genre', 'year'];

const rating = (i: Item) => i.ir ?? i.r ?? 0;

interface Indexed {
  it: Item;
  t: string;
  key: string;
  people: string[];
  hay: string;
}

export function Search() {
  const st = useStore();
  const { items, me, seen } = st;
  const route = useRoute();
  const facet = route[1] && FACETS.includes(route[1]) ? (route[1] as Facet) : null;
  const facetValue = facet ? decodeURIComponent(route[2] ?? '') : '';

  const [q, setQ] = useState(local.get('lastq', ''));
  const [kind, setKind] = useState<Kind>('All');
  const [sort, setSort] = useState<Sort>('az');
  const [minImdb, setMinImdb] = useState(0);
  const [fresh, setFresh] = useState(false); // RT critics 90%+
  const [hideWatched, setHideWatched] = useState(false);
  useEffect(() => {
    local.set('lastq', q);
  }, [q]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [facet, facetValue]);

  const index = useMemo<Indexed[]>(
    () =>
      (items ?? []).map((it) => {
        const people = [...(it.c ?? []), ...(it.d ?? [])];
        return { it, t: norm(it.t), key: sortKey(it.t), people, hay: norm([it.t, ...people, it.st ?? '', ...(it.col ?? []), ...it.g, it.y ?? ''].join(' ')) };
      }),
    [items],
  );

  // Directories for the "people / studios / collections" suggestions.
  const dirs = useMemo(() => {
    const people = new Map<string, number>();
    const studios = new Map<string, number>();
    const cols = new Map<string, number>();
    const genres = new Map<string, number>();
    for (const { it, people: ps } of index) {
      for (const p of new Set(ps)) people.set(p, (people.get(p) ?? 0) + 1);
      if (it.st) studios.set(it.st, (studios.get(it.st) ?? 0) + 1);
      for (const c of it.col ?? []) cols.set(c, (cols.get(c) ?? 0) + 1);
      for (const g of it.g) genres.set(g, (genres.get(g) ?? 0) + 1);
    }
    const toList = (m: Map<string, number>) => [...m.entries()].map(([name, n]) => ({ name, n }));
    return { people: toList(people), studios: toList(studios), cols: toList(cols), genres: toList(genres) };
  }, [index]);

  const nq = norm(q);
  const words = nq.split(' ').filter(Boolean);
  const matches = (name: string) => {
    const parts = norm(name).split(' ');
    return words.length > 0 && words.every((w) => parts.some((part) => part.startsWith(w)));
  };

  const passes = (it: Item) => {
    if (kind === 'Movies' && it.k !== 'm') return false;
    if (kind === 'Shows' && it.k !== 's') return false;
    if (kind === 'Kids' && !KIDS.test((it.cr ?? '').replace(/^\w+\//, ''))) return false;
    if (minImdb && rating(it) < minImdb) return false;
    if (fresh && (it.rc ?? 0) < 90) return false;
    if (hideWatched && isSeen({ me, seen }, it.id)) return false;
    return true;
  };

  const suggestions = useMemo(() => {
    if (nq.length < 2 || facet) return null;
    const top = (l: { name: string; n: number }[], max: number) => l.filter((x) => matches(x.name)).sort((a, b) => b.n - a.n).slice(0, max);
    const years = /^(19|20)\d\d$/.test(nq) ? [{ name: nq, n: index.filter((x) => String(x.it.y) === nq).length }].filter((y) => y.n) : [];
    return { people: top(dirs.people, 8), studios: top(dirs.studios, 4), cols: top(dirs.cols, 4), genres: top(dirs.genres, 3), years };
  }, [nq, dirs, facet, index]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => {
    let rows = index.filter((x) => passes(x.it));
    if (facet) {
      rows = rows.filter(({ it, people }) =>
        facet === 'person' ? people.includes(facetValue)
        : facet === 'studio' ? it.st === facetValue
        : facet === 'collection' ? (it.col ?? []).includes(facetValue)
        : facet === 'genre' ? it.g.includes(facetValue)
        : String(it.y) === facetValue,
      );
    } else if (nq) {
      return rows
        .map((x) => {
          let s = 0;
          if (x.t === nq) s = 100;
          else if (x.t.startsWith(nq) || x.key.startsWith(nq)) s = 80;
          else if (words.every((w) => x.t.includes(w))) s = 60;
          else if (x.people.some((p) => matches(p))) s = 40;
          else if (words.every((w) => x.hay.includes(w))) s = 20;
          return { x, s };
        })
        .filter((r) => r.s > 0)
        .sort((a, b) => b.s - a.s || rating(b.x.it) - rating(a.x.it))
        .map((r) => r.x.it);
    }
    const sorted = [...rows];
    if (sort === 'az') sorted.sort((a, b) => a.key.localeCompare(b.key));
    else if (sort === 'rating') sorted.sort((a, b) => rating(b.it) - rating(a.it));
    else if (sort === 'year') sorted.sort((a, b) => (b.it.y ?? 0) - (a.it.y ?? 0));
    else sorted.sort((a, b) => (b.it.a ?? '').localeCompare(a.it.a ?? ''));
    return sorted.map((x) => x.it);
  }, [index, nq, facet, facetValue, kind, sort, minImdb, fresh, hideWatched, me, seen]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!items) return <Loading />;

  const browsing = !nq && !facet;
  const sections = browsing && sort === 'az';
  const random = () => {
    const pool = list.length ? list : items;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) openTitle(pick.id);
  };
  const hasSuggestions = !!suggestions && (suggestions.people.length + suggestions.studios.length + suggestions.cols.length + suggestions.genres.length + suggestions.years.length > 0);

  return (
    <div className="page page--search">
      <div className="searchtop">
        {facet ? (
          <div className="facethead">
            <button className="qbar__back" onClick={() => history.back()} aria-label="Back">
              ←
            </button>
            <div>
              <small>{facet === 'person' ? 'Starring or directed by' : facet === 'studio' ? 'From the studio' : facet === 'collection' ? 'Collection' : facet === 'genre' ? 'Genre' : 'Released in'}</small>
              <h2>{facetValue}</h2>
            </div>
            <span className="facethead__n">{list.length}</span>
          </div>
        ) : (
          <div className="searchbar">
            <svg viewBox="0 0 24 24" width="20" height="20"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Titles, actors, directors, studios…" enterKeyHint="search" />
            {q ? (
              <button className="searchbar__x" onClick={() => setQ('')} aria-label="Clear">
                ✕
              </button>
            ) : null}
          </div>
        )}
        <div className="chips">
          {KINDS.map((k) => (
            <button key={k} className={`chip ${kind === k ? 'is-on' : ''}`} onClick={() => setKind(k)}>
              {k}
            </button>
          ))}
          <span className="chips__sep" />
          <button className={`chip chip--ghost ${minImdb === 7 ? 'is-on' : ''}`} onClick={() => setMinImdb(minImdb === 7 ? 0 : 7)}>
            ★ 7+
          </button>
          <button className={`chip chip--ghost ${minImdb === 8 ? 'is-on' : ''}`} onClick={() => setMinImdb(minImdb === 8 ? 0 : 8)}>
            ★ 8+
          </button>
          <button className={`chip chip--ghost ${fresh ? 'is-on' : ''}`} onClick={() => setFresh(!fresh)}>
            🍅 90%+
          </button>
          {(me && !me.noAccess) || seen.length ? (
            <button className={`chip chip--ghost ${hideWatched ? 'is-on' : ''}`} onClick={() => setHideWatched(!hideWatched)}>
              Unwatched
            </button>
          ) : null}
        </div>
        <div className="sortrow">
          {!nq ? (
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
              {SORTS.map((s) => (
                <option key={s.v} value={s.v}>
                  {s.label}
                </option>
              ))}
            </select>
          ) : null}
          <span className="muted small">{list.length.toLocaleString()} {nq ? 'results' : 'titles'}</span>
          <button className="randombtn" onClick={random}>
            🎲 Random
          </button>
        </div>
      </div>

      {hasSuggestions ? (
        <div className="facets">
          {suggestions!.people.map((p) => (
            <FacetChip key={'p' + p.name} icon="👤" name={p.name} sub={`${p.n} title${p.n > 1 ? 's' : ''}`} to={`search/person/${encodeURIComponent(p.name)}`} />
          ))}
          {suggestions!.studios.map((p) => (
            <FacetChip key={'s' + p.name} icon="🎬" name={p.name} sub={`studio · ${p.n}`} to={`search/studio/${encodeURIComponent(p.name)}`} />
          ))}
          {suggestions!.cols.map((p) => (
            <FacetChip key={'c' + p.name} icon="📚" name={p.name} sub={`collection · ${p.n}`} to={`search/collection/${encodeURIComponent(p.name)}`} />
          ))}
          {suggestions!.genres.map((p) => (
            <FacetChip key={'g' + p.name} icon="🏷️" name={p.name} sub={`genre · ${p.n}`} to={`search/genre/${encodeURIComponent(p.name)}`} />
          ))}
          {suggestions!.years.map((p) => (
            <FacetChip key={'y' + p.name} icon="📅" name={p.name} sub={`${p.n} titles`} to={`search/year/${p.name}`} />
          ))}
        </div>
      ) : null}

      {list.length ? (
        sections ? (
          <Sectioned items={list} />
        ) : (
          <div className="grid">
            {list.slice(0, 400).map((it) => (
              <Tile key={it.id} item={it} />
            ))}
          </div>
        )
      ) : (
        <div className="empty">
          <div className="empty__big">🍿</div>
          <h3>Not on MikeFlix… yet</h3>
          <p>{nq ? `Nothing matches “${q}”.` : 'Nothing matches those filters.'} Ask Mike to add it.</p>
          {nq ? (
            <button className="btn btn--primary" onClick={() => go(`requests/new/${encodeURIComponent(q.trim())}`)}>
              Request “{q.trim()}”
            </button>
          ) : null}
        </div>
      )}
      {nq && list.length ? (
        <button className="notfound" onClick={() => go(`requests/new/${encodeURIComponent(q.trim())}`)}>
          Not what you're after? <b>Request “{q.trim()}”</b>
        </button>
      ) : null}
    </div>
  );
}

function FacetChip({ icon, name, sub, to }: { icon: string; name: string; sub: string; to: string }) {
  return (
    <button className="facet" onClick={() => go(to)}>
      <span className="facet__icon">{icon}</span>
      <span>
        <b>{name}</b>
        <small>{sub}</small>
      </span>
    </button>
  );
}

const letterOf = (t: string) => {
  const c = sortKey(t).charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
};

/** A–Z grid with a scrubbable letter strip, like Plex. */
function Sectioned({ items }: { items: Item[] }) {
  const groups = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const it of items) {
      const l = letterOf(it.t);
      if (!m.has(l)) m.set(l, []);
      m.get(l)!.push(it);
    }
    return LETTERS.filter((l) => m.has(l)).map((l) => ({ l, items: m.get(l)! }));
  }, [items]);
  const present = new Set(groups.map((g) => g.l));
  const strip = useRef<HTMLDivElement>(null);
  const [bubble, setBubble] = useState<string | null>(null);
  const last = useRef('');

  const jump = (clientY: number) => {
    const el = strip.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const idx = Math.max(0, Math.min(LETTERS.length - 1, Math.floor(((clientY - r.top) / r.height) * LETTERS.length)));
    let l = LETTERS[idx];
    if (!present.has(l)) l = LETTERS.slice(idx).find((x) => present.has(x)) ?? [...LETTERS.slice(0, idx)].reverse().find((x) => present.has(x)) ?? l;
    setBubble(l);
    if (l !== last.current) {
      last.current = l;
      document.getElementById(`az-${l}`)?.scrollIntoView({ block: 'start' });
      if (navigator.vibrate) navigator.vibrate(5);
    }
  };

  return (
    <div className="az">
      {groups.map((g) => (
        <section key={g.l} id={`az-${g.l}`} className="az__sec">
          <h3 className="az__h">{g.l}</h3>
          <div className="grid">
            {g.items.map((it) => (
              <Tile key={it.id} item={it} />
            ))}
          </div>
        </section>
      ))}
      <div
        ref={strip}
        className="az__strip"
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          last.current = '';
          jump(e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.buttons || e.pointerType === 'touch') jump(e.clientY);
        }}
        onPointerUp={() => setTimeout(() => setBubble(null), 350)}
        onPointerCancel={() => setBubble(null)}
      >
        {LETTERS.map((l) => (
          <span key={l} className={present.has(l) ? '' : 'is-off'}>
            {l}
          </span>
        ))}
      </div>
      {bubble ? <div className="az__bubble">{bubble}</div> : null}
    </div>
  );
}
