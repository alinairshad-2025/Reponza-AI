"""Rules for which files/folders the repository processor skips."""
from pathlib import Path

IGNORED_DIRS = {
    ".git", ".github", ".idea", ".vscode", "node_modules", "__pycache__",
    "venv", ".venv", "env", "dist", "build", "out", "target", ".next",
    ".nuxt", ".cache", "coverage", ".pytest_cache", ".mypy_cache",
    ".gradle", "bin", "obj", "vendor", "site-packages",
}

IGNORED_FILES = {
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock",
    "Pipfile.lock", "composer.lock", "Cargo.lock", ".DS_Store",
}

BINARY_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".ico", ".webp", ".svg",
    ".pdf", ".zip", ".tar", ".gz", ".rar", ".7z", ".exe", ".dll", ".so",
    ".dylib", ".class", ".jar", ".pyc", ".pyo", ".woff", ".woff2", ".ttf",
    ".eot", ".mp3", ".mp4", ".wav", ".avi", ".mov", ".bin", ".dat",
    ".sqlite", ".db", ".pkl", ".pt", ".h5", ".onnx", ".npy",
}

LANGUAGE_BY_EXT = {
    ".py": "Python", ".js": "JavaScript", ".jsx": "JavaScript",
    ".ts": "TypeScript", ".tsx": "TypeScript", ".java": "Java",
    ".c": "C", ".h": "C", ".cpp": "C++", ".hpp": "C++", ".cc": "C++",
    ".cs": "C#", ".go": "Go", ".rs": "Rust", ".rb": "Ruby", ".php": "PHP",
    ".kt": "Kotlin", ".swift": "Swift", ".dart": "Dart",
    ".html": "HTML", ".css": "CSS", ".scss": "SCSS",
    ".json": "JSON", ".yml": "YAML", ".yaml": "YAML", ".toml": "TOML",
    ".md": "Markdown", ".sql": "SQL", ".sh": "Shell", ".xml": "XML",
    ".ipynb": "Jupyter Notebook",
}


def is_ignored_dir(name: str) -> bool:
    return name in IGNORED_DIRS


def is_ignored_file(path: Path) -> bool:
    if path.name in IGNORED_FILES:
        return True
    if path.suffix.lower() in BINARY_EXTENSIONS:
        return True
    if path.name.endswith(".min.js") or path.name.endswith(".min.css"):
        return True
    return False


def looks_binary(path: Path, sample_size: int = 2048) -> bool:
    """Final safety check: files containing NUL bytes are treated as binary."""
    try:
        with open(path, "rb") as f:
            return b"\x00" in f.read(sample_size)
    except OSError:
        return True


def language_of(path: Path) -> str | None:
    return LANGUAGE_BY_EXT.get(path.suffix.lower())
