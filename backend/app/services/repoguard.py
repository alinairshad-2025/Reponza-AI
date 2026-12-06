"""Step 3: look at everything that was downloaded or unpacked before the project is accepted.

  * links / special files are deleted (a link could point at a file on this computer)
  * programs (Windows / Linux / macOS executables, libraries, installers) are deleted: Reponza only ever
    reads code as text and never runs anything from an imported project, so nothing of value is lost
  * size, number of files, depth and strange names are limited
  * if ClamAV is installed it scans too (optional)
Only code that is plain text (including scripts such as .sh or .bat) stays."""
import logging
import os
import shutil
import stat
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

from app import config

log = logging.getLogger("reponza.repoguard")

MAX_DEPTH = 40
MAX_NAME = 255
PROGRAM_EXTENSIONS = {".exe", ".dll", ".scr", ".msi", ".com", ".pif", ".sys", ".so", ".dylib", ".apk", ".jar"}
MACHO_MAGIC = (b"\xfe\xed\xfa\xce", b"\xfe\xed\xfa\xcf", b"\xce\xfa\xed\xfe", b"\xcf\xfa\xed\xfe")


class GuardFailed(Exception):
    """The project must not be opened. `reason` is for the private log, never for the person."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


@dataclass
class Report:
    files: int = 0
    bytes: int = 0
    removed_links: int = 0
    removed_programs: int = 0
    removed_other: int = 0
    notes: list[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {"files": self.files, "bytes": self.bytes, "removed_links": self.removed_links,
                "removed_programs": self.removed_programs, "removed_other": self.removed_other}


def looks_like_program(path: Path, head: bytes) -> bool:
    if path.suffix.lower() in PROGRAM_EXTENSIONS:
        return True
    if head.startswith(b"\x7fELF") or head[:4] in MACHO_MAGIC:
        return True
    if head.startswith(b"MZ") and len(head) >= 0x40:   # Windows program: "MZ" plus a "PE" header
        offset = int.from_bytes(head[0x3C:0x40], "little")
        return head[offset:offset + 4] == b"PE\x00\x00"
    return False


def _remove(path: Path) -> None:
    try:
        path.unlink()
    except OSError:
        try:
            os.chmod(path, stat.S_IWRITE)
            path.unlink()
        except OSError:
            pass


def scan_tree(root: Path) -> Report:
    """Clean `root` in place and return what was found. Raises GuardFailed when the project must be refused."""
    report = Report()
    limit = config.MAX_REPO_MB * 1024 * 1024
    root = Path(root)
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        here = Path(dirpath)
        depth = len(here.relative_to(root).parts)
        if depth > MAX_DEPTH:
            raise GuardFailed(f"folders nested deeper than {MAX_DEPTH}")
        for name in list(dirnames):                 # a link to a folder shows up here: remove the link itself
            d = here / name
            if d.is_symlink():
                _remove(d)
                dirnames.remove(name)
                report.removed_links += 1
        for name in filenames:
            f = here / name
            if len(name) > MAX_NAME or any(ord(c) < 32 for c in name):
                _remove(f)
                report.removed_other += 1
                continue
            if f.is_symlink():
                _remove(f)
                report.removed_links += 1
                continue
            try:
                mode = f.lstat().st_mode
            except OSError:
                continue
            if not stat.S_ISREG(mode):
                _remove(f)
                report.removed_other += 1
                continue
            try:
                with open(f, "rb") as fh:
                    head = fh.read(4096)
            except OSError:
                continue
            if looks_like_program(f, head):
                _remove(f)
                report.removed_programs += 1
                continue
            report.files += 1
            report.bytes += f.stat().st_size
            if report.files > config.MAX_REPO_FILES:
                raise GuardFailed(f"more than {config.MAX_REPO_FILES} files")
            if report.bytes > limit:
                raise GuardFailed(f"more than {config.MAX_REPO_MB} MB")
    _antivirus(root)
    return report


def _antivirus(root: Path) -> None:
    if config.ANTIVIRUS == "off":
        return
    exe = shutil.which("clamscan")
    if not exe:
        return
    try:
        r = subprocess.run([exe, "-r", "--no-summary", "-i", str(root)], capture_output=True, text=True, timeout=180)
    except (subprocess.TimeoutExpired, OSError):
        log.warning("ClamAV could not finish; continuing with the other checks")
        return
    if r.returncode == 1:                           # 1 = something infected was found
        raise GuardFailed("antivirus found: " + (r.stdout.strip().splitlines() or ["?"])[0][:200])
    if r.returncode not in (0, 1):
        log.warning("ClamAV returned %s: %s", r.returncode, r.stderr[:200])
