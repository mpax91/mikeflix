import { useEffect, useMemo, useRef, useState } from 'react';
import { api, local, plexLink, thumb, type Item } from './api';
import { Loading } from './Home';
import {
  blankAnswers,
  buildDeck,
  currentSeason,
  eligible,
  learn,
  quickAnswers,
  saveWinner,
  type Answers,
  type Card,
  type Crowd,
  type Drink,
  type Format,
  type Gummy,
  type Plate,
  type Era,
  type Weather,
} from './picker';
import { go, openTitle, play, toggleList, toggleSeen, useStore } from './store';
import { Confetti, Poster, Sting, fmtMin } from './ui';

type Dir = 'yes' | 'no' | 'star';
type Stage =
  | { s: 'start' }
  | { s: 'q'; step: number }
  | { s: 'players' }
  | { s: 'handoff'; p: number }
  | { s: 'swipe'; p: number }
  | { s: 'results' }
  | { s: 'showdown'; pool: Card[]; champ: number; next: number }
  | { s: 'winner'; card: Card; via: string }
  | { s: 'slot' };

interface Opt<T> {
  v: T;
  icon: string;
  label: string;
  sub?: string;
}

const CROWDS: Opt<Crowd>[] = [
  { v: 'solo', icon: '🙋', label: 'Just me', sub: 'my remote, my rules' },
  { v: 'couple', icon: '💑', label: 'Me + my person', sub: 'date night on the couch' },
  { v: 'family', icon: '👨‍👩‍👧', label: 'Family + kids', sub: 'kid-safe picks only' },
  { v: 'crew', icon: '🍻', label: 'The crew', sub: 'friends over' },
];
const TIMES: Opt<number>[] = [
  { v: 30, icon: '⚡', label: '30 minutes', sub: 'quick hit' },
  { v: 60, icon: '⏱️', label: 'About an hour', sub: 'a couple episodes' },
  { v: 120, icon: '🎬', label: 'A couple hours', sub: 'a real movie' },
  { v: 999, icon: '🌙', label: 'All night', sub: 'no bedtime' },
];
const FORMATS: Opt<Format>[] = [
  { v: 'movie', icon: '🎞️', label: 'A movie' },
  { v: 'episodes', icon: '📺', label: 'Some episodes' },
  { v: 'short', icon: '⏱️', label: 'Something short', sub: 'under an hour' },
  { v: 'any', icon: '🎲', label: 'Surprise me' },
];
const GLASS: Opt<Drink>[] = [
  { v: 'sober', icon: '🧃', label: 'Stone-cold sober' },
  { v: 'beer', icon: '🍺', label: 'Beer' },
  { v: 'red', icon: '🍷', label: 'Red wine' },
  { v: 'white', icon: '🥂', label: 'White / bubbly' },
  { v: 'cocktails', icon: '🥃', label: 'Liquor / cocktails' },
  { v: 'gummies', icon: '🍬', label: 'Gummies' },
];
const GUMMY: Opt<Gummy>[] = [
  { v: 'nibble', icon: '🤏', label: 'Just a nibble' },
  { v: 'feeling', icon: '😌', label: 'Feeling it' },
  { v: 'couch', icon: '🛋️', label: 'Couch-locked' },
];
const PLATES: Opt<Plate>[] = [
  { v: 'pizza', icon: '🍕', label: 'Pizza' },
  { v: 'pasta', icon: '🍝', label: 'Pasta' },
  { v: 'takeout', icon: '🥡', label: 'Takeout' },
  { v: 'popcorn', icon: '🍿', label: 'Popcorn' },
];
const VIBES: Opt<string>[] = [
  { v: 'laugh', icon: '😂', label: 'Laugh' },
  { v: 'thrill', icon: '😱', label: 'Thrills' },
  { v: 'captivated', icon: '🤯', label: 'Hooked' },
  { v: 'swoon', icon: '💘', label: 'Swoon' },
  { v: 'cozy', icon: '🧸', label: 'Cozy' },
  { v: 'epic', icon: '⚔️', label: 'Epic' },
  { v: 'learn', icon: '🧠', label: 'Learn' },
  { v: 'weird', icon: '🌀', label: 'Weird' },
];

const ERAS: Opt<Era>[] = [
  { v: 'new', icon: '✨', label: 'Something new', sub: 'last few years' },
  { v: 'classic', icon: '📼', label: 'A classic', sub: '20+ years old' },
  { v: 'any', icon: '🔀', label: "Doesn't matter" },
];
const WEATHERS: Opt<Weather>[] = [
  { v: 'rain', icon: '🌧️', label: 'Raining' },
  { v: 'snow', icon: '❄️', label: 'Snowing' },
  { v: 'cold', icon: '🥶', label: 'Freezing' },
  { v: 'hot', icon: '🥵', label: 'Hot out' },
  { v: 'nice', icon: '🌤️', label: 'Nice night' },
];

