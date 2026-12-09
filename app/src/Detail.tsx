import { useEffect, useMemo, useState } from 'react';
import { api, local, plexLink, thumb, type Detail as D, type Episode, type Item } from './api';
import { minAge } from './Kids';
import { startSignIn } from './plexauth';
import { closeTitle, go, isSeen, play, toast, toggleList, toggleSeen, useOpenTitle, useStore } from './store';
import { Poster, Sheet, Tile, fmtMin, useNameGate } from './ui';

export function DetailSheet() {
  const id = useOpenTitle();
  // Opening a "More Like This" title swaps the sheet's content: start at the top.
  useEffect(() => {
    document.querySelector('.sheet__panel')?.scrollTo(0, 0);
  }, [id]);
  return (
    <Sheet open={!!id} onClose={closeTitle} tall>
      {id ? <DetailBody key={id} id={id} /> : null}
    </Sheet>
  );
}

function DetailBody({ id }: { id: string }) {
  const { byId, list, config, me, plex } = useStore();
  const [pitch, setPitch] = useState(false);
  const seenIt = isSeen(useStore(), id);
  const base = byId.get(id);
  const [d, setD] = useState<D | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  const [openEp, setOpenEp] = useState<string | null>(null);
  const [report, setReport] = useState<{ id: string; label: string } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    api
      .item(id)
      .then((x) => {
        setD(x);
        const first = x.seasons.find((s) => s.n > 0) ?? x.seasons[0];
        setSeason(first?.n ?? null);
      })
      .catch(() => setMissing(true));
  }, [id]);

  if (missing && !base)
    return (
      <div className="empty">
        <div className="empty__big">🫥</div>
        <h3>Can't find that one</h3>
        <button className="btn" onClick={closeTitle}>Close</button>
      </div>
    );

  const title = d?.t ?? base?.t ?? '';
  const k = d?.k ?? base?.k;
  const genres = d?.g ?? base?.g ?? [];
  const r = d?.r ?? base?.r;
  const cr = (d?.cr ?? base?.cr ?? '')?.replace(/^\w+\//, '');
  const year = d?.y ?? base?.y;
  const saved = list.includes(id);
  const cur = d?.seasons.find((s) => s.n === season);

  return (
    <div className="detail">
      <div className="detail__top">
        <Poster id={id} title={title} has={base ? !!base.p : true} w={360} className="detail__backdrop" />
        <div className="detail__fade" />
        <button className="detail__close" onClick={closeTitle} aria-label="Close">
          ✕
        </button>
        <div className="detail__head">
          <Poster id={id} title={title} has={base ? !!base.p : true} w={360} className="detail__poster" />
          <div>
            <h2>{title}</h2>
            <div className="detail__meta">
              {year ? <span>{year}</span> : null}
              {k === 'm' && (d?.min ?? base?.min) ? <span>{fmtMin(d?.min ?? base!.min)}</span> : null}
              {k === 's' && d ? <span>{d.seasons.filter((s) => s.n > 0).length || d.seasons.length} seasons</span> : null}
              {cr ? <span className="pill">{cr}</span> : null}
            </div>
            <div className="badges">
              {d?.ir ?? base?.ir ? <span className="badge badge--imdb">IMDb {(d?.ir ?? base?.ir)!.toFixed(1)}</span> : r ? <span className="star">★ {r.toFixed(1)}</span> : null}
              {d?.rc ?? base?.rc ? <span className="badge">🍅 {d?.rc ?? base?.rc}%</span> : null}
              {d?.ra ?? base?.ra ? <span className="badge">🍿 {d?.ra ?? base?.ra}%</span> : null}
              {seenIt ? <span className="badge badge--seen">✓ Watched</span> : me?.watched[id] ? <span className="badge badge--seen">{Math.round(me.watched[id] * 100)}% watched</span> : null}
            </div>
          </div>
        </div>
      </div>

      <div className="detail__actions">
        <button
          className={`btn ${saved ? 'btn--on' : 'btn--primary'}`}
          onClick={() => {
            if (plex || saved) toggleList(id);
            else setPitch(true);
          }}
        >
          {saved ? (plex ? '✓ On your Watchlist' : '✓ Saved') : '＋ Add to Watchlist'}
        </button>
        <button className="btn" onClick={() => play(plexLink(config.machineId, id))}>
          ▶ Play
        </button>
        <button className={`btn btn--icon ${seenIt ? 'btn--seen' : ''}`} onClick={() => toggleSeen(id)} aria-label={seenIt ? 'Seen it (tap to undo)' : 'Mark as seen'} title="Seen it">
          {seenIt ? '✓' : '👁'}
          <small>{seenIt ? 'Seen' : 'Seen it'}</small>
        </button>
      </div>
      <WatchlistPitch open={pitch} onClose={() => setPitch(false)} id={id} title={title} />
      <button className="reportchip" onClick={() => setReport({ id, label: title })}>
        <span className="reportchip__flag">⚑</span> Report a problem
        <small>{k === 's' ? 'quality, missing episodes…' : 'quality, audio, subtitles…'}</small>
      </button>

      {genres.length ? (
        <div className="detail__genres">
          {genres.map((g) => (
            <button key={g} onClick={() => go(`search/genre/${encodeURIComponent(g)}`)}>
              {g}
            </button>
          ))}
        </div>
      ) : null}
      <p className="detail__summary">{d?.summary ?? base?.s}</p>
      {d ? <Credits d={d} /> : null}

      {k === 's' && d ? (
        <div className="eps">
          <div className="eps__tabs">
            {d.seasons.map((s) => (
              <button key={s.n} className={`chip ${season === s.n ? 'is-on' : ''}`} onClick={() => setSeason(s.n)}>
                {s.n === 0 ? 'Specials' : `Season ${s.n}`}
              </button>
            ))}
          </div>
          {cur?.episodes.map((e) => (
            <EpisodeRow
              key={e.id}
              e={e}
              open={openEp === e.id}
              onToggle={() => setOpenEp(openEp === e.id ? null : e.id)}
              onReport={() => setReport({ id: e.id, label: `${title} · S${season}E${e.n} · ${e.t}` })}
              href={plexLink(config.machineId, e.id)}
            />
          ))}
        </div>
      ) : null}

      {base ? <MoreLikeThis base={base} /> : null}

      <button className="reportlink" onClick={() => setReport({ id, label: title })}>
        ⚑ Something wrong with {k === 's' ? 'this show, or an episode missing' : 'this movie'}?
      </button>

      <ReportSheet target={report} onClose={() => setReport(null)} isEpisode={!!report && report.id !== id} isShow={k === 's' && !!report && report.id === id} />
    </div>
  );
}

