import { useCallback, useEffect, useRef, useState } from "react";
import Matter from "matter-js";
import Mascot from "./Mascot.jsx";
import PhysicsClock from "./PhysicsClock.jsx";

// Small letter tiles for the languages Reponza deals with (own simple tiles, not the official logos).
const LANGS = [
  ["PY", "#3776ab"], ["JS", "#f0d41c", "#111"], ["TS", "#3178c6"], ["JSX", "#61dafb", "#111"], ["JAVA", "#e76f00"], ["GO", "#00add8"], ["RS", "#b7410e"],
  ["C++", "#00599c"], ["C#", "#68217a"], ["PHP", "#777bb4"], ["RB", "#cc342d"], ["SQL", "#336791"], ["HTML", "#e34f26"], ["CSS", "#1572b6"],
];

// Today's date and a ticking clock, shown above the big headline.
// Big letters that fall and pile up on the floor when the visitor scrolls to the end of the page.
const PILE_WORD = ["R", "E", "P", "O", "N", "Z", "A", "A", "I"];
const PILE_COLORS = [["#7c5cff", "#fff"], ["#3ec6ff", "#0b0b0d"], ["#5ff0a3", "#0b0b0d"], ["#ffd166", "#0b0b0d"], ["#ff8a3d", "#fff"], ["#ff5c8a", "#fff"]];

function LetterPile() {
  const boxRef = useRef(null);
  const tiles = useRef([]);
  const bodies = useRef([]);
  const staticMode = useRef(
    typeof window === "undefined" || !("IntersectionObserver" in window) || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  ).current;
  const [seen, setSeen] = useState(false); // the box has been scrolled into view
  const [round, setRound] = useState(0);   // bump to drop the letters again

  useEffect(() => {
    const box = boxRef.current;
    if (staticMode || !box) return undefined;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold: 0.35 });
    io.observe(box);
    return () => io.disconnect();
  }, [staticMode]);

  useEffect(() => {
    if (staticMode || !seen) return undefined;
    const box = boxRef.current;
    const { Engine, Bodies, Body, Composite, Runner, Events } = Matter;
    const W = box.clientWidth;
    const H = box.clientHeight;
    const size = Math.round(Math.min(190, Math.max(70, W * 0.13)));
    box.style.setProperty("--s", `${size}px`);

    const engine = Engine.create({ enableSleeping: true });
    engine.gravity.y = 1.35;
    const wall = (x, y, w, h) => Bodies.rectangle(x, y, w, h, { isStatic: true });
    Composite.add(engine.world, [wall(W / 2, H + 30, W * 3, 60), wall(-30, H / 2, 60, H * 12), wall(W + 30, H / 2, 60, H * 12)]);

    bodies.current = [];
    tiles.current.forEach((el) => { if (el) el.style.visibility = "hidden"; });
    const timers = PILE_WORD.map((_, i) => setTimeout(() => {
      const b = Bodies.rectangle(size + Math.random() * (W - size * 2), -size, size, size, {
        restitution: 0.3, friction: 0.5, frictionAir: 0.012, chamfer: { radius: size * 0.18 }, angle: (Math.random() - 0.5) * 1.2,
      });
      Body.setAngularVelocity(b, (Math.random() - 0.5) * 0.12);
      bodies.current[i] = b;
      Composite.add(engine.world, b);
      if (tiles.current[i]) tiles.current[i].style.visibility = "visible";
    }, 260 + i * 240));

    Events.on(engine, "afterUpdate", () => {
      bodies.current.forEach((b, i) => {
        const el = tiles.current[i];
        if (b && el) el.style.transform = `translate3d(${b.position.x - size / 2}px, ${b.position.y - size / 2}px, 0) rotate(${b.angle}rad)`;
      });
    });
    const runner = Runner.create();
    Runner.run(runner, engine);

    let timer = 0;
    const onResize = () => { clearTimeout(timer); timer = setTimeout(() => { if (Math.abs(box.clientWidth - W) > 40) setRound((r) => r + 1); }, 300); };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      clearTimeout(timer);
      timers.forEach(clearTimeout);
      Runner.stop(runner);
      Composite.clear(engine.world, false);
      Engine.clear(engine);
    };
  }, [seen, round, staticMode]);

  // Click a letter to make it jump.
  const poke = (i) => {
    const b = bodies.current[i];
    if (!b) return;
    Matter.Sleeping.set(b, false);
    Matter.Body.setVelocity(b, { x: (Math.random() - 0.5) * 10, y: -16 });
    Matter.Body.setAngularVelocity(b, (Math.random() - 0.5) * 0.3);
  };

  return (
    <section className={`lp-pile${staticMode ? " is-static" : ""}`} aria-label="Falling letters">
      <div ref={boxRef} className="lp-pile-box">
        <div className="lp-pile-letters" role="img" aria-label="The letters R E P O N Z A A I">
          {PILE_WORD.map((ch, i) => (
            <span key={i} ref={(el) => { tiles.current[i] = el; }} className="lp-tile" aria-hidden="true" onPointerDown={() => poke(i)}
                  style={{ background: PILE_COLORS[i % PILE_COLORS.length][0], color: PILE_COLORS[i % PILE_COLORS.length][1] }}>{ch}</span>
          ))}
        </div>
        {!staticMode && (
          <button type="button" className="lp-again" onClick={() => setRound((r) => r + 1)}>↻ Drop again</button>
        )}
      </div>
    </section>
  );
}

