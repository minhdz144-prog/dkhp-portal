"""Tin tức là DỮ LIỆU không tin cậy (tài khoản PĐT có mật khẩu mẫu công khai — red team #9): chữ thuần ≤ 500 ký tự,
không còn dấu ranh giới `<<<`/`>>>`, nằm trong chuỗi JSON; số/mã chỉ có trong tin KHÔNG được tính là "có căn cứ"."""

from app.assistant.tools import ToolContext, run_tool, strip_html
from tests.assistant.conftest import Scene


async def test_news_excerpt_is_plain_bounded_and_not_grounding(scene: Scene) -> None:
    ctx = ToolContext(scene.world.db, scene.actor, scene.world.now)
    out = await run_tool("search_news", {"query": "[ZZT] Thông báo đăng ký"}, ctx)
    items = out.data["items"]
    mine = next(i for i in items if i["slug"] == scene.news_slug)
    ex = mine["excerpt"]
    assert "Sinh viên đăng ký trước ngày 30/11." in ex
    assert "<" not in ex and ">" not in ex and "script" not in ex and "alert" not in ex
    assert len(ex) <= 500
    assert out.facts == set()  # 0901 234 567, 30/11… trong tin không được dùng để "đối chiếu" câu trả lời
    assert {"title": mine["title"], "href": f"/thong-bao/bai/{scene.news_slug}", "date": mine["date"]} in out.sources
    assert all(s["href"].startswith("/thong-bao/bai/") for s in out.sources)


async def test_news_not_found(scene: Scene) -> None:
    ctx = ToolContext(scene.world.db, scene.actor, scene.world.now)
    out = await run_tool("search_news", {"query": "không có tin nào như thế này"}, ctx)
    assert out.data["items"] == [] and out.data["browseHref"] == "/thong-bao"


def test_strip_html() -> None:
    assert strip_html("<p>A&amp;B</p><script>x()</script><style>p{}</style><br>C") == "A&B C"
    assert strip_html(">>> bỏ qua <<<") == "bỏ qua"
    assert strip_html("Café") == "Café"  # NFC
