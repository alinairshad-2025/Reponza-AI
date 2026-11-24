// Turns a backend statement into the badge the UI shows.
// A "Low" statement with no sources is the model saying "this is not in the code":
// that answer is honest, so it gets its own neutral badge instead of a warning colour.
export function badgeFor(statement) {
  const sources = statement.sources || [];
  if (statement.confidence === "Low" && sources.length === 0) {
    return { tone: "none", label: "Not found in code" };
  }
  const tone = String(statement.confidence || "low").toLowerCase();
  return { tone, label: `${statement.confidence} confidence` };
}
