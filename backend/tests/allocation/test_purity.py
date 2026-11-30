"""`app/allocation` là lõi THUẦN: không DB, không mạng, không đồng hồ, không biến môi trường,
không bộ sinh số không mật mã.

Quét cây cú pháp (AST) của mọi tệp: chỉ được import danh sách cho phép. Lý do: thuật toán phải chạy lại được
y hệt ở kiểm toán (P2) và thực nghiệm (P5) — mọi đầu vào ngầm (giờ, môi trường, DB) phá tính tất định và tính
kiểm chứng được.
"""

import ast
from pathlib import Path

PACKAGE = Path(__file__).resolve().parents[2] / "app" / "allocation"
ALLOWED = {"collections.abc", "typing", "hashlib", "hmac", "json", "secrets", "itertools"}
ALLOWED_PREFIXES = ("app.allocation", "app.rules")
FORBIDDEN_NAMES = {"open", "eval", "exec", "__import__", "input"}


def test_allocation_package_imports_only_pure_modules() -> None:
    files = sorted(PACKAGE.glob("*.py"))
    assert len(files) >= 7, files
    for path in files:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            names: list[str] = []
            if isinstance(node, ast.Import):
                names = [a.name for a in node.names]
            elif isinstance(node, ast.ImportFrom):
                names = [node.module or ""]
            for name in names:
                assert name in ALLOWED or name.startswith(ALLOWED_PREFIXES), f"{path.name}: import {name}"
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
                assert node.func.id not in FORBIDDEN_NAMES, f"{path.name}: {node.func.id}()"
        if path.name != "lottery.py":
            assert "secrets" not in {a.name for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}, (
                f"{path.name}: chỉ lottery.py được sinh nonce"
            )
