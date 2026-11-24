"""Repository processor: builds the file tree and project overview."""
import json
from collections import defaultdict
from pathlib import Path

from app import config
from app.services.filters import (
    is_ignored_dir, is_ignored_file, language_of, looks_binary,
)


def iter_source_files(repo: Path):
    """Yield every non-ignored, non-binary file in the repository."""
    count = 0
    stack = [repo]
    while stack:
        current = stack.pop()
        for p in sorted(current.iterdir()):
            if p.is_symlink():
                continue
            if p.is_dir():
                if not is_ignored_dir(p.name):
                    stack.append(p)
            elif p.is_file():
                if is_ignored_file(p) or looks_binary(p):
                    continue
                count += 1
                if count > config.MAX_FILES:
                    return
                yield p


def build_tree(repo: Path) -> dict:
    root = {"name": repo.name, "path": "", "type": "dir", "children": []}
    index = {"": root}
    for f in sorted(iter_source_files(repo), key=lambda p: p.relative_to(repo).as_posix()):
        rel = f.relative_to(repo)
        parent_key = ""
        for part in rel.parts[:-1]:
            key = f"{parent_key}/{part}" if parent_key else part
            if key not in index:
                node = {"name": part, "path": key, "type": "dir", "children": []}
                index[parent_key]["children"].append(node)
                index[key] = node
            parent_key = key
        index[parent_key]["children"].append({
            "name": rel.name,
            "path": rel.as_posix(),
            "type": "file",
            "size": f.stat().st_size,
            "language": language_of(f),
        })
    _sort_children(root)
    return root


def _sort_children(node: dict) -> None:
    if node["type"] != "dir":
        return
    node["children"].sort(key=lambda c: (c["type"] != "dir", c["name"].lower()))
    for c in node["children"]:
        _sort_children(c)


def _count_lines(path: Path) -> int:
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            return sum(1 for _ in f)
    except OSError:
        return 0


def _parse_requirements(path: Path) -> list[str]:
    deps = []
    for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = line.strip()
        if line and not line.startswith(("#", "-")):
            deps.append(line)
    return deps


def _parse_package_json(path: Path) -> list[str]:
    try:
        data = json.loads(path.read_text(encoding="utf-8", errors="ignore"))
    except json.JSONDecodeError:
        return []
    deps = {}
    deps.update(data.get("dependencies", {}))
    deps.update(data.get("devDependencies", {}))
    return [f"{name}@{ver}" for name, ver in deps.items()]


def _project_name(repo: Path) -> str:
    meta = repo.parent / "meta.json"
    try:
        return json.loads(meta.read_text(encoding="utf-8")).get("name") or repo.parent.name
    except (OSError, json.JSONDecodeError):
        return repo.parent.name


def build_overview(repo: Path) -> dict:
    languages = defaultdict(lambda: {"files": 0, "lines": 0})
    file_count = 0
    total_lines = 0
    dependencies: dict[str, list[str]] = {}

    for f in iter_source_files(repo):
        file_count += 1
        lines = _count_lines(f) if f.stat().st_size <= config.MAX_VIEW_BYTES else 0
        total_lines += lines
        lang = language_of(f)
        if lang:
            languages[lang]["files"] += 1
            languages[lang]["lines"] += lines
        rel = f.relative_to(repo).as_posix()
        if f.name == "requirements.txt":
            dependencies[rel] = _parse_requirements(f)
        elif f.name == "package.json" and "node_modules" not in rel:
            dependencies[rel] = _parse_package_json(f)

    langs_sorted = sorted(
        ({"language": k, **v} for k, v in languages.items()),
        key=lambda x: x["lines"], reverse=True,
    )
    return {
        "name": _project_name(repo),
        "file_count": file_count,
        "total_lines": total_lines,
        "languages": langs_sorted,
        "dependencies": dependencies,
    }


def read_file(repo: Path, rel_path: str) -> dict:
    target = (repo / rel_path).resolve()
    if not target.is_relative_to(repo.resolve()):
        raise PermissionError("Path escapes project directory.")
    if not target.is_file():
        raise FileNotFoundError(rel_path)
    if is_ignored_file(target) or looks_binary(target):
        raise ValueError("Binary or unsupported file cannot be displayed.")
    size = target.stat().st_size
    if size > config.MAX_VIEW_BYTES:
        raise ValueError(f"File is too large to display ({size // 1024} KB).")
    content = target.read_text(encoding="utf-8", errors="replace")
    return {
        "path": target.relative_to(repo.resolve()).as_posix(),
        "language": language_of(target),
        "size": size,
        "content": content,
    }