/** Shown when someone not signed in taps "Add to Watchlist": a gentle
 * pitch for signing in with Plex, with a no-account fallback. */
function WatchlistPitch({ open, onClose, id, title }: { open: boolean; onClose: () => void; id: string; title: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="pitch">
        <div className="pitch__icon">＋</div>
        <h3>Save “{title}” to your Plex Watchlist</h3>
        <p>Sign in with Plex and it shows up in your Watchlist everywhere: on your TV, your phone, any Plex app. You also get:</p>
        <ul>
          <li>✓ Checkmarks on everything you've already watched</li>
          <li>▶ A Continue Watching row that picks up where you left off</li>
          <li>🎲 Movie Night picks that skip what you've seen</li>
        </ul>
        <button
          className="btn btn--plex btn--block btn--lg"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            local.set('pendingWatchlist', id);
            try {
              await startSignIn();
            } catch (e) {
              toast((e as Error).message);
              setBusy(false);
            }
          }}
        >
          {busy ? 'Opening Plex…' : 'Sign in with Plex'}
        </button>
        <button
          className="btn btn--ghost btn--block"
          onClick={() => {
            toggleList(id);
            onClose();
          }}
        >
          Just save it on this phone
        </button>
        <small className="dfine">Free, takes a few seconds. Your watch history stays private.</small>
      </div>
    </Sheet>
  );
}

/** Similar titles: shared people and collections count most, then genres,
 * studio and era. Kid-rated titles only suggest other kid-rated titles. */
