import { api, local } from './api';
import { getState, mergeList, setMe, setPlex, setName, toast } from './store';

/** Optional "Sign in with Plex", using Plex's official PIN flow: we ask
 * plex.tv for a PIN, send the person to app.plex.tv to approve it, and when
 * they come back we swap the PIN for their token. The token stays on this
 * phone; our server only uses it per request to look up their own
 * watched status on Mike's server, and never stores it. */

const PLEX = 'https://plex.tv/api/v2';

function clientId(): string {
  let id = local.get<string>('plexClientId', '');
  if (!id) {
    id = crypto.randomUUID();
    local.set('plexClientId', id);
  }
  return id;
}
const headers = () => ({ accept: 'application/json', 'X-Plex-Product': 'MikeFlix', 'X-Plex-Client-Identifier': clientId() });

export async function startSignIn() {
  const res = await fetch(`${PLEX}/pins?strong=true`, { method: 'POST', headers: headers() });
  if (!res.ok) throw new Error("Couldn't reach Plex. Try again in a moment.");
  const pin = (await res.json()) as { id: number; code: string };
  local.set('plexPin', pin.id);
  const back = `${location.origin}/#/?plexpin=${pin.id}`;
  const q = new URLSearchParams({ clientID: clientId(), code: pin.code, 'context[device][product]': 'MikeFlix', forwardUrl: back });
  location.href = `https://app.plex.tv/auth#?${q.toString()}`;
}

/** Called on load: finishes a sign-in we started, if any. */
export async function finishSignIn(): Promise<boolean> {
  const pinId = local.get<number | null>('plexPin', null);
  if (!pinId) return false;
  for (let i = 0; i < 10; i++) {
    const res = await fetch(`${PLEX}/pins/${pinId}`, { headers: headers() });
    if (res.ok) {
      const pin = (await res.json()) as { authToken: string | null; expiresAt?: string };
      if (pin.authToken) {
        local.set('plexPin', null);
        const u = await fetch(`${PLEX}/user`, { headers: { ...headers(), 'X-Plex-Token': pin.authToken } });
        const user = u.ok ? ((await u.json()) as { username?: string; title?: string; friendlyName?: string; thumb?: string }) : {};
        const name = user.friendlyName || user.title || user.username || 'Plex user';
        setPlex({ token: pin.authToken, name, thumb: user.thumb ?? null });
        if (!getState().name) setName(name.split(/\s+/)[0]);
        const pending = local.get<string | null>('pendingWatchlist', null);
        local.set('pendingWatchlist', null);
        if (pending) {
          await api.setWatchlist(pin.authToken, pending, true).catch(() => {});
          mergeList([pending]);
          toast(`Signed in as ${name} · saved to your Watchlist`);
        } else toast(`Signed in as ${name}`);
        refreshMe();
        history.replaceState(null, '', location.pathname + (pending ? `#/?t=${pending}` : '#/'));
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        return true;
      }
    } else if (res.status === 404) break;
    await new Promise((r) => setTimeout(r, 1500));
  }
  local.set('plexPin', null);
  return false;
}

export function signOut() {
  setPlex(null);
  setMe(null);
  toast('Signed out of Plex');
}

export async function refreshMe() {
  const p = getState().plex;
  if (!p) return;
  api
    .watchlist(p.token)
    .then((w) => mergeList(w.ids))
    .catch(() => {});
  try {
    const me = await api.me(p.token);
    setMe(me.hasAccess ? { watched: me.watched ?? {}, cont: me.continue ?? [], stats: me.stats ?? { minutes: 0, titles: 0 }, at: Date.now() } : { watched: {}, cont: [], stats: { minutes: 0, titles: 0 }, at: Date.now(), noAccess: true });
  } catch {
    /* keep whatever we had */
  }
}
