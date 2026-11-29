import { useEffect, useRef, useState } from "react";
import { BRAND, mascotSrc } from "../mascot.config.js";

// Panda: the Reponza mascot. A cat who reads code through round glasses, marks lines with a
// highlighter and has a curly-brace tail. Colours are fixed so Panda looks the same in both themes.
const BODY = "#4A5FE0", OUTLINE = "#232F8A", LIGHT = "#EEF1FF", INK = "#141A2C", PINK = "#FF9DB1", NOSE = "#FF7A93", MARK = "#FFD84D";

function Eyes({ mood }) {
  if (mood === "happy") {
    return (
      <g fill="none" stroke={INK} strokeWidth="4.5" strokeLinecap="round">
        <path d="M67 86 Q76 74 85 86" /><path d="M115 86 Q124 74 133 86" />
      </g>
    );
  }
  const r = mood === "oops" ? 6.5 : 9;
  const y = mood === "oops" ? 85 : 82;
  return (
    <g className="pupils">
      <circle cx="76" cy={y} r={r} fill={INK} /><circle cx="124" cy={y} r={r} fill={INK} />
      <circle cx="73" cy={y - 4} r="3" fill="#fff" /><circle cx="121" cy={y - 4} r="3" fill="#fff" />
    </g>
  );
}

function Mouth({ mood }) {
  if (mood === "happy") {
    return (
      <g>
        <path d="M91 106 Q100 124 109 106 Z" fill="#7A1F3D" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M95 115 Q100 120 105 115 Q100 111 95 115Z" fill={PINK} />
      </g>
    );
  }
  if (mood === "oops") {
    return <path d="M90 113 Q95 107 100 113 T110 113" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />;
  }
  return <path d="M92 108 Q96 114 100 108 Q104 114 108 108" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />;
}

