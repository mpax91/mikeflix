import { useEffect, useRef, useState, type ReactNode } from 'react';
import { thumb, type Item } from './api';
import { go, isSeen, openTitle, setName, useStore } from './store';

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Poster with a good-looking fallback (gradient + title) when Plex has no
 * art or the NAS is asleep. */
export function Poster({ id, title, has = true, w = 360, src, className }: { id?: string; title: string; has?: boolean; w?: number; src?: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const url = src ?? (id && has ? thumb(id, w) : null);
  const h = hash(title);
  const style = { background: `linear-gradient(155deg, hsl(${h % 360} 55% 32%), hsl(${(h + 70) % 360} 60% 14%))` };
  return (
    <div className={`poster ${url && !failed && !loaded ? 'is-loading' : ''} ${className ?? ''}`} style={url && !failed ? undefined : style}>
      {!url || failed ? <span className="poster__fallback">{title}</span> : null}
      {url && !failed ? (
        <img
          src={url}
          alt={title}
          loading="lazy"
          decoding="async"
          draggable={false}
          className={loaded ? 'is-loaded' : ''}
          ref={(el) => {
            if (el?.complete && el.naturalWidth && !loaded) setLoaded(true);
          }}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : null}
    </div>
  );
}

export function Tile({ item, w = 180, rank, progress }: { item: Item; w?: number; rank?: number; progress?: number }) {
  const st = useStore();
  const { list, me } = st;
  const watched = isSeen(st, item.id) ? 1 : me?.watched[item.id];
  return (
    <button className="tile" onClick={() => openTitle(item.id)} aria-label={item.t}>
      {rank ? <span className="tile__rank">{rank}</span> : null}
      <Poster id={item.id} title={item.t} has={!!item.p} w={w} />
      {list.includes(item.id) ? <span className="tile__saved">★</span> : null}
      {watched === 1 ? <span className="tile__seen" title="Watched">✓</span> : isNew(item) ? <span className="tile__new">NEW</span> : null}
      {progress != null || (watched && watched < 1) ? (
        <span className="tile__bar">
          <i style={{ width: `${Math.max(4, progress ?? Math.round((watched ?? 0) * 100))}%` }} />
        </span>
      ) : null}
    </button>
  );
}

export const isNew = (it: Item) => !!it.a && Date.now() - Date.parse(it.a) < 14 * 86400000;

const SMALL = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'on', 'in', 'for', 'to', 'at', 'by', 'vs', 'with', 'from', '&']);
/** "Laugh-out-loud comedies" → "Laugh-Out-Loud Comedies". Leaves existing
 * capitals alone (MikeFlix, IMDb, title names) and small words lowercase. */
export function titleCase(s: string): string {
  return s
    .split(' ')
    .map((w, i) => {
      // Small words stay as written: "of" stays lowercase, the "The" in a
      // title like "The Office" stays capitalized.
      if (i > 0 && SMALL.has(w.toLowerCase())) return w;
      return w
        .split('-')
        .map((p) => {
          const k = p.search(/[a-z0-9]/i);
          if (k < 0 || /[0-9]/.test(p.charAt(k))) return p; // '80s stays '80s
          return p.slice(0, k) + p.charAt(k).toUpperCase() + p.slice(k + 1);
        })
        .join('-');
    })
    .join(' ');
}

export function Row({ title, sub, items, rank, to, progress, special }: { title: string; sub?: string; items: Item[]; rank?: boolean; to?: string; progress?: Record<string, number>; special?: boolean }) {
  if (!items.length) return null;
  return (
    <section className={`row ${special ? 'row--special' : ''} ${rank ? 'row--rank' : ''}`}>
      <div className="row__head">
        <h2>{titleCase(title)}</h2>
        {sub ? <span>{sub}</span> : null}
        {to ? (
          <button className="row__all" onClick={() => go(to)}>
            See all ›
          </button>
        ) : null}
      </div>
      <div className="row__scroll">
        {items.map((it, i) => (
          <Tile key={it.id} item={it} rank={rank ? i + 1 : undefined} progress={progress?.[it.id]} />
        ))}
      </div>
    </section>
  );
}

export function Sheet({ open, onClose, children, tall }: { open: boolean; onClose: () => void; children: ReactNode; tall?: boolean }) {
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) setShown(true);
    else {
      const t = setTimeout(() => setShown(false), 220);
      return () => clearTimeout(t);
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
  if (!shown) return null;
  return (
    <div className={`sheet ${open ? 'is-open' : ''}`} role="dialog" aria-modal="true">
      <div className="sheet__scrim" onClick={onClose} />
      <div className={`sheet__panel ${tall ? 'sheet__panel--tall' : ''}`}>
        <div className="sheet__grip" />
        {children}
      </div>
    </div>
  );
}