/** Open-Meteo, no key needed. Returns null when location is refused. */
async function detectWeather(): Promise<Weather | null> {
  const pos = await new Promise<GeolocationPosition | null>((res) => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(res, () => res(null), { timeout: 8000, maximumAge: 3600000 });
  });
  if (!pos) return null;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${pos.coords.latitude.toFixed(2)}&longitude=${pos.coords.longitude.toFixed(2)}&current=temperature_2m,weather_code&temperature_unit=fahrenheit`;
    const j = (await (await fetch(u)).json()) as { current?: { temperature_2m: number; weather_code: number } };
    const c = j.current;
    if (!c) return null;
    const code = c.weather_code;
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rain';
    if (c.temperature_2m <= 38) return 'cold';
    if (c.temperature_2m >= 80) return 'hot';
    return 'nice';
  } catch {
    return null;
  }
}

const STEPS = ['crowd', 'time', 'format', 'era', 'setting', 'pairing', 'mood'] as const;
const QUIPS: Record<string, string> = {
  solo: 'A party of one. Respect.',
  couple: 'Ooh, date night.',
  family: 'Family night. Nice.',
  crew: 'The crew is here. Volume up.',
};

export function Pick() {
  const { items, me, seen: seenIds } = useStore();
  const [stage, setStage] = useState<Stage>({ s: 'start' });
  const [a, setA] = useState<Answers>(() => ({ ...blankAnswers(), ...local.get<Partial<Answers>>('lastAnswers', {}), vibes: [], season: false }));
  const [players, setPlayers] = useState<string[]>([]);
  const [deck, setDeck] = useState<Card[]>([]);
  const [orders, setOrders] = useState<Card[][]>([]);
  const [votes, setVotes] = useState<Record<string, Dir>[]>([]);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [round, setRound] = useState(1);

  const stageKey = stage.s + ('step' in stage ? stage.step : '') + ('p' in stage ? stage.p : '') + ('next' in stage ? stage.next : '');
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [stageKey]);

  if (!items) return <Loading />;

  const count = eligible(items, a).length;
  const deal = (ans: Answers, names: string[], extraSeen = seen, size = 10) => {
    // Signed-in viewers never get dealt something they've already finished.
    const seenByViewer = [...Object.entries(me?.watched ?? {}).filter(([, v]) => v === 1).map(([k]) => k), ...seenIds];
    const d = buildDeck(items, ans, size, new Set([...extraSeen, ...seenByViewer]));
    setDeck(d);
    const ppl = names.length ? names : ['You'];
    setOrders(ppl.map((_, i) => (i === 0 ? d : [...d].sort(() => Math.random() - 0.5))));
    setVotes(ppl.map(() => ({})));
    setSeen(new Set([...extraSeen, ...d.map((c) => c.item.id)]));
    local.set('lastAnswers', { crowd: ans.crowd, kids: ans.kids, minutes: ans.minutes, format: ans.format, era: ans.era });
    setStage(ppl.length > 1 ? { s: 'handoff', p: 0 } : { s: 'swipe', p: 0 });
  };

  const restart = () => {
    setSeen(new Set());
    setRound(1);
    setStage({ s: 'start' });
  };

  // ---------- screens ----------
  if (stage.s === 'start') return <Start count={items.length} onPlay={() => setStage({ s: 'q', step: 0 })} onSlot={() => setStage({ s: 'slot' })} />;

  if (stage.s === 'slot') return <Slot items={items} onDone={(card) => setStage({ s: 'winner', card, via: 'slot' })} onBack={restart} />;

  if (stage.s === 'q') {
    const step = STEPS[stage.step];
    const next = () => {
      if (stage.step + 1 < STEPS.length) setStage({ s: 'q', step: stage.step + 1 });
      else if (a.crowd === 'solo') {
        setPlayers([]);
        deal(a, []);
      } else setStage({ s: 'players' });
    };
    const back = () => (stage.step === 0 ? setStage({ s: 'start' }) : setStage({ s: 'q', step: stage.step - 1 }));
    return (
      <QFrame step={stage.step} count={count} onBack={back}>
        {step === 'crowd' && (
          <Question title="Who's watching?" quip={null}>
            <Tiles
              opts={CROWDS}
              value={a.crowd}
              onPick={(v) => setA({ ...a, crowd: v, kids: v === 'family' ? true : v === 'solo' ? false : a.kids })}
              big
            />
            <div className="kids">
              <span>🧒 Kids in the room?</span>
              <div className="seg">
                <button className={a.kids ? 'is-on' : ''} onClick={() => setA({ ...a, kids: true, drinks: a.drinks.filter((d) => d !== 'gummies'), gummy: null })}>
                  Yes
                </button>
                <button className={!a.kids ? 'is-on' : ''} onClick={() => setA({ ...a, kids: false })}>
                  {a.crowd === 'family' ? 'No, they’re asleep' : 'No'}
                </button>
              </div>
            </div>
            <div className="q__foot">
              <button className="btn btn--primary btn--lg btn--block" onClick={next}>
                Next →
              </button>
            </div>
          </Question>
        )}
        {step === 'time' && (
          <Question title="How much time do you have?" quip={a.kids ? "Kid-safe mode is on. Nobody's explaining anything awkward tonight." : QUIPS[a.crowd]}>
            <Tiles
              opts={TIMES}
              value={a.minutes}
              counts={(v) => eligible(items, { ...a, minutes: v, format: 'any' }).length}
              onPick={(v) => {
                setA({ ...a, minutes: v });
                setTimeout(next, 180);
              }}
              big
            />
          </Question>
        )}
        {step === 'format' && (
          <Question title={a.minutes <= 30 ? 'Quick one. What kind?' : 'Movie or episodes?'} quip={a.minutes >= 600 ? 'All night? Living the dream.' : null}>
            <Tiles
              opts={FORMATS}
              value={a.format}
              counts={(v) => eligible(items, { ...a, format: v }).length}
              onPick={(v) => {
                setA({ ...a, format: v });
                setTimeout(next, 180);
              }}
              big
            />
          </Question>
        )}
        {step === 'era' && (
          <Question title="Something new, or a classic?" quip={null}>
            <Tiles
              opts={ERAS}
              value={a.era}
              counts={(v) => eligible(items, { ...a, era: v }).length}
              onPick={(v) => {
                setA({ ...a, era: v });
                setTimeout(next, 180);
              }}
              big
            />
          </Question>
        )}
        {step === 'setting' && <SettingStep a={a} setA={setA} onNext={next} />}
        {step === 'pairing' && (
          <Question title="The pairing" quip={a.kids ? 'Grown-ups get a glass too. Kids get juice boxes.' : "What's in your glass tonight? Pick as many as apply. No judgment."}>
            <h4 className="q__label">In your glass</h4>
            <Tiles
              opts={a.kids ? GLASS.filter((g) => g.v !== 'gummies') : GLASS}
              multi
              value={a.drinks}
              onPick={(v) => {
                const has = a.drinks.includes(v);
                let drinks = has ? a.drinks.filter((d) => d !== v) : [...a.drinks, v];
                if (v === 'sober' && !has) drinks = ['sober'];
                else drinks = drinks.filter((d) => d !== 'sober' || v === 'sober');
                setA({ ...a, drinks, gummy: drinks.includes('gummies') ? (a.gummy ?? 'feeling') : null });
              }}
              small
            />
            {a.drinks.includes('gummies') ? (
              <>
                <h4 className="q__label">How strong are the gummies? 🍬</h4>
                <Tiles opts={GUMMY} value={a.gummy} onPick={(v) => setA({ ...a, gummy: v })} small />
                {a.gummy === 'couch' ? <p className="q__note">Noted. Nothing over 1h45, and nothing with subtitles to keep up with.</p> : null}
              </>
            ) : null}
            <h4 className="q__label">On your plate</h4>
            <Tiles opts={PLATES} value={a.plate} onPick={(v) => setA({ ...a, plate: a.plate === v ? null : v })} small />
            <div className="q__foot">
              <button className="btn btn--ghost" onClick={() => { setA({ ...a, drinks: [], gummy: null, plate: null }); next(); }}>
                Skip
              </button>
              <button className="btn btn--primary" onClick={next}>
                Next →
              </button>
            </div>
          </Question>
        )}
        {step === 'mood' && <MoodStep a={a} setA={setA} onGo={next} solo={a.crowd === 'solo'} />}
      </QFrame>
    );
  }

  if (stage.s === 'players')
    return (
      <Players
        crowd={a.crowd}
        onBack={() => setStage({ s: 'q', step: STEPS.length - 1 })}
        onGo={(names) => {
          setPlayers(names);
          deal(a, names);
        }}
      />
    );

  if (stage.s === 'handoff')
    return (
      <div className="pick pick--center handoff">
        <div className="handoff__phone">📱</div>
        <p className="eyebrow">{stage.p === 0 ? `Round ${round}` : 'Pass the phone'}</p>
        <h2>{players[stage.p]}, you're up!</h2>
        <p className="muted">
          {stage.p === 0 ? `Everyone swipes the same ${deck.length} picks in a different order. No peeking at each other's.` : `No peeking at ${players.slice(0, stage.p).join(' & ')}'s picks.`}
        </p>
        <button className="btn btn--primary btn--lg" onClick={() => setStage({ s: 'swipe', p: stage.p })}>
          I'm ready
        </button>
      </div>
    );

  if (stage.s === 'swipe') {
    const name = players[stage.p] ?? 'You';
    return (
      <Deck
        key={`${round}-${stage.p}`}
        cards={orders[stage.p] ?? deck}
        who={players.length > 1 ? name : null}
        solo={players.length <= 1}
        onQuit={restart}
        onDone={(v, starred) => {
          const all = [...votes];
          all[stage.p] = v;
          setVotes(all);
          if (players.length <= 1 && starred) {
            const card = deck.find((c) => c.item.id === starred)!;
            setStage({ s: 'winner', card, via: 'star' });
          } else if (stage.p + 1 < Math.max(1, players.length)) setStage({ s: 'handoff', p: stage.p + 1 });
          else setStage({ s: 'results' });
        }}
      />
    );
  }

  if (stage.s === 'results') {
    return (
      <Results
        deck={deck}
        votes={votes}
        players={players.length ? players : ['You']}
        onWinner={(card) => setStage({ s: 'winner', card, via: 'match' })}
        onShowdown={(pool) => setStage({ s: 'showdown', pool, champ: 0, next: 1 })}
        onOvertime={() => {
          setRound(round + 1);
          deal(a, players, seen, 6);
        }}
        onRestart={restart}
      />
    );
  }

  if (stage.s === 'showdown') {
    const champ = stage.pool[stage.champ];
    const challenger = stage.pool[stage.next];
    const choose = (idx: number) => {
      const nextIdx = stage.next + 1;
      if (nextIdx >= stage.pool.length) setStage({ s: 'winner', card: stage.pool[idx], via: 'showdown' });
      else setStage({ ...stage, champ: idx, next: nextIdx });
    };
    return (
      <div className="pick showdown">
        <p className="eyebrow">Final showdown · {stage.next} of {stage.pool.length - 1}</p>
        <h2>{players.length > 1 ? 'Decide together. Which one?' : 'Which one wins?'}</h2>
        <div className="showdown__pair" key={stage.next}>
          {[stage.champ, stage.next].map((idx, i) => {
            const c = stage.pool[idx];
            return (
              <button key={c.item.id} className={`duel ${i === 0 ? 'duel--l' : 'duel--r'}`} onClick={() => choose(idx)}>
                {idx === stage.champ && stage.next > 1 ? <span className="duel__crown">👑</span> : null}
                <Poster id={c.item.id} title={c.item.t} has={!!c.item.p} w={360} />
                <b>{c.item.t}</b>
                <small>{fmtMin(c.minutes)}{c.episodes ? ` · ${c.episodes} eps` : ''}</small>
              </button>
            );
          })}
          <span className="showdown__vs">VS</span>
        </div>
        <p className="muted center">{champ && challenger ? 'Tap the winner. The champ stays in until someone beats it.' : ''}</p>
      </div>
    );
  }

  if (stage.s === 'winner')
    return (
      <Winner
        card={stage.card}
        via={stage.via}
        onAgain={() => (stage.via === 'slot' ? setStage({ s: 'slot' }) : restart())}
        onRestart={restart}
      />
    );

  return null;
}

// ---------- pieces ----------

function Start({ count, onPlay, onSlot }: { count: number; onPlay: () => void; onSlot: () => void }) {
  const season = currentSeason();
  const h = new Date().getHours();
  const greet = h < 12 ? 'Morning movie? Bold.' : h < 17 ? 'Afternoon matinee?' : h < 21 ? "What's the plan tonight?" : 'Late one, huh?';
  return (
    <div className="pick pick--start">
      <div className="marquee">
        <div className="marquee__bulbs" />
        <span className="eyebrow">{greet}</span>
        <h1>
          The Movie Night
          <br />
          Machine
        </h1>
        <p>Answer a few quick questions, swipe through some picks, and land on the one. About 60 seconds.</p>
      </div>
      <button className="bigbtn bigbtn--play" onClick={onPlay}>
        <span>🎮</span>
        <b>Let's play</b>
        <small>Who's watching, how long, what's in your glass</small>
      </button>
      <button className="bigbtn bigbtn--slot" onClick={onSlot}>
        <span>🎰</span>
        <b>Feeling lucky</b>
        <small>No questions. Pull the lever.</small>
      </button>
      <p className="muted center small">
        Picking from {count.toLocaleString()} titles{season ? ` · ${season.icon} ${season.label} picks get a boost` : ''}
      </p>
    </div>
  );
}

function QFrame({ step, count, onBack, children }: { step: number; count: number; onBack: () => void; children: React.ReactNode }) {
  return (
    <div className="pick pick--q">
      <div className="qbar">
        <button className="qbar__back" onClick={onBack} aria-label="Back">
          ←
        </button>
        <div className="qbar__dots">
          {STEPS.map((_, i) => (
            <span key={i} className={i < step ? 'done' : i === step ? 'on' : ''} />
          ))}
        </div>
        <Counter n={count} />
      </div>
      <div className="q" key={step}>
        {children}
      </div>
    </div>
  );
}

/** Live "titles that fit" pill. It ticks down as you answer, which is half the fun. */
function Counter({ n }: { n: number }) {
  const [shown, setShown] = useState(n);
  const [bump, setBump] = useState(false);
  const from = useRef(n);
  useEffect(() => {
    const start = from.current;
    if (start === n) return;
    setBump(true);
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 500);
      setShown(Math.round(start + (n - start) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
      else {
        from.current = n;
        setBump(false);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return (
    <span className={`counter ${bump ? 'is-bump' : ''} ${n < 10 ? 'is-low' : ''}`}>
      <b>{shown.toLocaleString()}</b> fit
    </span>
  );
}

function Question({ title, quip, children }: { title: string; quip: string | null; children: React.ReactNode }) {
  return (
    <>
      <h2 className="q__title">{title}</h2>
      {quip ? <p className="q__quip">{quip}</p> : null}
      {children}
    </>
  );
}

function Tiles<T extends string | number>({
  opts,
  value,
  onPick,
  multi,
  big,
  small,
  counts,
}: {
  opts: Opt<T>[];
  value: T | T[] | null;
  onPick: (v: T) => void;
  multi?: boolean;
  big?: boolean;
  small?: boolean;
  counts?: (v: T) => number;
}) {
  return (
    <div className={`tiles ${big ? 'tiles--big' : ''} ${small ? 'tiles--small' : ''}`}>
      {opts.map((o) => {
        const on = multi ? (value as T[]).includes(o.v) : value === o.v;
        const n = counts ? counts(o.v) : null;
        const dead = n === 0;
        return (
          <button key={String(o.v)} className={`opt ${on ? 'is-on' : ''} ${dead ? 'is-dead' : ''}`} disabled={dead} onClick={() => onPick(o.v)}>
            <span className="opt__icon">{o.icon}</span>
            <span className="opt__label">{o.label}</span>
            {o.sub || n != null ? <span className="opt__sub">{dead ? 'nothing fits' : (o.sub ?? `${n} titles`)}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

function SettingStep({ a, setA, onNext }: { a: Answers; setA: (a: Answers) => void; onNext: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <Question title="Set the scene" quip="What's it like out there? A little weather goes a long way.">
      <Tiles opts={WEATHERS} value={a.weather} onPick={(v) => setA({ ...a, weather: a.weather === v ? null : v })} small />
      <button
        className="link"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          const w = await detectWeather();
          setBusy(false);
          if (w) {
            setA({ ...a, weather: w });
            setMsg(`Looks like ${WEATHERS.find((x) => x.v === w)!.label.toLowerCase()} where you are.`);
          } else setMsg("Couldn't get your weather. Just pick one.");
        }}
      >
        {busy ? 'Checking the sky…' : '📍 Check my weather'}
      </button>
      {msg ? <p className="q__note">{msg}</p> : null}
      <button className={`seasonbtn ${a.fire ? 'is-on' : ''}`} onClick={() => setA({ ...a, fire: !a.fire })}>
        <span>🔥</span> Fire's going
        <i>{a.fire ? 'ON' : 'OFF'}</i>
      </button>
      <div className="q__foot">
        <button className="btn btn--ghost" onClick={() => { setA({ ...a, weather: null, fire: false }); onNext(); }}>
          Skip
        </button>
        <button className="btn btn--primary" onClick={onNext}>
          Next →
        </button>
      </div>
    </Question>
  );
}

function MoodStep({ a, setA, onGo, solo }: { a: Answers; setA: (a: Answers) => void; onGo: () => void; solo: boolean }) {
  const season = currentSeason();
  return (
    <Question title="What's the mood?" quip="Pick up to three.">
      <Tiles
        opts={VIBES}
        multi
        value={a.vibes}
        onPick={(v) => {
          const has = a.vibes.includes(v);
          const vibes = has ? a.vibes.filter((x) => x !== v) : [...a.vibes, v].slice(-3);
          setA({ ...a, vibes });
        }}
      />
      {season ? (
        <button className={`seasonbtn ${a.season ? 'is-on' : ''}`} onClick={() => setA({ ...a, season: !a.season })}>
          <span>{season.icon}</span> Lean into {season.label}
          <i>{a.season ? 'ON' : 'OFF'}</i>
        </button>
      ) : null}
      <div className="q__foot">
        <button className="btn btn--primary btn--lg btn--block" onClick={onGo}>
          {solo ? '🃏 Deal the cards' : 'Next: who’s voting? →'}
        </button>
      </div>
    </Question>
  );
}

function Players({ crowd, onGo, onBack }: { crowd: Crowd; onGo: (names: string[]) => void; onBack: () => void }) {
  const { name } = useStore();
  const saved = local.get<string[]>(`players:${crowd}`, []);
  const defaults = saved.length ? saved : crowd === 'couple' ? [name || 'Player 1', 'Player 2'] : [name || 'Player 1', 'Player 2', 'Player 3'];
  const [names, setNames] = useState<string[]>(defaults);
  const go = (ns: string[]) => {
    const clean = ns.map((n, i) => n.trim() || `Player ${i + 1}`);
    if (clean.length > 1) local.set(`players:${crowd}`, clean);
    onGo(clean);
  };
  return (
    <div className="pick pick--q">
      <div className="qbar">
        <button className="qbar__back" onClick={onBack} aria-label="Back">
          ←
        </button>
        <div className="qbar__dots">{STEPS.map((_, i) => <span key={i} className="done" />)}</div>
        <span />
      </div>
      <div className="q">
        <h2 className="q__title">Pass the phone?</h2>
        <p className="q__quip">Everyone swipes in secret. Only titles you all like make it to the final.</p>
        <div className="players">
          {names.map((n, i) => (
            <div className="players__row" key={i}>
              <span className="players__avatar" style={{ background: `hsl(${(i * 97 + 20) % 360} 70% 55%)` }}>
                {(n || '?').slice(0, 1).toUpperCase()}
              </span>
              <input value={n} onChange={(e) => setNames(names.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Player ${i + 1}`} maxLength={20} />
              {names.length > 2 ? (
                <button className="players__x" onClick={() => setNames(names.filter((_, j) => j !== i))} aria-label="Remove">
                  ✕
                </button>
              ) : null}
            </div>
          ))}
          {names.length < 6 ? (
            <button className="players__add" onClick={() => setNames([...names, ''])}>
              ＋ Add someone
            </button>
          ) : null}
        </div>
        <div className="q__foot q__foot--stack">
          <button className="btn btn--primary btn--lg btn--block" onClick={() => go(names)}>
            🃏 Deal the cards
          </button>
          <button className="btn btn--ghost btn--block" onClick={() => go([])}>
            Nah, I'll decide for everyone
          </button>
        </div>
      </div>
    </div>
  );
}