function FallbackCat({ mood = "idle", size = 120, head = false, look = false, className = "", title }) {
  const viewBox = head ? "34 10 132 132" : "0 0 200 200";
  const ref = useRef(null);

  // With `look`, the pupils follow the pointer (a few pixels at most).
  useEffect(() => {
    if (!look) return undefined;
    let frame = 0;
    const onMove = (e) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 2);
        const len = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, len / 220);
        el.style.setProperty("--lx", ((dx / len) * k).toFixed(2));
        el.style.setProperty("--ly", ((dy / len) * k).toFixed(2));
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(frame); };
  }, [look]);

  return (
    <svg
      ref={ref}
      className={`reppy mood-${mood}${look ? " look" : ""} ${className}`.trim()}
      width={size}
      height={size}
      viewBox={viewBox}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {!head && (
        <g className="tail">
          <path d="M142 158 C170 162 174 142 170 128 C167 116 174 110 186 108 C174 106 167 98 170 86 C173 72 170 60 152 58" fill="none" stroke={OUTLINE} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M142 158 C170 162 174 142 170 128 C167 116 174 110 186 108 C174 106 167 98 170 86 C173 72 170 60 152 58" fill="none" stroke={BODY} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
      {!head && (
        <g>
          <ellipse cx="100" cy="140" rx="50" ry="40" fill={BODY} stroke={OUTLINE} strokeWidth="3" />
          <ellipse cx="100" cy="152" rx="26" ry="22" fill={LIGHT} />
          <ellipse cx="80" cy="177" rx="15" ry="8" fill={LIGHT} stroke={OUTLINE} strokeWidth="3" />
          <ellipse cx="120" cy="177" rx="15" ry="8" fill={LIGHT} stroke={OUTLINE} strokeWidth="3" />
          <ellipse cx="143" cy="150" rx="9" ry="15" transform="rotate(14 143 150)" fill={BODY} stroke={OUTLINE} strokeWidth="3" />
          {/* the highlighter and the line it just marked */}
          <rect x="30" y="176" width="52" height="9" rx="4" fill={MARK} opacity="0.55" />
          <g className="pen" transform="rotate(-24 62 152)">
            <rect x="55" y="112" width="15" height="52" rx="5" fill={MARK} stroke="#B8960A" strokeWidth="2" />
            <rect x="55" y="106" width="15" height="13" rx="4" fill={INK} />
            <rect x="55" y="130" width="15" height="6" fill="#fff" opacity="0.85" />
            <path d="M57 164 L68 164 L66 175 L59 175Z" fill={INK} />
          </g>
          <circle cx="66" cy="150" r="10.5" fill={BODY} stroke={OUTLINE} strokeWidth="3" />
        </g>
      )}
      {/* ears */}
      <g stroke={OUTLINE} strokeWidth="3" strokeLinejoin="round">
        <path d="M48 66 L54 22 L94 46Z" fill={BODY} />
        <path d="M152 66 L146 22 L106 46Z" fill={BODY} />
      </g>
      <path d="M58 54 L60 35 L79 48Z" fill={PINK} />
      <path d="M142 54 L140 35 L121 48Z" fill={PINK} />
      {/* head */}
      <ellipse cx="100" cy="88" rx="58" ry="47" fill={BODY} stroke={OUTLINE} strokeWidth="3" />
      <ellipse cx="100" cy="103" rx="34" ry="24" fill={LIGHT} />
      <ellipse cx="52" cy="102" rx="7" ry="4.5" fill={PINK} opacity="0.65" />
      <ellipse cx="148" cy="102" rx="7" ry="4.5" fill={PINK} opacity="0.65" />
      {/* glasses */}
      <circle cx="76" cy="82" r="20" fill="#fff" />
      <circle cx="124" cy="82" r="20" fill="#fff" />
      <Eyes mood={mood} />
      <path d="M62 71 L70 64 L73 68 L65 76Z" fill={MARK} opacity="0.9" />
      <path d="M110 71 L118 64 L121 68 L113 76Z" fill={MARK} opacity="0.9" />
      <g fill="none" stroke={INK} strokeWidth="4.5" strokeLinecap="round">
        <circle cx="76" cy="82" r="20" /><circle cx="124" cy="82" r="20" />
        <path d="M96 80 Q100 74 104 80" /><path d="M56 78 L47 73" /><path d="M144 78 L153 73" />
      </g>
      {mood === "oops" && (
        <g>
          <path d="M60 57 L88 63" stroke={INK} strokeWidth="3.5" strokeLinecap="round" fill="none" />
          <path d="M140 57 L112 63" stroke={INK} strokeWidth="3.5" strokeLinecap="round" fill="none" />
          <path d="M160 46 Q169 60 160 68 Q151 60 160 46Z" fill="#9AD1FF" stroke="#4B8FD6" strokeWidth="2" strokeLinejoin="round" />
        </g>
      )}
      {/* nose, mouth, whiskers */}
      <path d="M94 96 Q100 92 106 96 Q103 103 100 104 Q97 103 94 96Z" fill={NOSE} />
      <Mouth mood={mood} />
      <g stroke={INK} strokeWidth="2" strokeLinecap="round" opacity="0.5">
        <path d="M68 103 L44 99" /><path d="M68 109 L45 112" /><path d="M132 103 L156 99" /><path d="M132 109 L155 112" />
      </g>
    </svg>
  );
}

// The brand mascot. It shows the pictures from public/mascot/<brand>/ (idle.png is required, happy / reading / oops are
// optional) and falls back to the original SVG cat when they are missing, so the app never shows a broken image.
export default function Mascot(props) {
  const { mood = "idle", size = 120, head = false, look = false, className = "", title } = props;
  const [broken, setBroken] = useState({});
  const ref = useRef(null);

  useEffect(() => {
    if (!look) return undefined;
    let frame = 0;
    const onMove = (e) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 2);
        const len = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, len / 260);
        el.style.setProperty("--lx", ((dx / len) * k).toFixed(2));
        el.style.setProperty("--ly", ((dy / len) * k).toFixed(2));
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(frame); };
  }, [look]);

  if (broken.idle) return <FallbackCat {...props} />;
  const file = broken[mood] || !(BRAND.moods ?? [mood]).includes(mood) ? "idle" : mood;
  const dark = `${file}-dark`; // optional picture made for the dark theme (black background)
  return (
    <span ref={ref} data-nodark={broken[dark] ? "" : undefined}
          className={`mascot mood-${mood}${head ? " mascot-head" : ""}${look ? " look" : ""} ${className}`.trim()}
          style={head ? { width: size, height: size } : { height: Math.round(size * (BRAND.scale ?? 1.45)) }}>
      <img className="m-light" src={mascotSrc(file)} alt={title || ""} aria-hidden={title ? undefined : true} draggable={false}
           onError={() => setBroken((b) => ({ ...b, [file]: true }))} />
      <img className="m-dark" src={mascotSrc(dark)} alt="" aria-hidden="true" draggable={false}
           onError={() => setBroken((b) => ({ ...b, [dark]: true }))} />
    </span>
  );
}
