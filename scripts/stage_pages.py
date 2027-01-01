"""Build a public-only Pages tree; never upload repository root or local evidence."""
from pathlib import Path
import json
import re
import shutil
import subprocess
import sys
from datetime import UTC, datetime

ROOT = Path(__file__).resolve().parents[1]


def _git_head_sha() -> str:
    try:
        proc = subprocess.run(
            ["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=10,
        )
        if proc.returncode == 0:
            return proc.stdout.strip()
    except Exception:  # noqa: BLE001
        pass
    return "unknown"


def _utc_now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


# Coming-soon maintenance page, published only while the Arena is paused.
# Application sources stay intact in the repository; only staging changes.
MAINTENANCE_PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>3lowball Arena | Coming soon</title>
<style>
*{box-sizing:border-box}body{margin:0;display:grid;min-height:100svh;place-items:center;text-align:center;background:radial-gradient(ellipse at 50% 45%,#153136,#090f18 70%);color:#f5f7ef;font:17px/1.55 system-ui}main{padding:32px 16px}header{font:bold 19px monospace;letter-spacing:.03em}span{color:#89a4a8}section{display:flex;justify-content:center;gap:9px;margin:56px auto 32px}
b{background:#f6f4e8;border-radius:6px;width:clamp(44px,14vw,66px);aspect-ratio:5/7;display:grid;place-items:center;font:36px Georgia;box-shadow:0 5px #b3beb6}
b:nth-child(1){color:#047350;transform:rotate(-12deg) translateY(9px)}b:nth-child(2){color:#2167b1;transform:rotate(-4deg)}b:nth-child(3){color:#cb3947;transform:rotate(4deg)}b:nth-child(4){color:#1a2630;transform:rotate(12deg) translateY(9px)}
h1{font-size:clamp(36px,8vw,82px);letter-spacing:-.06em;margin:0;line-height:1.25}p{color:#b5c8c9;margin:12px auto;max-width:32em}
</style></head><body><main><header>3lowball <span>/ Arena</span></header>
<section aria-hidden="true"><b>♣</b><b>♦</b><b>♥</b><b>♠</b></section>
<h1>Coming soon</h1><p>The Arena is temporarily offline while we update our Python demos and case studies.</p>
</main></body></html>
"""


def _prepare_output(output: Path) -> None:
    if output.exists() or output == ROOT or ROOT in output.parents:
        raise SystemExit("Output must be a new directory outside the source tree")
    output.mkdir(parents=True)


def stage_maintenance(output: Path) -> None:
    """Stage only the Coming soon page: index.html, identical 404.html, .nojekyll."""
    _prepare_output(output)
    for page in ("index.html", "404.html"):
        (output / page).write_text(MAINTENANCE_PAGE, encoding="utf-8")
    (output / ".nojekyll").touch()
    print("Arena maintenance only: index.html, 404.html and .nojekyll")


def stage_normal(output: Path) -> None:
    """Stage the full public Arena (unchanged pre-maintenance behavior)."""
    _prepare_output(output)
    for name in ("index.html", "robots.txt", "sitemap.xml", "LICENSE"):
        shutil.copy2(ROOT / name, output / name)
    shutil.copytree(ROOT / "assets", output / "assets")
    (output / ".nojekyll").write_text("", encoding="utf-8")
    # Write real commit SHA into the public build-info manifest (P11/P14).
    build_info = output / "assets" / "data" / "build-info.json"
    if build_info.is_file():
        try:
            data = json.loads(build_info.read_text(encoding="utf-8"))
            data["commit_sha"] = _git_head_sha()
            data["build_date"] = _utc_now()
            build_info.write_text(
                json.dumps(data, indent=2, sort_keys=True, ensure_ascii=True) + "\n",
                encoding="utf-8",
            )
        except (OSError, ValueError):
            pass
    for path in output.rglob("*"):
        if path.is_file():
            if path.suffix.lower() in {".pem", ".key", ".env", ".zip", ".bundle"}:
                raise SystemExit("Unexpected private/archive file in public artifact")
            if path.suffix.lower() in {".html", ".css", ".js", ".mjs", ".json", ".svg"}:
                text = path.read_text(encoding="utf-8")
                if "-----BEGIN PRIVATE KEY-----" in text or "C:\\Users\\" in text or "C:/Users/" in text:
                    raise SystemExit("Private key or local home path in public artifact")
                if re.search(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}|\bsk_live_[A-Za-z0-9]{16,}", text):
                    raise SystemExit("Potential credential in public artifact")
    print(f"Public Pages artifact: {sum(p.is_file() for p in output.rglob('*'))} files")


def main(argv: list[str] | None = None) -> None:
    args = list(sys.argv[1:] if argv is None else argv)
    maintenance = "--maintenance" in args
    args = [a for a in args if a != "--maintenance"]
    if len(args) != 1:
        raise SystemExit(
            "Usage: python scripts/stage_pages.py NEW_OUTPUT_DIRECTORY [--maintenance]"
        )
    output = Path(args[0]).resolve()
    if maintenance:
        stage_maintenance(output)
    else:
        stage_normal(output)


if __name__ == "__main__":
    main()
