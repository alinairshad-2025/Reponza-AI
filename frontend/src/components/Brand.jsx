// The two brand pieces that come from the product's own idea (a highlighter pen):
// <Marker> paints a hand-drawn highlighter stroke behind a few words, <Wordmark> is the logo text
// with three small marker bars (green, amber, rose = the three confidence levels) underneath.
const STROKES = [
  "M3 13 C 14 7, 30 14, 52 10 S 88 12, 97 8 L 98 19 C 80 22, 56 17, 34 21 S 9 20, 2 21 Z",
  "M2 12 C 18 9, 34 13, 55 9 S 90 11, 98 9 L 97 20 C 78 21, 60 19, 38 21 S 10 22, 3 20 Z",
  "M3 10 C 20 12, 38 7, 58 11 S 86 8, 98 11 L 97 21 C 82 19, 58 22, 36 19 S 12 22, 2 19 Z",
];

export function Marker({ children, variant = 0 }) {
  return (
    <span className="marker">
      <svg className="marker-ink" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d={STROKES[variant % STROKES.length]} fill="#FFD540" fillOpacity="0.7" />
      </svg>
      <span className="marker-text">{children}</span>
    </span>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      Reponza
      <i className="tri" aria-hidden="true"><b /><b /><b /></i>
    </span>
  );
}

// A thin bar in marker yellow. With a value it fills up; without one it sweeps (we do not know how long it takes).
export function MarkerProgress({ done, total, label }) {
  const known = total > 0;
  return (
    <div className={`progressline${known ? "" : " indeterminate"}`} role="progressbar" aria-label={label}
         aria-valuemin={0} aria-valuemax={known ? total : undefined} aria-valuenow={known ? done : undefined}>
      <span style={known ? { width: `${Math.min(100, (done / total) * 100)}%` } : undefined} />
    </div>
  );
}
