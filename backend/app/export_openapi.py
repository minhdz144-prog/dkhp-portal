"""Xuất đặc tả OpenAPI ra tệp (UTF-8) để sinh kiểu TS: `npm run api:types`.

Ghi thẳng ra tệp thay vì in ra stdout: console Windows không phải UTF-8 → chữ tiếng Việt bị hỏng.
"""

import io
import json
import sys
from pathlib import Path

from app.main import app


def main() -> None:
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "openapi.json")
    out.write_text(json.dumps(app.openapi(), ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Đã ghi {out.resolve()}")


if __name__ == "__main__":
    main()
