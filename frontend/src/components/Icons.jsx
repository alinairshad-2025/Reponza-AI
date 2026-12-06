// One small icon set (16px grid, 1.6 stroke) so every icon in the app has the same weight.
const PATHS = {
  chevron: "M6 3.5 L10.5 8 L6 12.5",
  x: "M4 4 L12 12 M12 4 L4 12",
  search: "M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z M10.3 10.3 L14 14",
  send: "M8 13 V3 M3.5 7.5 L8 3 L12.5 7.5",
  copy: "M5.5 5.5h7v8h-7z M3.5 10.5V2.5h7",
  check: "M3 8.5 L6.5 12 L13 4.5",
  sun: "M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z M8 1.5v1.5 M8 13v1.5 M1.5 8H3 M13 8h1.5 M3.4 3.4l1 1 M11.6 11.6l1 1 M3.4 12.6l1-1 M11.6 4.4l1-1",
  moon: "M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z",
  repo: "M3.5 2.5h8.5v10H5a1.5 1.5 0 0 0-1.5 1.5Z M3.5 2.5v11.5 M6.5 5.5h3.5",
  file: "M4 1.5h5.5L12.5 4.5V14.5H4Z M9.5 1.5V4.5H12.5",
  panelLeft: "M2 3h12v10H2Z M6 3v10",
  panelRight: "M2 3h12v10H2Z M10 3v10",
  code: "M5.5 4.5 L2 8 L5.5 11.5 M10.5 4.5 L14 8 L10.5 11.5",
  box: "M2.5 5l5.5-2.5L13.5 5v6L8 13.5 2.5 11Z M2.5 5L8 7.5 13.5 5 M8 7.5v6",
  link: "M6.5 9.5l3-3 M5 8L3.8 9.2a2.5 2.5 0 0 0 3.5 3.5L8.5 11.5 M11 8l1.2-1.2a2.5 2.5 0 0 0-3.5-3.5L7.5 4.5",
  upload: "M8 11V2.5 M4.5 6L8 2.5 11.5 6 M2.5 13.5h11",
  folder: "M1.5 4h4.5l1.5 1.5h7v7.5h-13Z",
  compass: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z M10.6 5.4L9.2 9.2 5.4 10.6 6.8 6.8Z",
  list: "M3 4h10 M3 8h10 M3 12h6",
  plus: "M8 3v10 M3 8h10",
  logout: "M6.5 2.5h-3v11h3 M10 5l3 3-3 3 M13 8H6.5",
  eye: "M1.5 8s2.3-4.5 6.5-4.5S14.5 8 14.5 8 12.2 12.5 8 12.5 1.5 8 1.5 8Z M8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
};

export default function Icon({ name, size = 16, className = "" }) {
  return (
    <svg className={`icon ${className}`.trim()} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor"
         strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function StopIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" />
    </svg>
  );
}

export function IconButton({ icon, label, onClick, active = false, disabled = false, className = "" }) {
  return (
    <button type="button" className={`icon-btn${active ? " icon-btn-on" : ""} ${className}`.trim()} aria-label={label} title={label}
            aria-pressed={active ? "true" : undefined} onClick={onClick} disabled={disabled}>
      <Icon name={icon} />
    </button>
  );
}