function LiveDate() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const date = now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const time = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" });
  return (
    <p className="lp-meta">
      <span>Today</span>
      <time className="lp-date" dateTime={now.toISOString()}>{date}</time>
      <span className="lp-clock" aria-hidden="true"><i className="lp-live" />{time}</span>
    </p>
  );
}

function LanguageMarquee() {
  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [paused, setPaused] = useState(!!reduced);
  return (
    <section className="lp-marq" aria-label="Languages">
      <div className="lp-marq-in">
        <p className="lp-marq-cap">Works with the languages you already use</p>
        <div className="lp-marq-row">
          <div className="lp-marq-view">
            <div className={`lp-marq-track${paused ? " is-paused" : ""}`} aria-hidden="true">
              {[0, 1].map((k) => (
                <ul key={k}>
                  {LANGS.map(([name, bg, fg]) => (
                    <li key={name} title={name}><b style={{ background: bg, color: fg || "#fff" }}>{name}</b></li>
                  ))}
                </ul>
              ))}
            </div>
          </div>
          <button type="button" className="lp-pause" aria-pressed={paused}
                  aria-label={paused ? "Play the language strip" : "Pause the language strip"} onClick={() => setPaused((v) => !v)}>
            {paused
              ? <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M3 1.5l7 4.5-7 4.5z" fill="currentColor" /></svg>
              : <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M3 1.5h2v9H3zM7 1.5h2v9H7z" fill="currentColor" /></svg>}
          </button>
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  { n: "01", title: "Paste a repo", text: "Give a public GitHub link or drop a ZIP. Reponza reads the files and gets ready.", k: -6, spin: -22 },
  { n: "02", title: "Ask anything", text: "“Who can add a book?” “Where is login handled?” Ask like you would ask a senior.", k: 4, spin: 14 },
  { n: "03", title: "Check the proof", text: "Every sentence points to exact lines in the code, so you can see it for yourself.", k: -4, spin: 24 },
];

// Keycaps that spell "REPONZA AI". --r = tilt, --y = lift, --c1/--c2 = the tint of the key's edge.
const ROW1 = ["R", "E", "P", "O", "N", "Z", "A"].map((ch, i) => ({
  id: `a${i}`, ch, r: [-5, 3, -2, 4, -3, 2, -4][i], y: [0, -8, 5, -5, 3, -10, 0][i],
  c: [["#7c5cff", "#3ec6ff"], ["#3ec6ff", "#5ff0a3"], ["#ff8a3d", "#ff5c8a"], ["#ffd166", "#ff8a3d"], ["#5ff0a3", "#3ec6ff"], ["#a78bfa", "#ff5c8a"], ["#3ec6ff", "#7c5cff"]][i],
}));
const ROW2 = [
  { id: "b0", ch: "A", r: 3, y: 0, c: ["#ff5c8a", "#ffd166"] },
  { id: "b1", ch: "I", r: -4, y: -6, c: ["#5ff0a3", "#ffd166"] },
  { id: "b2", ch: "</>", r: 2, y: 4, c: ["#7c5cff", "#3ec6ff"], code: true, hot: ["/", "<", ">", "."] },
];
const ALL_KEYS = [...ROW1, ...ROW2];

const NOTES = [262, 294, 330, 392, 440, 523, 587, 659, 784]; // one note per key
const BUBBLE = { idle: "Hi, I’m Panda! Play with me?", watch: "Watch closely!", play: "Your turn!", cheer: "Yes! Here comes more…", over: "Oh no…" };
const randomKey = () => ALL_KEYS[Math.floor(Math.random() * ALL_KEYS.length)].id;

function useBeep() {
  const ctx = useRef(null);
  return useCallback((freq, ms = 200, type = "sine", vol = 0.12) => {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx.current = ctx.current || new AC();
      const c = ctx.current;
      if (c.state === "suspended") c.resume();
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + ms / 1000);
      o.connect(g); g.connect(c.destination);
      o.start(); o.stop(c.currentTime + ms / 1000);
    } catch { /* sound is optional */ }
  }, []);
}