/** Ask for a first name the first time someone does something that needs
 * one (request, +1, report). Remembered on the phone after that. */
export function useNameGate(): [(fn: (name: string) => void) => void, ReactNode] {
  const { name } = useStore();
  const [pending, setPending] = useState<((n: string) => void) | null>(null);
  const [val, setVal] = useState('');
  const ask = (fn: (n: string) => void) => {
    if (name) fn(name);
    else setPending(() => fn);
  };
  const node = (
    <Sheet open={!!pending} onClose={() => setPending(null)}>
      <form
        className="namegate"
        onSubmit={(e) => {
          e.preventDefault();
          const n = val.trim().replace(/\s+/g, ' ').slice(0, 30);
          if (!n) return;
          setName(n);
          const fn = pending;
          setPending(null);
          fn?.(n);
        }}
      >
        <div className="namegate__wave">👋</div>
        <h3>Who's this?</h3>
        <p>Just a first name, so Mike knows who's asking. This phone will remember it.</p>
        <input autoFocus value={val} onChange={(e) => setVal(e.target.value)} placeholder="First name" maxLength={30} autoComplete="given-name" />
        <button className="btn btn--primary btn--block" disabled={!val.trim()}>
          That's me
        </button>
      </form>
    </Sheet>
  );
  return [ask, node];
}

export function Toast() {
  const { toast } = useStore();
  return <div className={`toast ${toast ? 'is-on' : ''}`}>{toast}</div>;
}

/** Canvas confetti burst, no library. */
export function Confetti({ fire }: { fire: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!fire || !ref.current) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = ref.current;
    const ctx = cv.getContext('2d')!;
    const dpr = devicePixelRatio || 1;
    cv.width = innerWidth * dpr;
    cv.height = innerHeight * dpr;
    const colors = ['#ffb627', '#ff5d73', '#7c5cff', '#2ee6a6', '#ffffff', '#ff8a3d'];
    const parts = Array.from({ length: 160 }, () => ({
      x: cv.width / 2 + (Math.random() - 0.5) * 80 * dpr,
      y: cv.height * 0.42,
      vx: (Math.random() - 0.5) * 22 * dpr,
      vy: (-Math.random() * 20 - 8) * dpr,
      r: (Math.random() * 6 + 4) * dpr,
      c: colors[(Math.random() * colors.length) | 0],
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 0.4,
    }));
    let frame = 0;
    let raf = 0;
    const tick = () => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (const p of parts) {
        p.vy += 0.55 * dpr;
        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
        ctx.restore();
      }
      if (++frame < 170) raf = requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, cv.width, cv.height);
    };
    tick();
    if (navigator.vibrate) navigator.vibrate([30, 40, 60]);
    return () => cancelAnimationFrame(raf);
  }, [fire]);
  return <canvas ref={ref} className="confetti" />;
}

export function meta(it: Item): string {
  const bits: string[] = [];
  if (it.y) bits.push(String(it.y));
  if (it.k === 'm') bits.push(fmtMin(it.min));
  else bits.push(`${it.ss ?? 1} season${(it.ss ?? 1) > 1 ? 's' : ''}`);
  if (it.cr) bits.push(it.cr.replace(/^\w+\//, ''));
  return bits.join(' · ');
}

export function fmtMin(m: number): string {
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim();
}

/** The MikeFlix sting (Mike's 4-second trailer), full screen. Tries to play
 * with sound; browsers only allow that right after a tap, so it falls back
 * to muted. Tap anywhere to skip. */
export function Sting({ onDone, gate }: { onDone: () => void; gate?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [armed, setArmed] = useState(!gate);
  const [leaving, setLeaving] = useState(false);
  const portrait = typeof window !== 'undefined' && innerHeight >= innerWidth;
  const src = portrait ? '/intro/mikeflix-portrait.mp4' : '/intro/mikeflix-landscape.mp4';
  const finish = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(onDone, 350);
  };
  useEffect(() => {
    if (!armed || !ref.current) return;
    const v = ref.current;
    v.muted = false;
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(finish);
    });
    const safety = setTimeout(finish, 6500);
    return () => clearTimeout(safety);
  }, [armed]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`sting ${leaving ? 'is-leaving' : ''}`} onClick={() => (armed ? finish() : setArmed(true))}>
      <video ref={ref} src={src} playsInline preload="auto" poster="/intro/poster-portrait.jpg" onEnded={finish} />
      {!armed ? (
        <div className="sting__gate">
          <button className="sting__enter">▶ Tap to enter</button>
          <button
            className="sting__skip"
            onClick={(e) => {
              e.stopPropagation();
              finish();
            }}
          >
            Skip intro
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function Wordmark({ size = 30 }: { size?: number }) {
  return (
    <span className="wordmark" style={{ fontSize: size }}>
      MIKEFLIX
    </span>
  );
}
