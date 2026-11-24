// Backend language name -> Monaco language id
const MAP = {
  Python: "python", JavaScript: "javascript", TypeScript: "typescript", Java: "java",
  C: "c", "C++": "cpp", "C#": "csharp", Go: "go", Rust: "rust", Ruby: "ruby", PHP: "php",
  Kotlin: "kotlin", Swift: "swift", Dart: "dart", HTML: "html", CSS: "css", SCSS: "scss",
  JSON: "json", YAML: "yaml", TOML: "ini", Markdown: "markdown", SQL: "sql", Shell: "shell",
  XML: "xml", "Jupyter Notebook": "json",
};

export const monacoLanguage = (language) => MAP[language] || "plaintext";
