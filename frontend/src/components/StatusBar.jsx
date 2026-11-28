export default function StatusBar({ projectName, language, activePath, highlight, status }) {
  const marked = highlight && activePath === highlight.path;
  return (
    <footer className="statusbar">
      <span>{projectName || "Reponza"}</span>
      {activePath && language && <span>{language}</span>}
      {marked && <span>Lines {highlight.start}-{highlight.end} marked</span>}
      <span className="spacer" />
      <span className="legend" aria-label="Confidence colours">
        <i className="sw sw-high" />High <i className="sw sw-medium" />Medium <i className="sw sw-low" />Low
      </span>
      {status?.state === "ready" && status.chunk_count > 0 && <span>{status.chunk_count} sections indexed</span>}
    </footer>
  );
}
