import { useEffect, useState } from 'react';
import { local, type Item } from './api';
import { AccessSheet } from './Access';
import { DetailSheet } from './Detail';
import { Drawer } from './Drawer';
import { finishSignIn, refreshMe } from './plexauth';
import { Home } from './Home';
import { Kids } from './Kids';
import { Manage } from './Manage';
import { Pick } from './Pick';
import { Requests } from './Requests';
import { Search } from './Search';
import { getState, go, load, setDrawer, useRoute, useStore } from './store';
import { Sting, Tile, Toast } from './ui';

function MyList() {
  const { list, byId } = useStore();
  const items = list.map((id) => byId.get(id)).filter(Boolean) as Item[];
  return (
    <div className="page">
      <header className="pagehead">
        <h1>My List</h1>
        <p>Saved on this phone. Tap ☆ on anything to add it.</p>
      </header>
      {items.length ? (
        <div className="grid">
          {items.map((it) => (
            <Tile key={it.id} item={it} />
          ))}
        </div>
      ) : (
        <div className="empty">
          <div className="empty__big">☆</div>
          <p>Nothing saved yet.</p>
          <button className="btn btn--primary" onClick={() => go('pick')}>
            Find something to watch
          </button>
        </div>
      )}
    </div>
  );
}

const TABS = [
  { path: '', label: 'Home', icon: <path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" /> },
  { path: 'search', label: 'Search', icon: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></> },
  { path: 'pick', label: 'Pick', icon: null },
  { path: 'requests', label: 'Wishlist', icon: <><path d="M12 21s-7-4.5-9.5-9A5.5 5.5 0 0112 6a5.5 5.5 0 019.5 6C19 16.5 12 21 12 21z" /></> },
  { path: 'list', label: 'My List', icon: <path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z" /> },
];

export function App() {
  const route = useRoute();
  useEffect(() => {
    load();
    finishSignIn().then((did) => {
      const st = getState();
      if (!did && st.plex && (!st.me || Date.now() - st.me.at > 10 * 60 * 1000)) refreshMe();
    });
  }, []);
  const page = route[0] ?? '';
  useEffect(() => {
    window.scrollTo(0, 0);
    setDrawer(false);
  }, [page, route.join('/')]); // eslint-disable-line react-hooks/exhaustive-deps
  const immersive = page === 'pick';
  // The trailer greets you once a day (never on the manage page).
  const today = new Date().toDateString();
  const [pickKey, setPickKey] = useState(0);
  const [intro, setIntro] = useState(() => page !== 'manage' && local.get('introDay', '') !== today);

  return (
    <div className={`app ${immersive ? 'app--immersive' : ''}`}>
      <main>
        {page === '' && <Home />}
        {page === 'search' && <Search />}
        {page === 'pick' && <Pick key={pickKey} />}
        {page === 'requests' && <Requests />}
        {page === 'list' && <MyList />}
        {page === 'manage' && <Manage />}
        {page === 'kids' && <Kids />}
      </main>
      <nav className="tabbar">
        {TABS.map((t) =>
          t.path === 'pick' ? (
            <button key="pick" className={`tabbar__pick ${page === 'pick' ? 'is-on' : ''}`} onClick={() => (page === 'pick' ? setPickKey(pickKey + 1) : go('pick'))} aria-label="Movie Night Machine: find a match">
              <span>🎲</span>
              <em>Match</em>
            </button>
          ) : (
            <button key={t.path} className={page === t.path ? 'is-on' : ''} onClick={() => go(t.path)}>
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {t.icon}
              </svg>
              <span>{t.label}</span>
            </button>
          ),
        )}
      </nav>
      <DetailSheet />
      <Drawer />
      <AccessSheet />
      {intro ? (
        <Sting
          gate
          onDone={() => {
            local.set('introDay', today);
            setIntro(false);
          }}
        />
      ) : null}
      <Toast />
    </div>
  );
}
