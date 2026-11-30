"""T6.05 gói C — tin tức (PĐT). Port `scripts/check-news.ts`: tin hệ thống = văn bản thường → HTML an toàn (XSS),
tin thu thập giữ nội dung gốc, tóm tắt tự sinh cắt theo UTF-16 như `slice` của JS."""

import re
from datetime import UTC, datetime
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from tests.admin.conftest import Api, audit_count

# ---------------------------------------------------------------- tin tức


def news(**over: Any) -> dict[str, Any]:
    body = {
        "title": "[ZZC] Thông báo đăng ký học phần kiểm thử",
        "tag": "THÔNG BÁO",
        "category": "dao-tao",
        "excerpt": "",
        "content": (
            "Đoạn 1 có liên kết https://ntt.edu.vn\n\n- Mục A\n- Mục B\n\n"
            "<script>alert(1)</script><img src=x onerror=alert(2)>"
        ),
        "isPublished": True,
    }
    return {**body, **over}


async def test_news_save_xss_and_crawled(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    a = await admin.call("POST", "/admin/news", news())
    assert a["ok"], a
    doc = await db_test["news"].find_one({"_id": ObjectId(a["data"]["id"])})
    assert doc is not None
    html = doc["contentHtml"]
    assert "<script" not in html and "<img" not in html and "&lt;script&gt;" in html  # XSS bị escape
    assert "<ul><li>Mục A</li>" in html and '<a href="https://ntt.edu.vn"' in html
    assert doc["excerpt"].startswith("Đoạn 1") and doc["sourceUrl"] is None
    assert doc["sourceName"] == "Phòng Đào tạo (Ntt.site)" and doc["views"] == 0 and doc["tag"] == "THÔNG BÁO"
    assert re.fullmatch(r"zzc-thong-bao-dang-ky-hoc-phan-kiem-thu-[0-9a-f]{6}", a["data"]["slug"])
    assert a["data"]["slug"] == doc["slug"]

    b = await admin.call("POST", "/admin/news", news(tag=""))
    assert b["ok"] and b["data"]["slug"] != a["data"]["slug"]  # cùng tiêu đề → slug khác (không đụng unique index)
    b_doc = await db_test["news"].find_one({"_id": ObjectId(b["data"]["id"])})
    assert b_doc is not None and b_doc["tag"] is None  # nhãn rỗng → null
    empty = await admin.call("POST", "/admin/news", news(content=""))
    assert empty == {"ok": False, "error": "Vui lòng nhập nội dung tin.", "code": "VALIDATION"}

    crawled_id = (await db_test["news"].insert_one({
        "slug": f"zzc-goc-{ObjectId()}", "title": "[ZZC] Tin gốc của trường", "category": "hoc-phi",
        "publishedAt": datetime.now(UTC), "contentHtml": "<p>NỘI DUNG GỐC</p>", "excerpt": "Tóm tắt gốc",
        "sourceUrl": "https://phongdaotao.ntt.edu.vn/x", "isPublished": True,
    })).inserted_id  # fmt: skip
    edit = await admin.call(
        "PUT",
        f"/admin/news/{crawled_id}",
        news(title="[ZZC] Tin gốc đã đổi tiêu đề", content="cố ghi đè nội dung", category="hoc-vu"),
    )
    assert edit["ok"] and edit["data"]["slug"].startswith("zzc-goc-")
    after = await db_test["news"].find_one({"_id": crawled_id})
    assert after is not None
    assert after["contentHtml"] == "<p>NỘI DUNG GỐC</p>" and after["excerpt"] == "Tóm tắt gốc"  # GIỮ nội dung gốc
    assert after["category"] == "hoc-vu" and after["sourceUrl"] == "https://phongdaotao.ntt.edu.vn/x"

    hide = await admin.call("PUT", f"/admin/news/{a['data']['id']}", news(isPublished=False, content="Nội dung mới"))
    assert hide["ok"]
    hidden = await db_test["news"].find_one({"_id": ObjectId(a["data"]["id"])})
    assert hidden is not None and hidden["isPublished"] is False
    assert hidden["contentHtml"] == "<p>Nội dung mới</p>" and hidden["excerpt"] == "Nội dung mới"
    listed = await admin.call("GET", "/admin/news?q=%5BZZC%5D")
    assert any(not i["isPublished"] for i in listed["data"]["items"])  # quản trị vẫn thấy tin ẩn

    assert (await admin.call("DELETE", f"/admin/news/{b['data']['id']}"))["ok"]
    assert await db_test["news"].find_one({"_id": ObjectId(b["data"]["id"])}) is None
    assert (await admin.call("DELETE", f"/admin/news/{b['data']['id']}"))["code"] == "NOT_FOUND"
    assert (await admin.call("PUT", f"/admin/news/{ObjectId()}", news()))["code"] == "NOT_FOUND"
    assert await audit_count(db_test, actorId=admin.oid, targetType="News") == 5  # 2 tạo + 2 sửa + 1 xóa


async def test_news_validation(admin: Api) -> None:
    for bad in (news(title="Ngắn"), news(category="khong-co"), news(tag="x" * 31), news(content="x" * 20_001)):
        assert (await admin.raw("POST", "/admin/news", bad)).status_code == 422


async def test_auto_excerpt_counts_utf16_like_js(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    # JS `slice(0, 200)` đếm emoji = 2 đơn vị → 100 emoji đầu là đủ 200; Python cắt theo ký tự sẽ ra 200 emoji
    res = await admin.call("POST", "/admin/news", news(content="😀" * 150 + "\n\nđuôi"))
    doc = await db_test["news"].find_one({"_id": ObjectId(res["data"]["id"])})
    assert doc is not None and doc["excerpt"] == "😀" * 100