function MoreLikeThis({ base }: { base: Item }) {
  const st = useStore();
  const { items, me, seen } = st;
  const list = useMemo(() => {
    if (!items) return [];
    const people = new Set([...(base.c ?? []).slice(0, 6), ...(base.d ?? [])]);
    const cols = new Set(base.col ?? []);
    const genres = new Set(base.g);
    const baseAge = minAge(base);
    const kidOnly = baseAge != null && baseAge < 13;
    const scored: { i: Item; score: number }[] = [];
    for (const i of items) {
      if (i.id === base.id || isSeen({ me, seen }, i.id)) continue;
      if (kidOnly && (minAge(i) ?? 99) > Math.max(baseAge!, 7)) continue;
      const sharedPeople = [...(i.c ?? []).slice(0, 8), ...(i.d ?? [])].filter((p) => people.has(p)).length;
      const sharedDirector = (i.d ?? []).some((d) => (base.d ?? []).includes(d));
      const sharedGenres = i.g.filter((g) => genres.has(g)).length;
      const sharedCols = (i.col ?? []).filter((c) => cols.has(c)).length;
      const overlap = sharedGenres / Math.max(1, genres.size);
      // Same actor in a totally different kind of film isn't "like this".
      if (!sharedCols && !sharedDirector && overlap < 0.5) continue;
      // Grown-up titles shouldn't suggest kids' movies (and vice versa).
      const itemKid = (minAge(i) ?? 99) < 13 && i.g.some((g) => /^(animation|family|kids)$/i.test(g));
      const baseKid = kidOnly && base.g.some((g) => /^(animation|family|kids)$/i.test(g));
      if (itemKid !== baseKid && !sharedCols) continue;
      const score =
        sharedCols * 6 +
        sharedPeople * 3 +
        overlap * 4 +
        (sharedDirector ? 2 : 0) +
        (i.st && i.st === base.st ? 1 : 0) +
        (i.k === base.k ? 1.5 : 0) +
        (base.y && i.y && Math.abs(base.y - i.y) <= 10 ? 0.7 : 0) +
        (i.ir ?? i.r ?? 5) / 5;
      scored.push({ i, score });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, 12).map((x) => x.i);
  }, [items, base, me, seen]);
  if (list.length < 3) return null;
  return (
    <section className="morelike">
      <h3>More Like This</h3>
      <div className="grid">
        {list.map((it) => (
          <Tile key={it.id} item={it} />
        ))}
      </div>
    </section>
  );
}

const person = (n: string) => go(`search/person/${encodeURIComponent(n)}`);

