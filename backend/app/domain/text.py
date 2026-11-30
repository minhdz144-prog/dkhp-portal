"""Văn bản: tin tức PĐT soạn (văn bản thường → HTML an toàn) + slug — bản Python của
`src/lib/plain-text-html.ts` và `src/lib/slug.ts`.

An toàn theo cách xây dựng: escape TOÀN BỘ ký tự HTML trước, sau đó mới thêm thẻ do chính hàm này tạo
(<p>, <br>, <ul>/<li>, <a> cho URL http/https) → không chèn được <script>/thuộc tính on* (chống XSS).
"""

import re
import unicodedata

from app.domain.js import WS, js_trim

_ESCAPES = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}
_ESCAPE_RE = re.compile(r"[&<>\"']")
# \b của JS chỉ xét ký tự ASCII → re.ASCII; \s của JS → lớp WS tường minh
_URL_RE = re.compile(rf"\bhttps?://[^{WS}<]+[^{WS}<.,;:!?)]", re.ASCII)
_BULLET_RE = re.compile(rf"^[{WS}]*[-•][{WS}]+")


def escape_html(s: str) -> str:
    return _ESCAPE_RE.sub(lambda m: _ESCAPES[m.group(0)], s)


def _linkify(escaped: str) -> str:
    return _URL_RE.sub(
        lambda m: f'<a href="{m.group(0)}" target="_blank" rel="noopener noreferrer">{m.group(0)}</a>', escaped
    )


def _block_to_html(block: str) -> str:
    lines = block.split("\n")
    if all(_BULLET_RE.search(line) for line in lines):
        items = "".join(f"<li>{_linkify(escape_html(_BULLET_RE.sub('', line, count=1)))}</li>" for line in lines)
        return f"<ul>{items}</ul>"
    return "<p>" + "<br>".join(_linkify(escape_html(line)) for line in lines) + "</p>"


def plain_text_to_html(text: str) -> str:
    """Dòng trống = đoạn mới; xuống dòng = <br>; dòng bắt đầu "- " = danh sách."""
    normalized = js_trim(re.sub(r"\r\n?", "\n", text))
    blocks = [_block_to_html(b) for b in re.split(r"\n{2,}", normalized)]
    return "\n".join(b for b in blocks if b != "<p></p>")


def html_to_plain_text(html: str) -> str:
    """Ngược lại (chỉ cho HTML do `plain_text_to_html` sinh ra): bỏ thẻ, khôi phục xuống dòng."""
    s = re.sub(rf"</p>[{WS}]*<p>|</p>[{WS}]*\n[{WS}]*<(p|ul)>", "\n\n", html)
    s = re.sub(rf"</ul>[{WS}]*\n?[{WS}]*<p>", "\n\n", s)
    s = s.replace("<li>", "- ").replace("</li>", "\n")
    s = re.sub(rf"<br[{WS}]*/?>", "\n", s)
    s = re.sub(r"<[^>]+>", "", s)
    s = s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"').replace("&#39;", "'").replace("&amp;", "&")
    s = re.sub(r"\n{3,}", "\n\n", s)
    return js_trim(s)


def slugify(value: str) -> str:
    """ "Khoa Công nghệ thông tin" → "khoa-cong-nghe-thong-tin" ("đ/Đ" không tách được bằng NFD → thay riêng)."""
    s = unicodedata.normalize("NFD", value)
    s = re.sub("[̀-ͯ]", "", s)
    s = re.sub("[đĐ]", "d", s).lower()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return re.sub(r"^-+|-+$", "", s)
