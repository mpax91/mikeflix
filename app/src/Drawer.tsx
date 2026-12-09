import { useEffect, useState } from 'react';
import { local } from './api';
import { refreshMe, signOut, startSignIn } from './plexauth';
import { go, setAccessSheet, setDrawer, setName, toast, useStore } from './store';
import { ReportIssue } from './ReportIssue';
import { Wordmark } from './ui';

// Android/Chrome hands us an install prompt we can trigger from a button.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let installEvent: InstallEvent | null = null;
const installListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallEvent;
    installListeners.forEach((f) => f());
  });
}

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export function Drawer() {
  const { drawer, plex, me, name } = useStore();
  const [, force] = useState(0);
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [nameVal, setNameVal] = useState(name);
  useEffect(() => {
    setNameVal(name);
  }, [name]);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    installListeners.add(f);
    return () => {
      installListeners.delete(f);
    };
  }, []);
  useEffect(() => {
    if (!drawer) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawer]);

  const close = () => setDrawer(false);
  const hours = me ? Math.round(me.stats.minutes / 60) : 0;
  const ios = isIOS();

  return (
    <>
    <div className={`drawer ${drawer ? 'is-open' : ''}`} aria-hidden={!drawer}>
      <div className="drawer__scrim" onClick={close} />
      <aside className="drawer__panel">
        <div className="drawer__top">
          <Wordmark size={30} />
          <button className="detail__close drawer__x" onClick={close} aria-label="Close">
            ✕
          </button>
        </div>

        <section className="dsec">
          <h4>Your Plex account</h4>
          {plex ? (
            <>
              <div className="who">
                {plex.thumb ? <img src={plex.thumb} alt="" /> : <span className="who__ph">{plex.name.slice(0, 1)}</span>}
                <div>
                  <b>{plex.name}</b>
                  <small>Signed in with Plex</small>
                </div>
              </div>
              {me?.noAccess ? (
                <>
                  <p className="dnote">This Plex account doesn't have Mike's library shared with it yet.</p>
                  <button
                    className="btn btn--primary btn--block"
                    onClick={() => {
                      setDrawer(false);
                      setAccessSheet({ mode: 'form' });
                    }}
                  >
                    🔑 Request access
                  </button>
                </>
              ) : me ? (
                <div className="mystats">
                  <div>
                    <b>{hours.toLocaleString()}</b>
                    <small>hours watched</small>
                  </div>
                  <div>
                    <b>{me.stats.titles.toLocaleString()}</b>
                    <small>titles started</small>
                  </div>
                  <div>
                    <b>{me.cont.length}</b>
                    <small>in progress</small>
                  </div>
                </div>
              ) : (
                <p className="dnote">Loading your watch history…</p>
              )}
              <div className="drow">
                <button
                  className="btn btn--sm"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    await refreshMe();
                    setBusy(false);
                    toast('Up to date');
                  }}
                >
                  {busy ? 'Refreshing…' : '↻ Refresh'}
                </button>
                <button className="btn btn--sm btn--ghost" onClick={signOut}>
                  Sign out
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="dnote">
                Optional. Sign in to see what you've already watched, pick up where you left off, keep My List in sync with your Plex Watchlist, and have the Movie Night Machine skip things you've seen.
              </p>
              <button
                className="btn btn--plex btn--block"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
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
              <small className="dfine">Your watch history stays private. Nobody else, including Mike, sees what you watch.</small>
            </>
          )}
        </section>

        <section className="dsec">
          <h4>Your name</h4>
          <form
            className="drow"
            onSubmit={(e) => {
              e.preventDefault();
              setName(nameVal.trim().slice(0, 30));
              toast('Saved');
            }}
          >
            <input className="dinput" value={nameVal} onChange={(e) => setNameVal(e.target.value)} placeholder="First name (for requests)" maxLength={30} />
            <button className="btn btn--sm">Save</button>
          </form>
        </section>

        <section className="dsec">
          <h4>Put MikeFlix on your phone</h4>
          {isStandalone() ? (
            <p className="dnote">✓ You're using the installed app. Nice.</p>
          ) : installEvent ? (
            <>
              <p className="dnote">Adds a MikeFlix icon to your home screen. It opens full screen, like a real app.</p>
              <button
                className="btn btn--primary btn--block"
                onClick={async () => {
                  await installEvent!.prompt();
                  installEvent = null;
                  force((n) => n + 1);
                }}
              >
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
                </svg>
                Install MikeFlix
              </button>
            </>
          ) : (
            <div className="howto">
              <div className={`howto__card ${ios ? 'is-first' : ''}`}>
                <b>iPhone / iPad (Safari)</b>
                <ol>
                  <li>
                    Tap the <span className="kbd">Share</span> button <span aria-hidden>⬆︎</span> at the bottom of Safari
                  </li>
                  <li>
                    Scroll down and tap <span className="kbd">Add to Home Screen</span>
                  </li>
                  <li>
                    Tap <span className="kbd">Add</span>. MikeFlix is now on your home screen
                  </li>
                </ol>
              </div>
              <div className={`howto__card ${!ios ? 'is-first' : ''}`}>
                <b>Android (Chrome)</b>
                <ol>
                  <li>
                    Tap the <span className="kbd">⋮</span> menu at the top right
                  </li>
                  <li>
                    Tap <span className="kbd">Add to Home screen</span> (or <span className="kbd">Install app</span>)
                  </li>
                  <li>
                    Tap <span className="kbd">Install</span>
                  </li>
                </ol>
              </div>
            </div>
          )}
        </section>

        <section className="dsec">
          <h4>Watching</h4>
          <p className="dnote">Play opens titles in Plex. That works once Mike has shared his library with your Plex account.</p>
          <button
            className="btn btn--block"
            onClick={() => {
              setDrawer(false);
              setAccessSheet({ mode: 'form' });
            }}
          >
            🔑 Request access
          </button>
        </section>

        <section className="dsec">
          <h4>Report an issue</h4>
          <p className="dnote">Bad video quality, a missing episode, audio out of sync, wrong subtitles, or something in the app acting up? Let Mike know.</p>
          <button
            className="btn btn--block"
            onClick={() => {
              setDrawer(false);
              setReporting(true);
            }}
          >
            ⚑ Report an issue
          </button>
        </section>

        <section className="dsec">
          <h4>More</h4>
          <button className="dlink" onClick={() => (close(), go('requests'))}>
            💌 Request a movie or show
          </button>
          <button className="dlink" onClick={() => (close(), go('list'))}>
            ★ My List
          </button>
          <button className="dlink" onClick={() => (close(), go('kids'))}>
            🧸 Kids Corner
          </button>
          <button className="dlink" onClick={() => (close(), go('pick'))}>
            🎲 Movie Night Machine
          </button>
          <button
            className="dlink"
            onClick={() => {
              local.set('introDay', '');
              location.reload();
            }}
          >
            🎬 Replay the intro
          </button>
        </section>
        <p className="dfine dfine--foot">Made by Mike for friends & family.</p>
      </aside>
    </div>
    <ReportIssue open={reporting} onClose={() => setReporting(false)} />
    </>
  );
}
