import { useEffect, useState } from 'react';
import { api, local, type ManageAccess, type ManageReport, type Req } from './api';
import { openTitle, toast } from './store';

/** Mike's view: #/manage. Needs the ADMIN_KEY once per phone. */
export function Manage() {
  const [key, setKey] = useState(local.get('adminKey', ''));
  const [input, setInput] = useState('');
  const [data, setData] = useState<{ requests: Req[]; reports: ManageReport[]; access: ManageAccess[] } | null>(null);
  const [tab, setTab] = useState<'requests' | 'reports' | 'access'>('requests');
  const [err, setErr] = useState<string | null>(null);

  const load = (k = key) =>
    api
      .manage(k)
      .then((d) => {
        setData(d);
        setErr(null);
      })
      .catch((e) => setErr((e as Error).message));
  useEffect(() => {
    if (key) load();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!key || err === 'nope')
    return (
      <div className="page page--manage">
        <form
          className="namegate"
          onSubmit={(e) => {
            e.preventDefault();
            local.set('adminKey', input.trim());
            setKey(input.trim());
            setErr(null);
          }}
        >
          <div className="namegate__wave">🔐</div>
          <h3>Manage</h3>
          <p>{err === 'nope' ? "That key didn't work." : 'Enter your admin key.'}</p>
          <input type="password" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Admin key" />
          <button className="btn btn--primary btn--block">Unlock</button>
        </form>
      </div>
    );

  const setReq = async (r: Req, status: string) => {
    const note = status === 'declined' ? (prompt('Short note for them? (optional)') ?? '') : undefined;
    await api.setRequest(key, r.id, status, note);
    load();
  };
  const setRep = async (r: ManageReport, status: string) => {
    await api.setReport(key, r.id, status);
    load();
  };
  const openReq = data?.requests.filter((r) => r.status === 'requested' || r.status === 'working').length ?? 0;
  const openRep = data?.reports.filter((r) => r.status === 'open').length ?? 0;
  const openAcc = data?.access.filter((r) => r.status === 'open').length ?? 0;

  return (
    <div className="page page--manage">
      <header className="pagehead">
        <h1>Manage</h1>
        <div className="chips">
          <button className={`chip ${tab === 'requests' ? 'is-on' : ''}`} onClick={() => setTab('requests')}>
            Requests · {openReq}
          </button>
          <button className={`chip ${tab === 'reports' ? 'is-on' : ''}`} onClick={() => setTab('reports')}>
            Problems · {openRep}
          </button>
          <button className={`chip ${tab === 'access' ? 'is-on' : ''}`} onClick={() => setTab('access')}>
            Access · {openAcc}
          </button>
          <button
            className="chip chip--ghost"
            onClick={async () => {
              let cursor = '';
              let stored = 0;
              let checked = 0;
              for (;;) {
                const r = await api.warm(key, cursor);
                stored += r.stored;
                checked += r.checked;
                toast(`Posters: ${checked} titles checked, ${stored} new`);
                if (!r.next) break;
                cursor = r.next;
              }
              toast(`All posters stored (${stored} new)`);
            }}
          >
            🖼 Load all posters
          </button>
          <button
            className="chip chip--ghost"
            onClick={async () => {
              const r = await api.checkArrivals(key);
              toast(`${r.added} marked as arrived`);
              load();
            }}
          >
            ↻ Check arrivals
          </button>
        </div>
      </header>
      {err ? <p className="muted">{err}</p> : null}
      {tab === 'access'
        ? data?.access.map((r) => (
            <div key={r.id} className={`mrow ${r.status !== 'open' ? 'is-done' : ''}`}>
              <div>
                <b>{r.name}</b>
                <small>
                  {r.plex_user} {r.verified ? '✓ verified' : ''} · {new Date(r.created_at).toLocaleDateString()} · <i>{r.status}</i>
                </small>
                {r.note ? <p>“{r.note}”</p> : null}
              </div>
              <div className="mrow__btns">
                <button className="btn btn--sm" onClick={async () => { await api.setAccess(key, r.id, 'shared'); load(); }}>Shared</button>
                <button className="btn btn--sm" onClick={async () => { await api.setAccess(key, r.id, 'declined'); load(); }}>Decline</button>
              </div>
            </div>
          ))
        : tab === 'requests'
        ? data?.requests.map((r) => (
            <div key={r.id} className={`mrow ${['added', 'declined', 'removed'].includes(r.status) ? 'is-done' : ''}`}>
              <div>
                <b>
                  {r.title} {r.year ? `(${r.year})` : ''}
                </b>
                <small>
                  {r.type} · {r.by}
                  {r.voters.length ? ` +${r.voters.length}` : ''} · {new Date(r.createdAt).toLocaleDateString()} · <i>{r.status}</i>
                </small>
                {r.note ? <p>“{r.note}”</p> : null}
              </div>
              <div className="mrow__btns">
                <button className="btn btn--sm" onClick={() => setReq(r, 'working')}>On it</button>
                <button className="btn btn--sm" onClick={() => setReq(r, 'added')}>Added</button>
                <button className="btn btn--sm" onClick={() => setReq(r, 'declined')}>Decline</button>
                <button className="btn btn--sm btn--ghost" onClick={() => setReq(r, 'removed')}>Remove</button>
              </div>
            </div>
          ))
        : data?.reports.map((r) => (
            <div key={r.id} className={`mrow ${r.status !== 'open' ? 'is-done' : ''}`}>
              <div>
                <b>{r.label}</b>
                <small>
                  {r.category} · {r.by} · {new Date(r.createdAt).toLocaleDateString()} · <i>{r.status}</i>
                </small>
                {r.note ? <p>“{r.note}”</p> : null}
              </div>
              <div className="mrow__btns">
                <button className="btn btn--sm" onClick={() => openTitle(r.itemId)}>View</button>
                <button className="btn btn--sm" onClick={() => setRep(r, 'fixed')}>Fixed</button>
                <button className="btn btn--sm" onClick={() => setRep(r, 'wont_fix')}>Won't fix</button>
              </div>
            </div>
          ))}
    </div>
  );
}
