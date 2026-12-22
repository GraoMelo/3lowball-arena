"""Build a public-only Pages tree; never upload repository root or local evidence."""
from pathlib import Path
import re
import shutil
import sys

ROOT = Path(__file__).resolve().parents[1]


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python scripts/stage_pages.py NEW_OUTPUT_DIRECTORY")
    output = Path(sys.argv[1]).resolve()
    if output.exists() or output == ROOT or ROOT in output.parents:
        raise SystemExit("Output must be a new directory outside the source tree")
    output.mkdir(parents=True)
    for name in ("index.html", "robots.txt", "sitemap.xml", "LICENSE"):
        shutil.copy2(ROOT / name, output / name)
    shutil.copytree(ROOT / "assets", output / "assets")
    (output / ".nojekyll").write_text("", encoding="utf-8")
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


if __name__ == "__main__":
    main()
