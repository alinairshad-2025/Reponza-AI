import { useEffect, useRef } from "react";
import Matter from "matter-js";
import { mascotSrc } from "../mascot.config.js";

// A real clock (shows your local time) whose face is full of tumbling shapes and bits of code.
// The thin orange second hand sweeps through the pile and flicks things around, the panda drops in,
// moving the pointer stirs everything and a click drops one more piece.
const COLORS = ["#7c5cff", "#3ec6ff", "#5ff0a3", "#ffd166", "#ff8a3d", "#ff5c8a"];
const TOKENS = ["{ }", "</>", "=>", "( )", "[ ]", ";", "//", "fn", "==", "&&", "if", "def", "0x", "<T>"];
const MAX_SHAPES = 110;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export default function PhysicsClock() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || /jsdom/i.test(navigator.userAgent)) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const { Engine, Bodies, Body, Composite } = Matter;

    let W = 0, cx = 0, cy = 0, R = 0, u = 0;
    let engine = null, shapes = [], panda = null, timers = [];
    let raf = 0, last = 0, acc = 0, visible = true, resizeTimer = 0;
    let pointer = null;

    const img = new Image();
    let imgOk = false;
    img.onload = () => { imgOk = true; };
    img.src = mascotSrc("idle"); // the white-background picture: it melts into the white clock face

    const makeShape = (x, y) => {
      const r = Math.random();
      const opt = { restitution: 0.35, friction: 0.3, frictionAir: 0.004, angle: rand(0, 6.28) };
      let b;
      if (r < 0.22) { const s = u * rand(0.9, 1.35); b = Bodies.rectangle(x, y, s, s, { ...opt, chamfer: { radius: s * 0.12 } }); b.kind = "poly"; }
      else if (r < 0.42) { b = Bodies.circle(x, y, u * rand(0.5, 0.72), opt); b.kind = "circle"; }
      else if (r < 0.58) { b = Bodies.polygon(x, y, 3, u * rand(0.65, 0.9), opt); b.kind = "poly"; }
      else {
        const text = pick(TOKENS), w = u * (0.55 + 0.38 * text.length), h = u * 0.95;
        b = Bodies.rectangle(x, y, w, h, { ...opt, chamfer: { radius: h * 0.28 } });
        b.kind = "chip"; b.text = text; b.h = h;
      }
      b.color = pick(COLORS);
      b.dark = Math.random() < 0.45;
      return b;
    };
    const addShape = (x, y) => {
      if (!engine) return;
      const b = makeShape(x, y);
      shapes.push(b);
      Composite.add(engine.world, b);
      if (shapes.length > MAX_SHAPES) Composite.remove(engine.world, shapes.shift());
    };
    const spawnPoint = () => [cx + rand(-R * 0.45, R * 0.45), cy - R * 0.72 + rand(-8, 8)];

    const build = () => {
      timers.forEach(clearTimeout);
      timers = [];
      if (engine) { Composite.clear(engine.world, false); Engine.clear(engine); }
      W = canvas.clientWidth || 360;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(W * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx = cy = W / 2; R = W / 2 - 3; u = W * 0.075;

      engine = Engine.create();
      engine.gravity.y = 1;
      const N = 56, t = 60, ring = [];
      for (let k = 0; k < N; k++) { // the round wall is a ring of short static blocks
        const a = (k / N) * Math.PI * 2;
        ring.push(Bodies.rectangle(cx + (R + t / 2) * Math.cos(a), cy + (R + t / 2) * Math.sin(a), ((2 * Math.PI * (R + t / 2)) / N) * 1.4, t,
          { isStatic: true, angle: a + Math.PI / 2, friction: 0.4 }));
      }
      Composite.add(engine.world, ring);
      shapes = [];

      const ps = W * 0.3;
      panda = Bodies.rectangle(cx, cy - R * 0.55, ps * 0.56, ps * 0.86, { chamfer: { radius: ps * 0.25 }, restitution: 0.25, friction: 0.5, density: 0.0015, angle: rand(-0.4, 0.4) });
      panda.size = ps;

      const count = Math.round(W / 7);
      if (reduced) { // no motion: settle everything at once and show the result
        for (let i = 0; i < count; i++) { const [x, y] = spawnPoint(); addShape(x, y + rand(-R * 0.3, R * 0.3)); }
        Composite.add(engine.world, panda);
        for (let i = 0; i < 420; i++) Engine.update(engine, 1000 / 60);
        return;
      }
      for (let i = 0; i < count; i++) timers.push(setTimeout(() => { const [x, y] = spawnPoint(); addShape(x, y); }, 150 + i * 55));
      timers.push(setTimeout(() => Composite.add(engine.world, panda), 900)); // the panda drops in
    };

    const allBodies = () => (panda ? [...shapes, panda] : shapes);

    const secondHandPush = () => {
      const d = new Date();
      const th = ((d.getSeconds() + d.getMilliseconds() / 1000) / 60) * Math.PI * 2;
      const ux = Math.sin(th), uy = -Math.cos(th), nx = Math.cos(th), ny = Math.sin(th);
      for (const b of allBodies()) {
        const rx = b.position.x - cx, ry = b.position.y - cy;
        const along = rx * ux + ry * uy;
        if (along < -R * 0.1 || along > R * 0.9) continue;
        const side = rx * nx + ry * ny;
        const reach = (b.bounds.max.x - b.bounds.min.x) / 2 + 3;
        if (side > -reach && side < reach * 0.6) Body.applyForce(b, b.position, { x: nx * 0.0018 * b.mass, y: ny * 0.0018 * b.mass - 0.0012 * b.mass });
      }
    };

    const roundPath = (verts) => { ctx.beginPath(); verts.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y))); ctx.closePath(); };

    const draw = () => {
      ctx.clearRect(0, 0, W, W);
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
      for (const b of shapes) {
        ctx.fillStyle = b.kind === "chip" && b.dark ? "#18181b" : b.color;
        if (b.kind === "circle") { ctx.beginPath(); ctx.arc(b.position.x, b.position.y, b.circleRadius, 0, Math.PI * 2); ctx.fill(); }
        else { roundPath(b.vertices); ctx.fill(); }
        if (b.kind === "chip") {
          ctx.save(); ctx.translate(b.position.x, b.position.y); ctx.rotate(b.angle);
          ctx.fillStyle = b.dark ? "#fff" : "#0b0b0d"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.font = `700 ${Math.round(b.h * 0.5)}px ui-monospace, "JetBrains Mono", Consolas, monospace`;
          ctx.fillText(b.text, 0, 1); ctx.restore();
        }
      }
      if (panda && panda.position.y > -W) {
        ctx.save(); ctx.translate(panda.position.x, panda.position.y); ctx.rotate(panda.angle);
        if (imgOk) { ctx.globalCompositeOperation = "multiply"; ctx.drawImage(img, -panda.size / 2, -panda.size / 2, panda.size, panda.size); }
        else { ctx.font = `${Math.round(panda.size * 0.7)}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("🐼", 0, 0); }
        ctx.restore();
      }
      ctx.restore();
      // face: ticks, then the hands on top
      ctx.strokeStyle = "#111"; ctx.lineCap = "round";
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2, big = i % 5 === 0, len = big ? R * 0.075 : R * 0.035;
        ctx.lineWidth = big ? 3 : 1.2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.sin(a) * (R - 2), cy - Math.cos(a) * (R - 2));
        ctx.lineTo(cx + Math.sin(a) * (R - 2 - len), cy - Math.cos(a) * (R - 2 - len));
        ctx.stroke();
      }
      ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      const d = new Date(), s = d.getSeconds() + d.getMilliseconds() / 1000, m = d.getMinutes() + s / 60, h = (d.getHours() % 12) + m / 60;
      const hand = (ang, len, w, color, tail = 0) => {
        ctx.strokeStyle = color; ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(cx - Math.sin(ang) * tail, cy + Math.cos(ang) * tail); ctx.lineTo(cx + Math.sin(ang) * len, cy - Math.cos(ang) * len); ctx.stroke();
      };
      hand((h / 12) * Math.PI * 2, R * 0.46, Math.max(5, R * 0.035), "#111");
      hand((m / 60) * Math.PI * 2, R * 0.68, Math.max(4, R * 0.028), "#111");
      hand((s / 60) * Math.PI * 2, R * 0.9, 2, "#ff8a5c", R * 0.14);
      ctx.fillStyle = "#ff8a5c"; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
    };

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (!visible) { last = now; return; }
      const dt = Math.min(50, now - (last || now));
      last = now;
      if (!reduced) {
        acc += dt;
        let n = 0;
        while (acc >= 1000 / 60 && n < 3) { secondHandPush(); Engine.update(engine, 1000 / 60); acc -= 1000 / 60; n++; }
        if (n === 3) acc = 0;
      }
      draw();
    };

    // stir the pile with the pointer, click to drop one more piece
    const local = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * W]; };
    const onMove = (e) => {
      const [x, y] = local(e);
      if (pointer && !reduced) {
        const dx = x - pointer[0], dy = y - pointer[1], reach = W * 0.2;
        for (const b of allBodies()) {
          if (Math.hypot(b.position.x - x, b.position.y - y) < reach) Body.setVelocity(b, { x: b.velocity.x + clamp(dx * 0.12, -7, 7), y: b.velocity.y + clamp(dy * 0.12, -7, 7) });
        }
      }
      pointer = [x, y];
    };
    const onLeave = () => { pointer = null; };
    const onDown = (e) => { const [x, y] = local(e); if (!reduced && Math.hypot(x - cx, y - cy) < R) addShape(x, y); };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown);

    const io = "IntersectionObserver" in window ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; }) : null;
    io?.observe(canvas);
    const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (Math.abs(canvas.clientWidth - W) > 24) build(); }, 250); };
    window.addEventListener("resize", onResize);

    build();
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      clearTimeout(resizeTimer);
      io?.disconnect();
      window.removeEventListener("resize", onResize);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      if (engine) { Composite.clear(engine.world, false); Engine.clear(engine); }
    };
  }, []);

  return (
    <div className="lp-pclock">
      <canvas ref={canvasRef} role="img" aria-label="A clock showing the current time, its face filling up with colourful shapes, bits of code and a panda" />
      <p className="lp-pclock-hint">Poke the clock · click to drop more</p>
    </div>
  );
}
