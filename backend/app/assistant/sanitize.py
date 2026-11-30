"""Lọc CÂU TRẢ LỜI của model ở MỌI đường lưu (done / error / stopped) — lớp 1; trình duyệt lọc lại lúc hiển thị (lớp 2,
`src/lib/assistant/parse-answer.ts`); CSP `img-src/connect-src 'self'` là lớp 3.

Bẻ "bộ ba chết người" (dữ liệu riêng + nội dung không tin cậy + kênh rò ra ngoài): bỏ ảnh markdown, thẻ HTML, liên kết
NGOÀI (chỉ giữ đường dẫn nội bộ theo allowlist — CÙNG danh sách với phía TS, vitest đối chiếu), liên kết/ảnh kiểu tham
chiếu, URL trần, `javascript:`, `data:`; ẩn email + chuỗi giống số điện thoại (≥ 9 chữ số, trừ số tiền có đơn vị) —
lừa đảo bằng CHỮ qua tin bị tiêm. Thực thể HTML được giải mã TRƯỚC khi lọc. Bộ ca dùng chung 2 phía:
`backend/tests/assistant/fixtures/sanitize-vectors.json`.
"""

import html
import re

from app.assistant.masking import DIGIT_RUN

# ⚠ Giữ ĐÚNG chuỗi này ở `src/lib/assistant/parse-answer.ts` (`INTERNAL_LINK_SOURCE`) — vitest so 2 bên
INTERNAL_LINK_SOURCE = (
    r"^/(sinh-vien(/[a-z0-9-]+)*|thong-bao(/bai)?(/[a-z0-9-]+)?|chuong-trinh-dao-tao(/[a-z0-9-]+)?|huong-dan"
    r"|quyen-rieng-tu|dieu-khoan|quen-mat-khau)(#[a-z0-9-]+)?$"
)
INTERNAL_LINK = re.compile(INTERNAL_LINK_SOURCE)
HIDDEN = "[đã ẩn]"

_SCRIPT = re.compile(r"<(script|style|iframe|object)\b[^>]*>.*?</\1\s*>", re.I | re.S)
_IMAGE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
# Liên kết/ảnh KIỂU THAM CHIẾU (`[chữ][1]` + dòng `[1]: url`) — trình hiển thị CommonMark sẽ dựng thành <a>/<img>
_REF_DEF = re.compile(r"^[ \t]*\[[^\]]+\]:.*$", re.M)
_REF_LINK = re.compile(r"!?\[([^\]]*)\]\[[^\]]*\]")
_LINK = re.compile(r"\[([^\]]*)\]\(([^)\s]*)(?:\s+\"[^\"]*\")?\)")
_TAG = re.compile(r"</?[a-zA-Z][^>]*>|<!--.*?-->", re.S)
_URL = re.compile(r"(?:(?:https?|ftp):)?//[^\s)\]]+|www\.[^\s)\]]+|(?:javascript|data|vbscript):[^\s)\]]*", re.I)
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_MONEY_AFTER = re.compile(r"^\s*(?:đ\b|đồng|vnđ|vnd|₫)", re.I)
_SURROGATE = re.compile(r"[\ud800-\udfff]")


def _link(m: re.Match[str]) -> str:
    label, href = m.group(1), m.group(2)
    return m.group(0) if INTERNAL_LINK.fullmatch(href) else label


def _ref_link(m: re.Match[str]) -> str:
    return "" if m.group(0).startswith("!") else m.group(1)


def _phone(m: re.Match[str], text: str) -> str:
    run = m.group(0)
    if sum(ch.isdigit() for ch in run) < 9:
        return run
    if _MONEY_AFTER.match(text[m.end() :]):
        return run  # học phí "1.250.000.000 đồng" giữ nguyên
    return HIDDEN


def sanitize_answer(text: str) -> str:
    # Giải mã thực thể HTML TRƯỚC (`&#106;avascript:`, `&#x2F;&#x2F;evil`) — trình hiển thị sẽ giải mã y như vậy.
    # Bỏ nửa cặp surrogate lẻ (model cắt giữa emoji) — làm BSON/UTF-8 lỗi lúc lưu.
    out = _SURROGATE.sub("", html.unescape(text))
    out = _SCRIPT.sub("", out)
    out = _IMAGE.sub("", out)
    out = _REF_DEF.sub("", out)
    out = _REF_LINK.sub(_ref_link, out)
    out = _LINK.sub(_link, out)
    out = _TAG.sub("", out)
    out = _URL.sub(HIDDEN, out)
    out = _EMAIL.sub(HIDDEN, out)
    out = DIGIT_RUN.sub(lambda m: _phone(m, out), out)
    return out.strip()