// The keycaps are a memory game: watch the keys light up, then copy the order (click them or type the letters).
function KeysStage() {
  const [phase, setPhase] = useState("idle"); // idle | watch | play | cheer | over
  const [mood, setMood] = useState("idle");
  const [level, setLevel] = useState(0);
  const [best, setBest] = useState(() => { try { return Number(localStorage.getItem("reponza.keysBest")) || 0; } catch { return 0; } });
  const [lit, setLit] = useState({});
  const [down, setDown] = useState({});
  const [shake, setShake] = useState(false);
  const [sound, setSound] = useState(true);
  const beep = useBeep();
  const seq = useRef([]);
  const pos = useRef(0);
  const phaseRef = useRef("idle");
  const soundRef = useRef(true);
  const timers = useRef([]);
  soundRef.current = sound;

  const later = (fn, ms) => { timers.current.push(setTimeout(fn, ms)); };
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  const go = (p) => { phaseRef.current = p; setPhase(p); };
  const flash = (id, ms = 320) => {
    setLit((l) => ({ ...l, [id]: true }));
    if (soundRef.current) beep(NOTES[ALL_KEYS.findIndex((k) => k.id === id)]);
    later(() => setLit((l) => ({ ...l, [id]: false })), ms);
  };

  const watch = () => {
    go("watch"); setMood("reading"); pos.current = 0;
    const gap = Math.max(260, 580 - seq.current.length * 24); // gets faster
    seq.current.forEach((id, i) => later(() => flash(id, gap * 0.7), 700 + i * gap));
    later(() => { go("play"); setMood("idle"); }, 700 + seq.current.length * gap);
  };
  const start = () => {
    clearTimers(); setLit({});
    seq.current = [randomKey()]; setLevel(1); watch();
  };

  const press = (id, byLetter = false) => {
    const k = ALL_KEYS.find((x) => x.id === id);
    if (phaseRef.current !== "play") { if (phaseRef.current === "idle" || phaseRef.current === "over") flash(id, 200); return; }
    const want = ALL_KEYS.find((x) => x.id === seq.current[pos.current]);
    const ok = byLetter ? want.ch === k.ch : want.id === id;
    if (!ok) {
      const score = seq.current.length - 1;
      if (score > best) { setBest(score); try { localStorage.setItem("reponza.keysBest", String(score)); } catch { /* ignore */ } }
      setLevel(score); go("over"); setMood("oops"); setShake(true);
      if (soundRef.current) beep(110, 450, "sawtooth", 0.1);
      later(() => setShake(false), 480);
      later(() => setMood("idle"), 1400);
      return;
    }
    flash(want.id, 240);
    pos.current += 1;
    if (pos.current === seq.current.length) {
      go("cheer"); setMood("happy");
      later(() => { seq.current.push(randomKey()); setLevel(seq.current.length); watch(); }, 950);
    }
  };

  // Typing on the real keyboard plays too.
  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => {
    const onKey = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "")) return;
      const hit = ALL_KEYS.find((k) => k.ch.toLowerCase() === e.key.toLowerCase() || k.hot?.includes(e.key));
      if (!hit) return;
      if (hit.hot) e.preventDefault();
      setDown((d) => ({ ...d, [hit.id]: true }));
      later(() => setDown((d) => ({ ...d, [hit.id]: false })), 140);
      pressRef.current(hit.id, true);
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); clearTimers(); };
  }, []);

  const renderKey = (k) => (
    <span key={k.id} className={`key${down[k.id] ? " down" : ""}${lit[k.id] ? " lit" : ""}${k.code ? " key-code" : ""}`}
          style={{ "--r": `${k.r}deg`, "--y": `${k.y}px`, "--c1": k.c[0], "--c2": k.c[1] }}
          onPointerDown={() => { setDown((d) => ({ ...d, [k.id]: true })); press(k.id, false); }}
          onPointerUp={() => setDown((d) => ({ ...d, [k.id]: false }))} onPointerLeave={() => setDown((d) => ({ ...d, [k.id]: false }))}>
      <span className="cap">{k.ch}</span>
    </span>
  );

  const status = {
    idle: "Watch the keys light up, then copy them in the same order. Click the keys or type the letters.",
    watch: "Watch carefully…",
    play: "Your turn!",
    cheer: "Nice! One more key coming…",
    over: level > 0 && level >= best ? `Oops! You reached level ${level}. That's your best!` : `Oops! You reached level ${level}.`,
  }[phase];

  return (
    <section className="lp-stage" aria-label="Reponza AI memory game">
      <div className="lp-stage-in">
        <div className="lp-game">
          <div className="lp-hud">
            <span>Level<b>{level}</b></span>
            <span>Best<b>{best}</b></span>
            <button type="button" className="lp-sound" aria-pressed={!sound} onClick={() => setSound((s) => !s)}>{sound ? "Sound on" : "Sound off"}</button>
          </div>
          <div className={`lp-keys${shake ? " is-wrong" : ""}`} role="group" aria-label="Reponza AI keys">
            <div className="lp-row">{ROW1.map(renderKey)}</div>
            <div className="lp-row lp-row2">{ROW2.map(renderKey)}
              <svg className="lp-pointer" viewBox="0 0 24 24" width="40" height="40" aria-hidden="true">
                <path d="M4 2l15 9.5-6.4 1.6 3.4 6.6-3 1.5-3.4-6.6L4 19z" fill="#111" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
          <p className="lp-status" aria-live="polite">{status}</p>
          <button type="button" className="lp-btn lp-dark lp-big" onClick={start}>{phase === "idle" ? "Start game" : phase === "over" ? "Play again" : "Restart"}</button>
        </div>
        <div className="lp-panda-big">
          <div className="lp-bubble" key={phase}>{BUBBLE[phase]}</div>
          <Mascot mood={mood} size={230} look title="Panda, your guide" />
        </div>
      </div>
      <div className="lp-panda-peek" aria-hidden="true"><Mascot mood="reading" size={96} /></div>
      <div className="lp-panda-tiny" aria-hidden="true"><Mascot mood="happy" size={70} /></div>
    </section>
  );
}