function Credits({ d }: { d: D }) {
  return (
    <div className="credits">
      {d.cast.length ? (
        <div className="cast">
          {d.cast.slice(0, 15).map((c) => (
            <button key={c.n} className="cast__p" onClick={() => person(c.n)}>
              <span className="cast__av">{c.n
                .split(' ')
                .map((x) => x[0])
                .slice(0, 2)
                .join('')}</span>
              <b>{c.n}</b>
              {c.r ? <small>{c.r}</small> : null}
            </button>
          ))}
        </div>
      ) : null}
      <dl className="crew">
        {d.directors.length ? (
          <>
            <dt>{d.directors.length > 1 ? 'Directors' : 'Director'}</dt>
            <dd>
              {d.directors.map((n, i) => (
                <span key={n}>
                  {i ? ', ' : ''}
                  <button onClick={() => person(n)}>{n}</button>
                </span>
              ))}
            </dd>
          </>
        ) : null}
        {d.writers.length ? (
          <>
            <dt>Written by</dt>
            <dd>{d.writers.join(', ')}</dd>
          </>
        ) : null}
        {d.st ? (
          <>
            <dt>Studio</dt>
            <dd>
              <button onClick={() => go(`search/studio/${encodeURIComponent(d.st!)}`)}>{d.st}</button>
            </dd>
          </>
        ) : null}
        {d.collections.length ? (
          <>
            <dt>Collection</dt>
            <dd>
              {d.collections.map((n, i) => (
                <span key={n}>
                  {i ? ', ' : ''}
                  <button onClick={() => go(`search/collection/${encodeURIComponent(n)}`)}>{n}</button>
                </span>
              ))}
            </dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}

function EpisodeRow({ e, open, onToggle, onReport, href }: { e: Episode; open: boolean; onToggle: () => void; onReport: () => void; href: string }) {
  return (
    <div className={`ep ${open ? 'is-open' : ''}`}>
      <button className="ep__main" onClick={onToggle}>
        <span className="ep__n">{e.n ?? '•'}</span>
        <span className="ep__t">
          {e.t}
          <small>{e.min ? `${e.min} min` : ''}</small>
        </span>
        <span className="ep__chev">{open ? '−' : '+'}</span>
      </button>
      {open ? (
        <div className="ep__more">
          {e.p ? <img src={thumb(e.id, 360)} alt="" loading="lazy" className="ep__still" onError={(ev) => ((ev.target as HTMLImageElement).style.display = 'none')} /> : null}
          {e.s ? <p>{e.s}</p> : null}
          <div className="ep__btns">
            <button className="btn btn--sm btn--primary" onClick={() => play(href)}>
              ▶ Play
            </button>
            <button className="btn btn--sm" onClick={onReport}>
              ⚑ Report a problem
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const CATS: { id: string; icon: string; label: string; ep?: boolean; show?: boolean }[] = [
  { id: 'missing', icon: '🕳️', label: 'Missing episodes or seasons', show: true },
  { id: 'wrong_episode', icon: '🔀', label: "Wrong episode / doesn't match", ep: true },
  { id: 'quality', icon: '📺', label: 'Video quality is bad' },
  { id: 'audio_sync', icon: '👄', label: 'Audio out of sync' },
  { id: 'audio', icon: '🔇', label: 'Audio missing or wrong language' },
  { id: 'subtitles', icon: '💬', label: 'Subtitles missing or wrong' },
  { id: 'wont_play', icon: '⏳', label: "Won't play / keeps buffering" },
  { id: 'wrong_info', icon: '🏷️', label: 'Wrong title, poster or info' },
  { id: 'other', icon: '🤷', label: 'Something else' },
];

const APP_CATS = [
  { id: 'app', icon: '🐞', label: "Something in the app isn't working" },
  { id: 'idea', icon: '💡', label: 'Idea or suggestion' },
];

export function ReportSheet({ target, onClose, isEpisode, isShow }: { target: { id: string; label: string } | null; onClose: () => void; isEpisode: boolean; isShow: boolean }) {
  const isApp = target?.id === 'app';
  const [cat, setCat] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [ask, gate] = useNameGate();
  useEffect(() => {
    setCat(null);
    setNote('');
  }, [target?.id]);

  const send = () =>
    ask(async (name) => {
      if (!target || !cat) return;
      setBusy(true);
      try {
        await api.report({ itemId: target.id, category: cat, note, name });
        toast('Thanks! Mike got the report 🛠️');
        onClose();
      } catch (e) {
        toast((e as Error).message);
      } finally {
        setBusy(false);
      }
    });

  return (
    <>
      <Sheet open={!!target} onClose={onClose}>
        <div className="report">
          <h3>What's wrong?</h3>
          <p className="report__target">{target?.label}</p>
          <div className="report__cats">
            {(isApp ? APP_CATS : CATS.filter((c) => (!c.ep || isEpisode) && (!c.show || isShow))).map((c) => (
              <button key={c.id} className={`report__cat ${cat === c.id ? 'is-on' : ''}`} onClick={() => setCat(c.id)}>
                <span>{c.icon}</span>
                {c.label}
              </button>
            ))}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={cat === 'missing' ? 'Which ones? (e.g. “season 4”, “S2 episodes 5–8”)' : isApp ? 'What happened, or what would make MikeFlix better?' : 'Anything else? (optional, e.g. “starts at the wrong spot”, “Spanish audio”)'} maxLength={600} rows={3} />
          <button className="btn btn--primary btn--block" disabled={!cat || busy} onClick={send}>
            {busy ? 'Sending…' : 'Send to Mike'}
          </button>
        </div>
      </Sheet>
      {gate}
    </>
  );
}
