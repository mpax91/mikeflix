import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item } from './api';
import { thumb } from './api';
import { buildSlides, shuffleSlides, type Slide } from './stats';
import { go, openTitle } from './store';

const DWELL = 5200;

/** Home showcase: a slowly drifting wall of posters behind rotating,
 * count-up library stats. Swipe or tap the dots; it pauses while touched. */
export function StatsHero({ items }: { items: Item[] }) {
  const slides = useMemo(() => shuffleSlides(buildSlides(items)), [items]);
  const wall = useMemo(() => {
    const withArt = items.filter((i) => i.p && (i.r ?? 0) >= 6.5);
    const pick = [...withArt].sort(() => Math.random() - 0.5).slice(0, 60);
    return [0, 1, 2, 3, 4].map((r) => pick.slice(r * 12, r * 12 + 12));
  }, [items]);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const start = useRef<number | null>(null);

  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => setI((n) => (n + 1) % slides.length), DWELL);
    return () => clearTimeout(t);
  }, [i, paused, slides.length]);

  const s = slides[i];
  const open = (sl: Slide) => {
    if (!sl.open) return;
    if (sl.open.title) openTitle(sl.open.title);
    else if (sl.open.path) go(sl.open.path);
  };

  return (
    <section
      className="stats"
      onPointerDown={(e) => {
        start.current = e.clientX;
        setPaused(true);
      }}
      onPointerUp={(e) => {
        const dx = start.current == null ? 0 : e.clientX - start.current;
        start.current = null;
        setPaused(false);
        if (Math.abs(dx) > 40) setI((n) => (n + (dx < 0 ? 1 : slides.length - 1)) % slides.length);
        else open(s);
      }}
      onPointerCancel={() => setPaused(false)}
    >
      <div className="stats__wall" aria-hidden>
        {wall.map((row, r) => (
          <div key={r} className={`stats__row stats__row--${r}`}>
            {[...row, ...row].map((it, k) => (
              <img
                key={it.id + k}
                src={thumb(it.id, 180)}
                alt=""
                decoding="async"
                draggable={false}
                onLoad={(e) => e.currentTarget.classList.add('is-loaded')}
                onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="stats__shade" />
      <div className="stats__body" key={s.id}>
        <span className="eyebrow">{s.kicker}</span>
        <div className={`stats__value ${s.display ? 'stats__value--text' : ''}`}>{s.display ?? <CountUp to={s.value} prefix={s.prefix} suffix={s.suffix} />}</div>
        <p className="stats__line">{s.line}</p>
        {s.bars ? <Bars bars={s.bars} /> : null}
        {s.chips ? (
          <div className="stats__chips">
            {s.chips.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
        ) : null}
        {s.open ? <span className="stats__more">Tap to explore →</span> : null}
      </div>
      <div className="stats__dots">
        {slides.map((sl, k) => (
          <button
            key={sl.id}
            className={k === i ? 'is-on' : ''}
            aria-label={sl.kicker}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => {
              e.stopPropagation();
              setI(k);
            }}
          >
            {k === i ? <i style={{ animationDuration: `${DWELL}ms`, animationPlayState: paused ? 'paused' : 'running' }} /> : null}
          </button>
        ))}
      </div>
    </section>
  );
}

function CountUp({ to, prefix = '', suffix = '' }: { to: number; prefix?: string; suffix?: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setN(to);
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 1100);
      setN(to * (1 - Math.pow(1 - p, 4)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return (
    <>
      <small>{prefix}</small>
      {Math.round(n).toLocaleString()}
      <small>{suffix}</small>
    </>
  );
}

function Bars({ bars }: { bars: { label: string; n: number }[] }) {
  const max = Math.max(...bars.map((b) => b.n));
  return (
    <div className="stats__bars">
      {bars.map((b, k) => (
        <div key={b.label} className="stats__bar">
          <span style={{ height: `${Math.max(4, (b.n / max) * 100)}%`, animationDelay: `${k * 60}ms` }} />
          <label>{b.label}</label>
        </div>
      ))}
    </div>
  );
}