const FLING = 95;

// ---------- the back of the box ----------
type Back = { summary: string | null; cast: { n: string }[]; directors: string[]; ir: number | null; rc: number | null; ra: number | null; seasons: number };
const backs = new Map<string, Back | 'loading'>();
const backSubs = new Set<() => void>();
function loadBack(id: string) {
  if (backs.has(id)) return;
  backs.set(id, 'loading');
  api
    .item(id)
    .then((d) => {
      backs.set(id, { summary: d.summary, cast: d.cast, directors: d.directors, ir: d.ir ?? null, rc: d.rc ?? null, ra: d.ra ?? null, seasons: d.seasons.filter((x) => x.n > 0).length || d.seasons.length });
      backSubs.forEach((f) => f());
    })
    .catch(() => backs.delete(id));
}
function useBack(id: string): Back | null {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    backSubs.add(f);
    loadBack(id);
    return () => {
      backSubs.delete(f);
    };
  }, [id]);
  const b = backs.get(id);
  return b && b !== 'loading' ? b : null;
}

/** Small round button that flips the card without counting as a swipe. */
function FlipButton({ label, onFlip }: { label: string; onFlip: () => void }) {
  return (
    <button
      className="flipbtn"
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => {
        e.stopPropagation();
        onFlip();
      }}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M20 12a8 8 0 1 1-2.34-5.66" />
        <path d="M20 4v5h-5" />
      </svg>
      <span>{label}</span>
    </button>
  );
}

