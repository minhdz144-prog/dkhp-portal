"""JSON CHUẨN HÓA + băm (Gđ 12) — nền của mọi giá trị công bố (biên nhận, dấu vân tay, khóa, mã lượt, mã kết quả).

SV tự kiểm bằng trình duyệt (`crypto.subtle`, P3) → bản TS `src/lib/preference/canonical.ts` phải ra ĐÚNG chuỗi này;
vector dùng chung `backend/tests/fixtures/allocation/lottery-vectors.json`.
Quy tắc: khóa object sắp tăng dần, không khoảng trắng, giữ nguyên chữ Unicode (UTF-8), cấm NaN/Infinity.
Dữ liệu băm chỉ gồm id hex, bool, số nguyên nhỏ, null → 2 ngôn ngữ không lệch nhau ở số thực/escape.
"""

import hashlib
import hmac
import json
from typing import Any


def canonical_json(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def hmac_sha256_hex(key: str, text: str) -> str:
    return hmac.new(key.encode("utf-8"), text.encode("utf-8"), hashlib.sha256).hexdigest()