// "How it works": the three step cards drop in one after the other, hold for a moment, fall away,
// and a Get started button takes their place. It replays every time the section scrolls back into view.
function StepsStack({ onEnter }) {
  const stageRef = useRef(null);
  const phaseRef = useRef("idle");
  const [phase, setPhase] = useState("idle"); // idle | stack | fall | cta | static
  useEffect(() => {
    const el = stageRef.current;
    const reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!el || reduced || !("IntersectionObserver" in window)) { setPhase("static"); return undefined; }
    let timers = [];
    const go = (p) => { phaseRef.current = p; setPhase(p); };
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    const io = new IntersectionObserver(([e]) => {
      if (e.intersectionRatio >= 0.45 && phaseRef.current === "idle") {
        go("stack");
        timers.push(setTimeout(() => go("fall"), 3800), setTimeout(() => go("cta"), 4900));
      } else if (e.intersectionRatio === 0 && phaseRef.current !== "idle") { clear(); go("idle"); }
    }, { threshold: [0, 0.45] });
    io.observe(el);
    return () => { io.disconnect(); clear(); };
  }, []);

  return (
    <section id="how" className="lp-section">
      <p className="lp-label">How it works</p>
      <h2 className="lp-h2">Three steps. <br />No digging.</h2>
      <div ref={stageRef} className={`lp-stack is-${phase}`}>
        {STEPS.map((s, i) => (
          <article key={s.n} className="lp-scard" style={{ "--i": i, "--k": s.k, "--spin": s.spin }}>
            <span className="lp-snum">{s.n}</span>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
          </article>
        ))}
        <div className="lp-getwrap">
          <p className="lp-getline">Your first question is one paste away.</p>
          <button type="button" className="lp-get" onClick={() => onEnter("signup")}>
            <span className="lp-get-mark" aria-hidden="true"><Mascot size={40} /></span>
            <span className="lp-get-text"><b>Get started</b><small>Open Reponza and ask your first question</small></span>
          </button>
        </div>
      </div>
    </section>
  );
}

