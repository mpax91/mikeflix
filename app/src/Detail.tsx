import { useEffect, useState } from 'react';
import { api, local, plexLink, thumb, type Detail as D, type Episode } from './api';
import { startSignIn } from './plexauth';
import { closeTitle, go, toast, toggleList, useOpenTitle, useStore } from './store';
import { Poster, Sheet, fmtMin, useNameGate } from './ui';

export function DetailSheet() {
  const id = useOpenTitle();
  return (
    <Sheet open={!!id} onClose={closeTitle} tall>
      {id ? <DetailBody key={id} id={id} /> : null}
    </Sheet>
  );
}

function DetailBody({ id }: { id: string }) {
  const { byId, list, config, me, plex } = useStore();
  const [pitch, setPitch] = useState(false);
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
              {me?.watched[id] === 1 ? <span className="badge badge--seen">✓ Watched</span> : me?.watched[id] ? <span className="badge badge--seen">{Math.round(me.watched[id] * 100)}% watched</span> : null}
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
        <a className="btn" href={plexLink(config.machineId, id)} target="_blank" rel="noreferrer">
          ▶ Play
        </a>
      </div>
      <WatchlistPitch open={pitch} onClose={() => setPitch(false)} id={id} title={title} />
      <button className="reportchip" onClick={() => setReport({ id, label: title })}>
        ⚑ Report a problem{k === 's' ? ' (quality, missing episodes…)' : ' (quality, audio, subtitles…)'}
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
            <a className="btn btn--sm btn--primary" href={href} target="_blank" rel="noreferrer">
              ▶ Play
            </a>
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

export function ReportSheet({ target, onClose, isEpisode, isShow }: { target: { id: string; label: string } | null; onClose: () => void; isEpisode: boolean; isShow: boolean }) {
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
            {CATS.filter((c) => (!c.ep || isEpisode) && (!c.show || isShow)).map((c) => (
              <button key={c.id} className={`report__cat ${cat === c.id ? 'is-on' : ''}`} onClick={() => setCat(c.id)}>
                <span>{c.icon}</span>
                {c.label}
              </button>
            ))}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={cat === 'missing' ? 'Which ones? (e.g. “season 4”, “S2 episodes 5–8”)' : 'Anything else? (optional, e.g. “starts at the wrong spot”, “Spanish audio”)'} maxLength={600} rows={3} />
          <button className="btn btn--primary btn--block" disabled={!cat || busy} onClick={send}>
            {busy ? 'Sending…' : 'Send to Mike'}
          </button>
        </div>
      </Sheet>
      {gate}
    </>
  );
}
