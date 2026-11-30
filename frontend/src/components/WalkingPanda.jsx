import { useEffect, useRef, useState } from "react";
import Mascot from "./Mascot.jsx";

// Panda strolls back and forth along the ground at the bottom of the start page, stops now and then, and
// walks faster while a project is loading. Click him for a little jump. (Not used inside the chat.)
const POKES = ["Hehe!", "Boop!", "That tickles!", "Hi again!"];

export default function WalkingPanda({ mood = "idle", bubble = "", busy = false }) {
  const stageRef = useRef(null);
  const walkerRef = useRef(null);
  const busyRef = useRef(busy);
  const pokeTimer = useRef(0);
  const [poke, setPoke] = useState("");
  const [hop, setHop] = useState(false);
  busyRef.current = busy;

  useEffect(() => {
    const stage = stageRef.current;
    const walker = walkerRef.current;
    if (!stage || !walker) return undefined;
    const reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const bounds = () => Math.max(0, stage.clientWidth - walker.offsetWidth);
    let x = bounds() * 0.5, dir = 1, target = x, walking = false, last = 0, raf = 0;
    let pauseUntil = performance.now() + 1500;
    const place = () => { walker.style.transform = `translateX(${x}px)`; walker.style.setProperty("--dir", String(dir)); };
    place();
    if (reduced) return undefined;

    const pickTarget = () => {
      const max = bounds();
      let t = max * (0.04 + Math.random() * 0.92);
      if (Math.abs(t - x) < 140) t = x < max / 2 ? Math.min(max, x + 240) : Math.max(0, x - 240);
      return t;
    };
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      if (now < pauseUntil) {
        if (walking) { walking = false; walker.classList.remove("is-walking"); }
        return;
      }
      if (!walking) {
        target = pickTarget();
        dir = target > x ? 1 : -1;
        walking = true;
        walker.classList.add("is-walking");
      }
      const step = (busyRef.current ? 190 : 75) * dt * dir;
      if ((dir === 1 && x + step >= target) || (dir === -1 && x + step <= target)) {
        x = target;
        pauseUntil = now + 1400 + Math.random() * 2600;
      } else {
        x += step;
      }
      x = Math.max(0, Math.min(bounds(), x));
      place();
    };
    const onResize = () => { x = Math.max(0, Math.min(bounds(), x)); place(); };
    window.addEventListener("resize", onResize);
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); };
  }, []);

  useEffect(() => () => clearTimeout(pokeTimer.current), []);
  const onPoke = () => {
    setPoke(POKES[Math.floor(Math.random() * POKES.length)]);
    setHop(false);
    requestAnimationFrame(() => setHop(true));
    clearTimeout(pokeTimer.current);
    pokeTimer.current = setTimeout(() => { setPoke(""); setHop(false); }, 1500);
  };

  return (
    <div className="wp-floor">
      <div ref={stageRef} className="wp-stage">
        <div ref={walkerRef} className={`wp-walker${hop ? " is-hop" : ""}`} onPointerDown={onPoke}>
          <p className="bubble wp-bubble" role="status" key={poke || bubble}>{poke || bubble}</p>
          <div className="wp-flip"><div className="wp-body"><Mascot mood={mood} size={118} title="Panda, your guide" /></div></div>
          <span className="wp-shadow" aria-hidden="true" />
        </div>
      </div>
      <div className="wp-ground" aria-hidden="true" />
    </div>
  );
}
