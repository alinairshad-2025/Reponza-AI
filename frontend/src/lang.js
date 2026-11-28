// Backend language name -> Monaco language id
const MAP = {
  Python: "python", JavaScript: "javascript", TypeScript: "typescript", Java: "java",
  C: "c", "C++": "cpp", "C#": "csharp", Go: "go", Rust: "rust", Ruby: "ruby", PHP: "php",
  Kotlin: "kotlin", Swift: "swift", Dart: "dart", HTML: "html", CSS: "css", SCSS: "scss",
  JSON: "json", YAML: "yaml", TOML: "ini", Markdown: "markdown", SQL: "sql", Shell: "shell",
  XML: "xml", "Jupyter Notebook": "json",
};
export const monacoLanguage = (language) => MAP[language] || "plaintext";

// Familiar language colours (the same ones GitHub uses for its language bar)
const COLORS = {
  Python: "#3572A5", JavaScript: "#F1E05A", TypeScript: "#3178C6", Java: "#B07219", C: "#8A8A8A", "C++": "#F34B7D",
  "C#": "#178600", Go: "#00ADD8", Rust: "#DEA584", Ruby: "#CC342D", PHP: "#8892BF", Kotlin: "#A97BFF", Swift: "#F05138",
  Dart: "#00B4AB", HTML: "#E34C26", CSS: "#6B4FBB", SCSS: "#C6538C", JSON: "#8B93A8", YAML: "#CB171E", Markdown: "#4A90D9",
  SQL: "#E38C00", Shell: "#6FC74B", TOML: "#9C4221", XML: "#0060AC", "Jupyter Notebook": "#DA5B0B",
};
export const langColor = (language) => COLORS[language] || "#8B93A8";