const LEVELS = [
  { tone: "high", label: "High confidence", text: "The code says it directly. The lines are right there." },
  { tone: "medium", label: "Medium confidence", text: "It follows from the code, but nothing states it outright." },
  { tone: "low", label: "Low confidence", text: "The evidence is thin. Panda tells you so instead of guessing." },
];

export default function Landing({ onEnter, theme, onToggleTheme }) {
  // Log in / Sign up are placeholders until the auth pages exist: for now they open the app.
  return (
    <div className="lp">
      <header className="lp-nav">
        <div className="lp-nav-in">
          <a className="lp-logo" href="#top" aria-label="Reponza home"><Mascot size={34} /><b>Reponza<span>.</span></b></a>
          <nav className="lp-links" aria-label="Sections">
            <a href="#how">How it works</a>
            <a href="#trust">Confidence</a>
            <a href="#start">Get started</a>
          </nav>
          <div className="lp-actions">
            <button type="button" className="lp-text" onClick={() => onEnter("login")}>Sign in</button>
            <button type="button" className="lp-btn lp-dark lp-sm" onClick={() => onEnter("signup")}>Sign up</button>
            <button type="button" className="lp-round" onClick={onToggleTheme}
                    aria-label={theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"}>
              {theme === "dark" ? "☀" : "☾"}
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        <section className="lp-hero">
          <LiveDate />
          <h1 className="lp-giant">
            <span className="line" style={{ "--i": 0 }}><span>Read code</span></span>
            <span className="line" style={{ "--i": 1 }}><span>you didn’t</span></span>
            <span className="line" style={{ "--i": 2 }}><span>write<em>.</em></span></span>
          </h1>

          <div className="lp-bottom">
            <div className="lp-copy">
              <p>Paste a GitHub link or a ZIP and ask anything about it. Panda points to the exact lines her answer came from, and tells you how sure she is.</p>
              <div className="lp-cta">
                <button type="button" className="lp-btn lp-dark lp-big" onClick={() => onEnter("signup")}>Try Reponza</button>
                <a className="lp-btn lp-line lp-big" href="#how">See how it works</a>
              </div>
            </div>
            <PhysicsClock />
          </div>
        </section>

        <KeysStage />

        <LanguageMarquee />

        <StepsStack onEnter={onEnter} />

        <section id="trust" className="lp-section">
          <p className="lp-label">Honest answers</p>
          <h2 className="lp-h2">Every sentence<br />tells you how sure it is.</h2>
          <div className="lp-cards">
            {LEVELS.map((l) => (
              <article key={l.tone} className={`lp-card lp-tone lp-${l.tone}`}>
                <span className="lp-pill">{l.label}</span>
                <p>{l.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="start" className="lp-final">
          <h2>Ready when<br />you are.</h2>
          <button type="button" className="lp-btn lp-light lp-big" onClick={() => onEnter("signup")}>Open Reponza</button>
        </section>

        <LetterPile />
      </main>

      <footer className="lp-foot"><span>Reponza<span className="lp-dot">.</span></span><span>Final-year project · 2026</span></footer>
    </div>
  );
}
