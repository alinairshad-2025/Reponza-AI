// A thin draggable divider between two panes. Also works with the arrow keys.
export default function Splitter({ onDrag, label }) {
  const down = (e) => {
    e.preventDefault();
    let last = e.clientX;
    const move = (ev) => { onDrag(ev.clientX - last); last = ev.clientX; };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("resizing");
    };
    document.body.classList.add("resizing");
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  const key = (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); onDrag(-16); }
    if (e.key === "ArrowRight") { e.preventDefault(); onDrag(16); }
  };
  return <div className="splitter" role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0} onMouseDown={down} onKeyDown={key} />;
}
