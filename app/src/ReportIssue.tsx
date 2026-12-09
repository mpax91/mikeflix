import { useMemo, useState } from 'react';
import { api, type Detail } from './api';
import { ReportSheet } from './Detail';
import { useStore } from './store';
import { Poster, Sheet } from './ui';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** From the menu: pick a title (or an episode, or the app itself), then the
 * usual "What's wrong?" sheet. */
export function ReportIssue({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { items } = useStore();
  const [q, setQ] = useState('');
  const [show, setShow] = useState<Detail | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [target, setTarget] = useState<{ id: string; label: string; ep: boolean; show: boolean } | null>(null);

  const results = useMemo(() => {
    const n = norm(q);
    if (n.length < 2 || !items) return [];
    return items
      .filter((i) => norm(i.t).includes(n))
      .sort((a, b) => Number(!norm(b.t).startsWith(n)) - Number(!norm(a.t).startsWith(n)))
      .slice(0, 8);
  }, [q, items]);

  const reset = () => {
    setQ('');
    setShow(null);
    setSeason(null);
    setTarget(null);
  };
  const close = () => {
    reset();
    onClose();
  };
  const cur = show?.seasons.find((s) => s.n === season);

  return (
    <>
      <Sheet open={open && !target} onClose={close} tall>
        <div className="report rissue">
          {!show ? (
            <>
              <h3>Report an issue</h3>
              <p className="report__target">Bad quality, missing episodes, wrong audio… tell Mike what's up.</p>
              <input className="composer__input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Which movie or show?" />
              <div className="lookup">
                {results.map((it) => (
                  <button
                    key={it.id}
                    className="lookup__row"
                    onClick={async () => {
                      if (it.k === 'm') {
                        setTarget({ id: it.id, label: it.t, ep: false, show: false });
                        return;
                      }
                      setLoading(true);
                      try {
                        const d = await api.item(it.id);
                        setShow(d);
                        setSeason(d.seasons.find((s) => s.n > 0)?.n ?? d.seasons[0]?.n ?? null);
                      } finally {
                        setLoading(false);
                      }
                    }}
                  >
                    <Poster id={it.id} title={it.t} has={!!it.p} w={180} className="lookup__poster" />
                    <span>
                      <b>{it.t}</b>
                      <small>
                        {it.y ?? ''} · {it.k === 's' ? 'TV show' : 'Movie'}
                      </small>
                    </span>
                    <em>{it.k === 's' ? 'Pick ›' : 'Report'}</em>
                  </button>
                ))}
                {loading ? <div className="loading__reel loading__reel--sm" /> : null}
              </div>
              <button className="report__cat rissue__app" onClick={() => setTarget({ id: 'app', label: 'MikeFlix app', ep: false, show: false })}>
                <span>🐞</span>Something's wrong with the app itself, or an idea
              </button>
            </>
          ) : (
            <>
              <button className="link" onClick={() => setShow(null)}>
                ‹ Back
              </button>
              <h3>{show.t}</h3>
              <p className="report__target">The whole show, or one episode?</p>
              <button className="report__cat" onClick={() => setTarget({ id: show.id, label: show.t, ep: false, show: true })}>
                <span>📺</span>The whole show (missing episodes, wrong info…)
              </button>
              <div className="eps__tabs rissue__tabs">
                {show.seasons.map((s) => (
                  <button key={s.n} className={`chip ${season === s.n ? 'is-on' : ''}`} onClick={() => setSeason(s.n)}>
                    {s.n === 0 ? 'Specials' : `Season ${s.n}`}
                  </button>
                ))}
              </div>
              <div className="rissue__eps">
                {cur?.episodes.map((e) => (
                  <button key={e.id} className="lookup__row" onClick={() => setTarget({ id: e.id, label: `${show.t} · S${season}E${e.n} · ${e.t}`, ep: true, show: false })}>
                    <span className="ep__n">{e.n ?? '•'}</span>
                    <span>
                      <b>{e.t}</b>
                      <small>{e.min ? `${e.min} min` : ''}</small>
                    </span>
                    <em>Report</em>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </Sheet>
      <ReportSheet target={target} onClose={close} isEpisode={!!target?.ep} isShow={!!target?.show} />
    </>
  );
}
