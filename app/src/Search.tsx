import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item } from './api';
import { local } from './api';
import { Loading } from './Home';
import { go, useStore } from './store';
import { Tile } from './ui';

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const KIDS = /^(G|PG|TV-Y|TV-Y7|TV-Y7-FV|TV-G|TV-PG)$/i;
const FILTERS = ['All', 'Movies', 'Shows', 'Kids'] as const;

function rank(it: Item, q: string, words: string[], hay: string): number {
  const t = norm(it.t);
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  if (t.split(' ').some((w) => w.startsWith(q))) return 60;
  if (words.every((w) => t.includes(w))) return 50;
  if (words.every((w) => hay.includes(w))) return 20;
  return 0;
}

export function Search() {
  const { items } = useStore();
  const [q, setQ] = useState(local.get('lastq', ''));
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [genre, setGenre] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => local.set('lastq', q), [q]);

  const index = useMemo(() => (items ?? []).map((it) => ({ it, hay: norm(`${it.t} ${it.g.join(' ')} ${it.st ?? ''} ${it.y ?? ''}`) })), [items]);
  const genres = useMemo(() => {
    const c = new Map<string, number>();
    for (const it of items ?? []) for (const g of it.g) c.set(g, (c.get(g) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([g]) => g);
  }, [items]);

  const results = useMemo(() => {
    const nq = norm(q);
    const words = nq.split(' ').filter(Boolean);
    let list = index.filter(({ it }) => {
      if (filter === 'Movies' && it.k !== 'm') return false;
      if (filter === 'Shows' && it.k !== 's') return false;
      if (filter === 'Kids' && !KIDS.test((it.cr ?? '').replace(/^\w+\//, ''))) return false;
      if (genre && !it.g.includes(genre)) return false;
      return true;
    });
    if (!nq) {
      if (!genre && filter === 'All') return [];
      return list.map((x) => x.it).sort((a, b) => (b.r ?? 0) - (a.r ?? 0)).slice(0, 120);
    }
    return list
      .map((x) => ({ it: x.it, s: rank(x.it, nq, words, x.hay) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || (b.it.r ?? 0) - (a.it.r ?? 0))
      .slice(0, 120)
      .map((x) => x.it);
  }, [index, q, filter, genre]);

  if (!items) return <Loading />;
  const browsing = !q.trim() && !genre && filter === 'All';

  return (
    <div className="page page--search">
      <div className="searchbar">
        <svg viewBox="0 0 24 24" width="20" height="20"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${items.length.toLocaleString()} titles`} enterKeyHint="search" />
        {q ? (
          <button className="searchbar__x" onClick={() => setQ('')} aria-label="Clear">
            ✕
          </button>
        ) : null}
      </div>
      <div className="chips">
        {FILTERS.map((f) => (
          <button key={f} className={`chip ${filter === f ? 'is-on' : ''}`} onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
        <span className="chips__sep" />
        {genres.map((g) => (
          <button key={g} className={`chip chip--ghost ${genre === g ? 'is-on' : ''}`} onClick={() => setGenre(genre === g ? null : g)}>
            {g}
          </button>
        ))}
      </div>

      {browsing ? (
        <div className="empty empty--browse">
          <div className="empty__big">🔎</div>
          <p>Type a title, a genre or a year, or tap a chip to browse.</p>
        </div>
      ) : results.length ? (
        <>
          <div className="grid">
            {results.map((it) => (
              <Tile key={it.id} item={it} />
            ))}
          </div>
          {q.trim() ? (
            <button className="notfound" onClick={() => go(`requests/new/${encodeURIComponent(q.trim())}`)}>
              Not what you're after? <b>Request “{q.trim()}”</b>
            </button>
          ) : null}
        </>
      ) : (
        <div className="empty">
          <div className="empty__big">🍿</div>
          <h3>Not on the server… yet</h3>
          <p>Nothing matches “{q}”. Ask Mike to add it.</p>
          <button className="btn btn--primary" onClick={() => go(`requests/new/${encodeURIComponent(q.trim())}`)}>
            Request “{q.trim() || 'something'}”
          </button>
        </div>
      )}
    </div>
  );
}
