"""Mã chạy trên máy chủ CHỈ đọc tệp nằm trong `backend/` (deploy 30/11): dự án Vercel của backend có Root Directory =
`backend` → `data/ntt/` ở gốc repo KHÔNG có trên bản deploy. `/public/programs` từng đọc `data/ntt/programs.json` →
500 → build frontend hỏng khi prerender `/chuong-trinh-dao-tao`. Seed / script chạy ở máy nên được đọc gốc repo."""

import json
from pathlib import Path

from app.core.config import REPO_ROOT

APP = Path(__file__).resolve().parents[1] / "app"
LOCAL_ONLY = ("seed", "scripts")  # chạy ở máy (seed, testkit, spike…) — không chạy trên Vercel
ALLOWED = {APP / "core" / "config.py"}  # đọc `.env.local` ở máy; trên Vercel biến môi trường thay thế


def test_runtime_code_never_reads_outside_backend() -> None:
    offenders = [
        str(p.relative_to(APP))
        for p in APP.rglob("*.py")
        if p.relative_to(APP).parts[0] not in LOCAL_ONLY
        and p not in ALLOWED
        and "REPO_ROOT" in p.read_text(encoding="utf-8")
    ]
    assert offenders == [], f"đọc tệp ngoài backend/ (không có trên bản deploy): {offenders}"


def test_programs_copy_matches_crawled_source() -> None:
    """Bản sao trong backend phải khớp dữ liệu crawl (`npm run crawl` ghi `data/ntt/programs.json` → chép lại)."""
    copy = json.loads((APP / "data" / "programs.json").read_text(encoding="utf-8"))
    source = json.loads((REPO_ROOT / "data" / "ntt" / "programs.json").read_text(encoding="utf-8"))
    assert copy["programs"] == source["programs"]
    assert len(copy["programs"]) > 0
