"""
Server-side code execution sandbox for the Run button.

Supports: python, javascript (node), c (gcc), cpp (g++), java (javac/java).
Each run gets a throwaway temp directory, a hard wall-clock timeout, and
truncated output. This is a DEMO-GRADE sandbox — fine behind university
SSO on a disposable VM, not a multi-tenant security boundary.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

MAX_CODE_CHARS = 20_000
MAX_STDIN_CHARS = 5_000
MAX_OUTPUT_CHARS = 10_000
TIMEOUT_SECONDS = 10

_FILENAMES = {
    "python": "main.py",
    "javascript": "main.js",
    "c": "main.c",
    "cpp": "main.cpp",
    "java": None,  # derived from the public class name
}


@dataclass
class RunResult:
    ok: bool = False
    exit_code: int | None = None
    timed_out: bool = False
    compiler_missing: str = ""
    stdout: str = ""
    stderr: str = ""
    duration_ms: int = 0


def _truncate(text: str) -> str:
    text = text or ""
    if len(text) > MAX_OUTPUT_CHARS:
        return text[:MAX_OUTPUT_CHARS] + "\n… [output truncated]"
    return text


def _run(cmd: list[str], cwd: Path, stdin_data: str) -> tuple[int | None, str, str, bool]:
    try:
        proc = subprocess.run(
            cmd,
            cwd=str(cwd),
            input=stdin_data,
            capture_output=True,
            text=True,
            timeout=TIMEOUT_SECONDS,
            shell=False,
        )
        return proc.returncode, proc.stdout, proc.stderr, False
    except subprocess.TimeoutExpired as exc:
        stdout = exc.stdout.decode() if isinstance(exc.stdout, bytes) else (exc.stdout or "")
        stderr = exc.stderr.decode() if isinstance(exc.stderr, bytes) else (exc.stderr or "")
        return None, stdout, stderr, True


def execute_code(language: str, code: str, stdin_data: str = "") -> RunResult:
    """
    Compile (if needed) and run `code`, returning captured output.

    Never raises — every failure mode is reflected in the RunResult so
    the student always sees actionable feedback.
    """
    result = RunResult()

    language = (language or "").lower().strip()
    filename = _FILENAMES.get(language)
    if filename is None and language != "java":
        result.stderr = f"Unsupported language '{language}'."
        return result
    if not code.strip():
        result.stderr = "Nothing to run — the editor is empty."
        return result
    if len(code) > MAX_CODE_CHARS:
        result.stderr = f"Code too long ({len(code)} chars, max {MAX_CODE_CHARS})."
        return result
    stdin_data = (stdin_data or "")[:MAX_STDIN_CHARS]

    import time
    started = time.monotonic()

    with tempfile.TemporaryDirectory(prefix="synergy-run-") as tmp:
        workdir = Path(tmp)

        if language == "python":
            src = workdir / "main.py"
            src.write_text(code, encoding="utf-8")
            python = sys.executable or shutil.which("python") or shutil.which("python3")
            if not python:
                result.compiler_missing = "python"
                return result
            code_rc, out, err, timed_out = _run(
                [python, "-I", str(src)], workdir, stdin_data
            )

        elif language == "javascript":
            node = shutil.which("node")
            if not node:
                result.compiler_missing = "node"
                return result
            src = workdir / "main.js"
            src.write_text(code, encoding="utf-8")
            code_rc, out, err, timed_out = _run([node, str(src)], workdir, stdin_data)

        elif language in ("c", "cpp"):
            compiler = shutil.which("gcc" if language == "c" else "g++")
            if not compiler:
                result.compiler_missing = "gcc" if language == "c" else "g++"
                return result
            ext = ".c" if language == "c" else ".cpp"
            src = workdir / f"main{ext}"
            src.write_text(code, encoding="utf-8")
            binary = workdir / ("main.exe" if sys.platform == "win32" else "main.out")
            rc, out, err, timed_out = _run(
                [compiler, "-O0", "-o", str(binary), str(src)],
                workdir,
                "",
            )
            if timed_out:
                result.timed_out = True
            elif rc != 0:
                # Compilation failed — surface compiler errors directly.
                result.exit_code = rc
                result.stdout = _truncate(out)
                result.stderr = _truncate(err or "Compilation failed.")
                result.duration_ms = int((time.monotonic() - started) * 1000)
                return result
            code_rc, out, err, timed_out = _run([str(binary)], workdir, stdin_data)

        elif language == "java":
            javac = shutil.which("javac")
            java = shutil.which("java")
            if not javac or not java:
                result.compiler_missing = "jdk (javac/java)"
                return result
            # Derive the class name from the first public class declaration.
            class_name = "Main"
            for line in code.splitlines():
                stripped = line.strip()
                if stripped.startswith("public class"):
                    class_name = stripped.split()[2].rstrip("{").strip()
                    break
            src = workdir / f"{class_name}.java"
            src.write_text(code, encoding="utf-8")
            rc, out, err, _ = _run([javac, str(src)], workdir, "")
            if rc != 0:
                result.exit_code = rc
                result.stdout = _truncate(out)
                result.stderr = _truncate(err or "Compilation failed.")
                result.duration_ms = int((time.monotonic() - started) * 1000)
                return result
            code_rc, out, err, timed_out = _run(
                [java, "-cp", str(workdir), class_name], workdir, stdin_data
            )
        else:  # defensive
            result.stderr = f"Unsupported language '{language}'."
            return result

        result.ok = code_rc == 0 and not timed_out
        result.exit_code = code_rc
        result.timed_out = timed_out
        result.stdout = _truncate(out)
        result.stderr = _truncate(
            (err + (f"\n[Timed out after {TIMEOUT_SECONDS}s]" if timed_out else "")).strip()
        )

    result.duration_ms = int((time.monotonic() - started) * 1000)
    return result
