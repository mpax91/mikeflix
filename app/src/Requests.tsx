import { useEffect, useMemo, useState } from 'react';
import { api, local, type Item, type LookupResult, type Req } from './api';
import { go, openTitle, toast, useRoute, useStore } from './store';
import { Poster, Sheet, useNameGate } from './ui';

const STATUS: Record<Req['status'], { label: string; cls: string }> = {
  requested: { label: 'Requested', cls: 'st--req' },
  working: { label: 'On it', cls: 'st--work' },
  added: { label: 'Arrived! 🎉', cls: 'st--added' },
  declined: { label: "Can't get it", cls: 'st--no' },
  removed: { label: 'Removed', cls: 'st--no' },
};

const norm = (s: string) => s.toLowerCase().replace(/^(the|a|an)\s+/, '').replace(/[^a-z0-9]+/g, '');

export function Requests() {
  const route = useRoute();
  const { name } = useStore();
  const [list, setList] = useState<Req[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [composer, setComposer] = useState<string | null>(route[1] === 'new' ? decodeURIComponent(route[2] ?? '') : null);
  const [ask, gate] = useNameGate();
  const mine = local.get<string[]>('myRequests', []);

  const refresh = () =>
    api
      .requests()
      .then(setList)
      .catch((e) => setErr((e as Error).message));
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    if (route[1] === 'new') setComposer(decodeURIComponent(route[2] ?? ''));
  }, [route.join('/')]); // eslint-disable-line react-hooks/exhaustive-deps

  const arrivedMine = (list ?? []).filter((r) => r.status === 'added' && mine.includes(r.id));

  const vote = (r: Req) =>
    ask(async (n) => {
      try {
        const u = await api.vote(r.id, n);
        setList((l) => (l ?? []).map((x) => (x.id === u.id ? u : x)));
        toast('+1 added');
      } catch (e) {
        toast((e as Error).message);
      }
    });

  return (
    <div className="page page--requests">
      <header className="pagehead">
        <h1>Wishlist</h1>
        <p>Can't find it on MikeFlix? Ask for it. It lands on Mike's to-do list, and shows up here when it's added.</p>
        <button className="btn btn--primary btn--lg btn--block" onClick={() => setComposer('')}>
          ＋ Request a movie or show
        </button>
      </header>

      {arrivedMine.length ? (
        <div className="arrived">
          <b>🎉 Your request{arrivedMine.length > 1 ? 's are' : ' is'} here!</b>
          {arrivedMine.map((r) => (
            <button key={r.id} onClick={() => r.addedItemId && openTitle(r.addedItemId)}>
              {r.title} →
            </button>
          ))}
        </div>
      ) : null}

      {err ? <p className="muted center">{err}</p> : null}
      {list === null && !err ? <div className="loading__reel loading__reel--sm" /> : null}
      {list && !list.length ? (
        <div className="empty">
          <div className="empty__big">📭</div>
          <p>No requests yet. Be the first!</p>
        </div>
      ) : null}

      <div className="reqs">
        {(list ?? []).map((r) => {
          const voted = r.by === name || r.voters.includes(name);
          return (
            <div key={r.id} className={`req ${r.status === 'added' ? 'req--added' : ''}`}>
              <Poster title={r.title} src={r.poster} className="req__poster" />
              <div className="req__body">
                <div className="req__top">
                  <b>
                    {r.title}
                    {r.year ? <span> ({r.year})</span> : null}
                  </b>
                  <span className={`st ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                </div>
                <small>
                  {r.by}
                  {r.voters.length ? ` + ${r.voters.join(', ')}` : ''} · {timeAgo(r.createdAt)}
                </small>
                {r.note ? <p className="req__note">“{r.note}”</p> : null}
                {r.statusNote ? <p className="req__reply">Mike: {r.statusNote}</p> : null}
                <div className="req__actions">
                  {r.status === 'added' && r.addedItemId ? (
                    <button className="btn btn--sm btn--primary" onClick={() => openTitle(r.addedItemId!)}>
                      ▶ Watch now
                    </button>
                  ) : r.status !== 'declined' ? (
                    <button className={`btn btn--sm ${voted ? 'btn--on' : ''}`} disabled={voted} onClick={() => vote(r)}>
                      {voted ? '✓' : '👍 Me too'} · {r.votes}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Composer
        initial={composer}
        onClose={() => {
          setComposer(null);
          if (route[1] === 'new') go('requests');
        }}
        onDone={(r) => {
          local.set('myRequests', [...mine, r.id]);
          setList((l) => [r, ...(l ?? []).filter((x) => x.id !== r.id)]);
          refresh();
        }}
        ask={ask}
      />
      {gate}
    </div>
  );
}

function Composer({ initial, onClose, onDone, ask }: { initial: string | null; onClose: () => void; onDone: (r: Req) => void; ask: (fn: (n: string) => void) => void }) {
  const { items, config } = useStore();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<LookupResult[]>([]);
  const [picked, setPicked] = useState<LookupResult | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Req | null>(null);

  useEffect(() => {
    if (initial === null) return;
    setQ(initial);
    setPicked(null);
    setNote('');
    setDone(null);
  }, [initial]);

  useEffect(() => {
    if (!config.tmdb || q.trim().length < 2 || picked) return setResults([]);
    const t = setTimeout(() => api.lookup(q.trim()).then((r) => setResults(r.results)).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [q, config.tmdb, picked]);

  // Already have it? Say so before anyone requests it.
  const owned = useMemo(() => {
    const target = norm(picked?.title ?? q);
    if (target.length < 2 || !items) return [] as Item[];
    return items.filter((it) => norm(it.t) === target || (target.length >= 4 && norm(it.t).startsWith(target))).slice(0, 3);
  }, [q, picked, items]);
  const inLibrary = (r: LookupResult) => items?.find((it) => norm(it.t) === norm(r.title) && (!r.year || !it.y || Math.abs(it.y - r.year) <= 1));

  const submit = () =>
    ask(async (name) => {
      setBusy(true);
      try {
        const body = picked
          ? { title: picked.title, year: picked.year, type: picked.type, tmdbId: picked.tmdbId, poster: picked.poster, overview: picked.overview, note, name }
          : { title: q.trim(), note, name, type: 'unknown' };
        const r = await api.request(body);
        setDone(r);
        onDone(r);
      } catch (e) {
        toast((e as Error).message);
      } finally {
        setBusy(false);
      }
    });

  return (
    <Sheet open={initial !== null} onClose={onClose} tall>
      <div className="composer">
        {done ? (
          <div className="composer__done">
            <div className="empty__big">{done.merged ? '👍' : '📬'}</div>
            <h3>{done.merged ? 'Someone beat you to it!' : 'Request sent!'}</h3>
            <p>{done.merged ? `${done.title} was already on the list. Your +1 bumps it up.` : `${done.title} is on Mike's to-do list. Check back here, it'll say “Arrived” when it's ready.`}</p>
            <button className="btn btn--primary btn--block" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <>
            <h3>What do you want to watch?</h3>
            {picked ? (
              <div className="picked">
                <Poster title={picked.title} src={picked.poster} className="picked__poster" />
                <div>
                  <b>{picked.title}</b>
                  <small>
                    {picked.year ?? ''} · {picked.type === 'show' ? 'TV show' : 'Movie'}
                  </small>
                  <p>{picked.overview}</p>
                  <button className="link" onClick={() => setPicked(null)}>
                    Change
                  </button>
                </div>
              </div>
            ) : (
              <input className="composer__input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title of a movie or show" />
            )}

            {owned.length && !picked ? (
              <div className="owned">
                <b>Good news, this might already be here:</b>
                {owned.map((it) => (
                  <button key={it.id} onClick={() => { onClose(); setTimeout(() => openTitle(it.id), 250); }}>
                    <Poster id={it.id} title={it.t} has={!!it.p} w={180} />
                    <span>
                      {it.t} {it.y ? `(${it.y})` : ''}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            {!picked && results.length ? (
              <div className="lookup">
                {results.map((r) => {
                  const have = inLibrary(r);
                  return (
                    <button key={`${r.type}${r.tmdbId}`} className="lookup__row" onClick={() => (have ? (onClose(), setTimeout(() => openTitle(have.id), 250)) : setPicked(r))}>
                      <Poster title={r.title} src={r.poster} className="lookup__poster" />
                      <span>
                        <b>{r.title}</b>
                        <small>
                          {r.year ?? '—'} · {r.type === 'show' ? 'TV' : 'Movie'}
                        </small>
                      </span>
                      {have ? <em className="lookup__have">On MikeFlix</em> : <em>Request</em>}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {(picked || (!config.tmdb && q.trim())) ? (
              <>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Any notes? (e.g. “season 2 please”, “the 1990 version”)" rows={2} maxLength={400} />
                <button className="btn btn--primary btn--block btn--lg" disabled={busy} onClick={submit}>
                  {busy ? 'Sending…' : '📬 Send request'}
                </button>
              </>
            ) : config.tmdb && q.trim().length >= 2 && !results.length ? (
              <button className="link" onClick={() => setPicked({ tmdbId: 0, type: 'movie', title: q.trim(), year: null, poster: null, overview: '' })}>
                Can't find it in the list? Request “{q.trim()}” anyway
              </button>
            ) : null}
          </>
        )}
      </div>
    </Sheet>
  );
}

function timeAgo(iso: string): string {
  const d = (Date.now() - Date.parse(iso)) / 1000;
  if (d < 3600) return `${Math.max(1, Math.round(d / 60))}m ago`;
  if (d < 86400) return `${Math.round(d / 3600)}h ago`;
  if (d < 86400 * 30) return `${Math.round(d / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}