/** Like the back of a DVD case: thumbnail, credits, ratings, the full plot. */
function CardBack({ card, onFlip }: { card: Card; onFlip: () => void }) {
  const it = card.item;
  const back = useBack(it.id);
  const imdb = back?.ir ?? it.ir ?? null;
  const rc = back?.rc ?? it.rc ?? null;
  const ra = back?.ra ?? it.ra ?? null;
  const cast = back?.cast?.length ? back.cast.map((c) => c.n) : (it.c ?? []);
  const directors = back?.directors?.length ? back.directors : (it.d ?? []);
  const summary = back?.summary || it.s || '';
  const meta = [it.y, it.k === 's' ? `${back?.seasons ?? it.ss ?? 1} season${(back?.seasons ?? it.ss ?? 1) > 1 ? 's' : ''}` : fmtMin(it.min), it.cr?.replace(/^\w+\//, '')].filter(Boolean);
  return (
    <div className="card__back">
      <FlipButton label="Front" onFlip={onFlip} />
      <div className="cb__head">
        <Poster id={it.id} title={it.t} has={!!it.p} w={180} className="cb__thumb" />
        <div>
          <h3>{it.t}</h3>
          <p className="cb__meta">{meta.join(' · ')}</p>
          <div className="cb__badges">
            {imdb ? <span className="badge badge--imdb">IMDb {imdb.toFixed(1)}</span> : null}
            {rc ? <span className="badge">🍅 {rc}%</span> : null}
            {ra ? <span className="badge">🍿 {ra}%</span> : null}
          </div>
        </div>
      </div>
      <p className="cb__plot">{summary || 'No summary on this one. Live dangerously.'}</p>
      <dl className="cb__credits">
        {cast.length ? (
          <>
            <dt>Starring</dt>
            <dd>{cast.slice(0, 4).join(', ')}</dd>
          </>
        ) : null}
        {directors.length ? (
          <>
            <dt>{it.k === 's' ? 'Created by' : 'Directed by'}</dt>
            <dd>{directors.slice(0, 2).join(', ')}</dd>
          </>
        ) : null}
        {it.g.length ? (
          <>
            <dt>Genre</dt>
            <dd>{it.g.slice(0, 3).join(' / ')}</dd>
          </>
        ) : null}
      </dl>
      {card.why ? <p className="cb__why">{card.why}</p> : null}
      {card.pairsWith ? <p className="card__pairs">🥂 {card.pairsWith}</p> : null}
      <p className="card__tap">Swipe from here too · tap to flip back</p>
    </div>
  );
}

function Deck({ cards, who, solo, onDone, onQuit }: { cards: Card[]; who: string | null; solo: boolean; onDone: (v: Record<string, Dir>, starred: string | null) => void; onQuit: () => void }) {
  const [i, setI] = useState(0);
  const [hist, setHist] = useState<{ id: string; dir: Dir }[]>([]);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [fling, setFling] = useState<Dir | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [coach, setCoach] = useState(!local.get('coach', false));
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const card = cards[i];

  useEffect(() => {
    // Warm the posters so each card's art is there when it reaches the top.
    for (const c of cards) if (c.item.p) new Image().src = thumb(c.item.id, 720);
  }, [cards]);
  useEffect(() => {
    // Load the "back of the box" (full plot, cast) for this card and the next.
    for (const c of cards.slice(i, i + 2)) loadBack(c.item.id);
  }, [cards, i]);
  // One-time hint: the first card ever does a little half-flip.
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    if (coach || local.get('flipHint', false)) return;
    const t1 = setTimeout(() => setPeek(true), 900);
    const t2 = setTimeout(() => {
      setPeek(false);
      local.set('flipHint', true);
    }, 1900);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [coach]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!cards.length)
    return (
      <div className="pick pick--center">
        <div className="empty__big">🤷</div>
        <h2>Nothing fits all that</h2>
        <p className="muted">Try more time, a different format, or fewer moods.</p>
        <button className="btn btn--primary" onClick={onQuit}>
          Start over
        </button>
      </div>
    );

  const commit = (dir: Dir) => {
    if (!card || fling) return;
    setFling(dir);
    learn(card.item, dir);
    if (navigator.vibrate) navigator.vibrate(dir === 'star' ? [20, 30, 20] : 12);
    setTimeout(() => {
      const next = [...hist, { id: card.item.id, dir }];
      setHist(next);
      setFling(null);
      setDrag(null);
      setFlipped(false);
      if ((dir === 'star' && solo) || i + 1 >= cards.length) {
        const map: Record<string, Dir> = {};
        for (const h of next) map[h.id] = h.dir;
        onDone(map, dir === 'star' && solo ? card.item.id : null);
      } else setI(i + 1);
    }, 230);
  };

  const dx = drag?.x ?? 0;
  const dy = drag?.y ?? 0;
  const lean: Dir | null = dy < -FLING && Math.abs(dx) < FLING ? 'star' : dx > 40 ? 'yes' : dx < -40 ? 'no' : null;
  const style: React.CSSProperties = fling
    ? { transform: fling === 'yes' ? 'translate(140%, -10%) rotate(22deg)' : fling === 'no' ? 'translate(-140%, -10%) rotate(-22deg)' : 'translate(0, -140%) scale(.9)', transition: 'transform .23s ease-in' }
    : drag
      ? { transform: `translate(${dx}px, ${dy}px) rotate(${dx / 14}deg)`, transition: 'none' }
      : {};

  return (
    <div className="pick deck">
      <div className="deck__top">
        <button className="qbar__back" onClick={onQuit} aria-label="Quit">
          ✕
        </button>
        <span className="deck__who">{who ? `${who}'s picks` : 'Swipe'}</span>
        <span className="deck__count">
          {i + 1}/{cards.length}
        </span>
      </div>
      <div className="deck__progress">
        <span style={{ width: `${(i / cards.length) * 100}%` }} />
      </div>

      <div className="deck__stack">
        {cards[i + 1] ? (
          <div className="card card--under">
            <Poster id={cards[i + 1].item.id} title={cards[i + 1].item.t} has={!!cards[i + 1].item.p} w={720} />
          </div>
        ) : null}
        {card ? (
          <div
            className={`card ${flipped ? 'is-flipped' : ''} ${peek && !flipped && !coach ? 'is-peek' : ''}`}
            style={style}
            onPointerDown={(e) => {
              (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
              start.current = { x: e.clientX, y: e.clientY, t: Date.now() };
              setDrag({ x: 0, y: 0 });
            }}
            onPointerMove={(e) => {
              if (!start.current) return;
              setDrag({ x: e.clientX - start.current.x, y: e.clientY - start.current.y });
            }}
            onPointerUp={() => {
              const s = start.current;
              start.current = null;
              if (!s) return;
              const moved = Math.abs(dx) + Math.abs(dy);
              if (moved < 8 && Date.now() - s.t < 300) {
                setDrag(null);
                setFlipped(!flipped);
                return;
              }
              if (dy < -FLING && Math.abs(dx) < FLING) commit('star');
              else if (dx > FLING) commit('yes');
              else if (dx < -FLING) commit('no');
              else setDrag(null);
            }}
            onPointerCancel={() => {
              start.current = null;
              setDrag(null);
            }}
          >
            <div className="card__face">
              <Poster id={card.item.id} title={card.item.t} has={!!card.item.p} w={720} />
              <FlipButton label="Read the back" onFlip={() => setFlipped(true)} />
              <div className="card__shade" />
              <div className={`stamp stamp--yes ${lean === 'yes' || fling === 'yes' ? 'is-on' : ''}`}>YES</div>
              <div className={`stamp stamp--no ${lean === 'no' || fling === 'no' ? 'is-on' : ''}`}>NOPE</div>
              <div className={`stamp stamp--star ${lean === 'star' || fling === 'star' ? 'is-on' : ''}`}>{solo ? 'THIS ONE!' : 'LOVE IT'}</div>
              <div className="card__info">
                <h3>{card.item.t}</h3>
                <div className="card__meta">
                  {card.item.y ? <span>{card.item.y}</span> : null}
                  <span>{card.episodes ? `${card.episodes} eps · ${fmtMin(card.minutes)}` : fmtMin(card.minutes)}</span>
                  {card.item.g[0] ? <span>{card.item.g[0]}</span> : null}
                  {card.item.cr ? <span className="pill">{card.item.cr.replace(/^\w+\//, '')}</span> : null}
                  {card.item.ir ? <span className="badge badge--imdb">IMDb {card.item.ir.toFixed(1)}</span> : card.item.r ? <span className="star">★ {card.item.r.toFixed(1)}</span> : null}
                </div>
                {card.why ? <p className="card__why">{card.why}</p> : null}
                <p className="card__tap">Tap the card to read the back</p>
              </div>
            </div>
            <CardBack card={card} onFlip={() => setFlipped(false)} />
          </div>
        ) : null}
        {coach ? (
          <button
            className="coach"
            onClick={() => {
              setCoach(false);
              local.set('coach', true);
            }}
          >
            <div>
              <p>
                <b>👉 Swipe right</b> if you'd watch it
              </p>
              <p>
                <b>👈 Swipe left</b> to pass
              </p>
              <p>
                <b>👆 Swipe up</b> {solo ? 'for “this one, right now”' : 'if you love it'}
              </p>
              <p>
                <b>Tap</b> the card for the plot
              </p>
              <span className="btn btn--primary">Got it</span>
            </div>
          </button>
        ) : null}
      </div>

      <div className="deck__btns">
        <button className="round round--undo" disabled={!hist.length} onClick={() => { setHist(hist.slice(0, -1)); setI(Math.max(0, i - 1)); }} aria-label="Undo">
          ↶
        </button>
        <button className="round round--no" onClick={() => commit('no')} aria-label="Nope">
          ✕
        </button>
        <button className="round round--star" onClick={() => commit('star')} aria-label="Love it">
          ★
        </button>
        <button className="round round--yes" onClick={() => commit('yes')} aria-label="Yes">
          ♥
        </button>
        <button
          className="round round--seen"
          onClick={() => {
            if (!card) return;
            toggleSeen(card.item.id);
            commit('no');
          }}
          aria-label="Seen it"
        >
          👁
        </button>
      </div>
    </div>
  );
}

function Results({
  deck,
  votes,
  players,
  onWinner,
  onShowdown,
  onOvertime,
  onRestart,
}: {
  deck: Card[];
  votes: Record<string, Dir>[];
  players: string[];
  onWinner: (c: Card) => void;
  onShowdown: (pool: Card[]) => void;
  onOvertime: () => void;
  onRestart: () => void;
}) {
  const multi = players.length > 1;
  const tally = deck.map((c) => {
    const vs = votes.map((v) => v[c.item.id]);
    const yes = vs.filter((d) => d === 'yes' || d === 'star').length;
    const stars = vs.filter((d) => d === 'star').length;
    return { c, yes, stars, all: yes === players.length };
  });
  const matches = tally.filter((t) => t.all).sort((x, y) => y.stars - x.stars || y.c.score - x.c.score);
  const someone = tally.filter((t) => t.yes > 0).sort((x, y) => y.yes - x.yes || y.stars - x.stars || y.c.score - x.c.score);

  useEffect(() => {
    if (matches.length === 1) {
      const t = setTimeout(() => onWinner(matches[0].c), 1300);
      return () => clearTimeout(t);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (matches.length === 1)
    return (
      <div className="pick pick--center">
        <div className="match-burst">💥</div>
        <h2>{multi ? "It's a match!" : 'Only one survivor!'}</h2>
        <p className="muted">{multi ? 'Everybody said yes to exactly one.' : 'Easy decision.'}</p>
      </div>
    );

  if (matches.length > 1)
    return (
      <div className="pick results">
        <h2>{multi ? `${matches.length} matches!` : `${matches.length} keepers`}</h2>
        <p className="muted">{multi ? 'Everyone liked these. Time for a showdown.' : 'Narrow it down head-to-head.'}</p>
        <div className="results__grid">
          {matches.slice(0, 6).map((t) => (
            <div key={t.c.item.id} className="results__card">
              <Poster id={t.c.item.id} title={t.c.item.t} has={!!t.c.item.p} w={360} />
              {t.stars ? <span className="results__stars">{'★'.repeat(t.stars)}</span> : null}
            </div>
          ))}
        </div>
        <button className="btn btn--primary btn--lg btn--block" onClick={() => onShowdown(matches.slice(0, 4).map((t) => t.c))}>
          ⚔️ Start the showdown
        </button>
      </div>
    );

  if (multi && someone.length)
    return (
      <div className="pick results">
        <h2>No perfect match 😬</h2>
        <p className="muted">But these got votes. Settle it head-to-head, or deal a fresh round.</p>
        <div className="results__list">
          {someone.slice(0, 5).map((t) => (
            <div key={t.c.item.id} className="results__line">
              <Poster id={t.c.item.id} title={t.c.item.t} has={!!t.c.item.p} w={180} />
              <span>
                <b>{t.c.item.t}</b>
                <small>
                  {players.filter((_, i) => ['yes', 'star'].includes(votes[i][t.c.item.id])).join(', ')} said yes
                </small>
              </span>
            </div>
          ))}
        </div>
        <div className="q__foot q__foot--stack">
          {someone.length >= 2 ? (
            <button className="btn btn--primary btn--lg btn--block" onClick={() => onShowdown(someone.slice(0, 4).map((t) => t.c))}>
              ⚔️ Showdown with these
            </button>
          ) : (
            <button className="btn btn--primary btn--lg btn--block" onClick={() => onWinner(someone[0].c)}>
              Fine, we'll watch it
            </button>
          )}
          <button className="btn btn--block" onClick={onOvertime}>
            🔄 Overtime: deal 6 new ones
          </button>
        </div>
      </div>
    );

  return (
    <div className="pick pick--center">
      <div className="empty__big">🙈</div>
      <h2>Tough crowd!</h2>
      <p className="muted">Zero yeses. We're heading into overtime with fresh picks.</p>
      <div className="q__foot q__foot--stack">
        <button className="btn btn--primary btn--lg btn--block" onClick={onOvertime}>
          🔄 Overtime
        </button>
        <button className="btn btn--ghost btn--block" onClick={onRestart}>
          Change my answers
        </button>
      </div>
    </div>
  );
}

function Winner({ card, via, onAgain, onRestart }: { card: Card; via: string; onAgain: () => void; onRestart: () => void }) {
  const { config, list } = useStore();
  const [fire, setFire] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [sting, setSting] = useState(true);
  useEffect(() => {
    if (sting) return;
    saveWinner(card.item.id);
    const t1 = setTimeout(() => setRevealed(true), 450);
    const t2 = setTimeout(() => setFire(Date.now()), 700);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [card.item.id, sting]);
  const headline = via === 'star' ? 'Love at first swipe' : via === 'slot' ? 'The machine has spoken' : via === 'match' ? 'Everybody agrees' : 'Now showing on MikeFlix';
  return (
    <div className="pick winner">
      {sting ? <Sting onDone={() => setSting(false)} /> : null}
      <Confetti fire={fire} />
      <p className="eyebrow">{headline}</p>
      <div className={`winner__flip ${revealed ? 'is-revealed' : ''}`}>
        <div className="winner__back">?</div>
        <div className="winner__front">
          <Poster id={card.item.id} title={card.item.t} has={!!card.item.p} w={720} />
        </div>
      </div>
      <h1 className="winner__title">{card.item.t}</h1>
      <p className="winner__meta">
        {[card.item.y, card.episodes ? `${card.episodes} episodes · ${fmtMin(card.minutes)}` : fmtMin(card.minutes), card.item.g.slice(0, 2).join(' / ')].filter(Boolean).join(' · ')}
      </p>
      {card.why ? <p className="winner__why">{card.why}</p> : null}
      {card.pairsWith ? <p className="winner__pairs">🥂 {card.pairsWith}</p> : null}
      <div className="winner__btns">
        <button className="btn btn--primary btn--lg btn--block" onClick={() => play(plexLink(config.machineId, card.item.id))}>
          ▶ Play
        </button>
        <div className="winner__row">
          <button className="btn" onClick={() => openTitle(card.item.id)}>
            Details
          </button>
          <button className="btn" onClick={() => toggleList(card.item.id)}>
            {list.includes(card.item.id) ? '★ Saved' : '☆ Save'}
          </button>
          <button className="btn" onClick={onAgain}>
            {via === 'slot' ? '🎰 Spin again' : '🔄 Again'}
          </button>
        </div>
        {via === 'slot' ? (
          <button className="link center" onClick={onRestart}>
            Or answer a few questions instead →
          </button>
        ) : (
          <button className="link center" onClick={() => go('')}>
            Back home
          </button>
        )}
      </div>
    </div>
  );
}

/** One-armed bandit: a reel of posters that spins and lands on a pick
 * suited to the time of day. */
function Slot({ items, onDone, onBack }: { items: Item[]; onDone: (c: Card) => void; onBack: () => void }) {
  const reel = useMemo(() => {
    const a = quickAnswers();
    const deck = buildDeck(items, a, 24);
    return deck.length ? deck : buildDeck(items, { ...a, minutes: 999 }, 24);
  }, [items]);
  const [spinning, setSpinning] = useState(false);
  const [offset, setOffset] = useState(0);
  const ITEM = 300;
  const spin = () => {
    if (spinning || !reel.length) return;
    setSpinning(true);
    if (navigator.vibrate) navigator.vibrate([10, 50, 10, 50, 10, 50, 10]);
    requestAnimationFrame(() => setOffset((reel.length - 1) * ITEM));
    setTimeout(() => onDone(reel[reel.length - 1]), 3500);
  };
  return (
    <div className="pick slot">
      <div className="deck__top">
        <button className="qbar__back" onClick={onBack} aria-label="Back">
          ←
        </button>
        <span className="deck__who">Feeling lucky</span>
        <span />
      </div>
      <div className="slot__machine">
        <div className="slot__lights" />
        <div className="slot__window">
          <div className="slot__reel" style={{ transform: `translateY(-${offset}px)`, transition: spinning ? 'transform 3.3s cubic-bezier(.12,.75,.18,1)' : 'none' }}>
            {reel.map((c, i) => (
              <div key={c.item.id + i} className="slot__cell" style={{ height: ITEM }}>
                <Poster id={c.item.id} title={c.item.t} has={!!c.item.p} w={360} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="muted center">{spinning ? 'Spinning…' : 'Tuned to the time of day. Pull the lever.'}</p>
      <button className={`lever ${spinning ? 'is-pulled' : ''}`} onClick={spin} disabled={spinning}>
        <span className="lever__ball" />
        {spinning ? '…' : 'PULL'}
      </button>
    </div>
  );
}
