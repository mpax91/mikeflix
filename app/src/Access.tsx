import { useEffect, useState } from 'react';
import { api, local } from './api';
import { setAccessSheet, setName, toast, useStore } from './store';
import { Sheet } from './ui';

/** "Do you have access?" before the first Play, and the request-access form. */
export function AccessSheet() {
  const { access, name, plex } = useStore();
  const [mode, setMode] = useState<'gate' | 'form' | 'done'>('gate');
  const [nm, setNm] = useState(name);
  const [user, setUser] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (access) {
      setMode(access.mode);
      setNm(name || plex?.name?.split(' ')[0] || '');
    }
  }, [access]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => setAccessSheet(null);

  return (
    <Sheet open={!!access} onClose={close}>
      <div className="pitch access">
        {mode === 'gate' ? (
          <>
            <div className="pitch__icon">▶</div>
            <h3>Do you have access to Mike's Plex?</h3>
            <p>Play opens the movie in Plex. It works once Mike has shared his library with your Plex account.</p>
            <button
              className="btn btn--primary btn--block btn--lg"
              onClick={() => {
                local.set('hasAccess', true);
                if (access?.url) window.open(access.url, '_blank', 'noopener');
                close();
              }}
            >
              Yes, open it in Plex
            </button>
            <button className="btn btn--block" onClick={() => setMode('form')}>
              🔑 No, request access
            </button>
            <small className="dfine">Not sure? If you can see Mike's server in your Plex app, you have access.</small>
          </>
        ) : mode === 'form' ? (
          <form
            className="access__form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!nm.trim() || (!plex && !user.trim())) return;
              setBusy(true);
              try {
                if (!name) setName(nm.trim());
                const r = await api.access({ name: nm.trim(), plexUser: user.trim(), note: note.trim() || undefined }, plex?.token);
                setMode('done');
                if (r.already) toast("You're already on the list");
              } catch (err) {
                toast((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="pitch__icon">🔑</div>
            <h3>Request access</h3>
            <p>Mike will share his library with your Plex account. A free Plex account works fine. You can make one at plex.tv.</p>
            <input className="composer__input" value={nm} onChange={(e) => setNm(e.target.value)} placeholder="Your name" maxLength={40} autoComplete="given-name" />
            {plex ? (
              <p className="dnote">✓ Using your signed-in Plex account ({plex.name})</p>
            ) : (
              <input className="composer__input" value={user} onChange={(e) => setUser(e.target.value)} placeholder="Plex username or email" maxLength={120} autoComplete="email" autoCapitalize="none" />
            )}
            <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything else? (optional)" rows={2} maxLength={300} />
            <button className="btn btn--primary btn--block btn--lg" disabled={busy || !nm.trim() || (!plex && !user.trim())}>
              {busy ? 'Sending…' : 'Send request'}
            </button>
          </form>
        ) : (
          <>
            <div className="pitch__icon">✓</div>
            <h3>Request sent!</h3>
            <p>Mike will share his library with you. You'll get an invite from Plex by email or in the Plex app. Accept it, and Play will work.</p>
            <button
              className="btn btn--primary btn--block"
              onClick={() => {
                local.set('hasAccess', true);
                close();
              }}
            >
              Got it
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}
