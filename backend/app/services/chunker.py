"""Splits source files into overlapping line-based chunks for retrieval."""
from dataclasses import dataclass, asdict

from app import config


@dataclass
class Chunk:
    path: str
    start_line: int
    end_line: int
    text: str

    def embed_text(self) -> str:
        # Adding the path helps retrieval for questions that mention file/folder names.
        return f"File: {self.path} (lines {self.start_line}-{self.end_line})\n{self.text}"

    def to_dict(self) -> dict:
        return asdict(self)

    @staticmethod
    def from_dict(d: dict) -> "Chunk":
        return Chunk(d["path"], d["start_line"], d["end_line"], d["text"])


def chunk_text(
    path: str,
    text: str,
    max_lines: int = config.CHUNK_LINES,
    overlap: int = config.CHUNK_OVERLAP,
    max_chars: int = config.CHUNK_MAX_CHARS,
) -> list[Chunk]:
    lines = [ln[:400] for ln in text.splitlines()]  # guard against minified/huge lines
    chunks: list[Chunk] = []
    n = len(lines)
    i = 0
    while i < n:
        j, size = i, 0
        while j < n and (j - i) < max_lines:
            if size + len(lines[j]) + 1 > max_chars and j > i:
                break
            size += len(lines[j]) + 1
            j += 1
        body = "\n".join(lines[i:j])
        if body.strip():
            chunks.append(Chunk(path, i + 1, j, body))
        if j >= n:
            break
        i = max(j - overlap, i + 1)
    return chunks
