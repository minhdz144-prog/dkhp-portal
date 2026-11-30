"""Bộ điều phối 1 câu hỏi qua HTTP thật (`POST /me/assistant/messages`, NDJSON) với AI GIẢ có kịch bản.

Mỗi test: collection Trợ lý rỗng (`adb`), SV mới (phiên thật + hồ sơ + đồng ý), provider giả ghi lại request gửi model.
"""

import logging
import uuid
from datetime import timedelta
from typing import Any

from bson import ObjectId
from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.assistant import quota
from app.assistant.llm import Call, LlmRequest, Raise, Say, ScriptedProvider
from app.core.config import settings
from app.core.db import Doc
from tests.assistant.conftest import StudentApi, api_now, make_student, parse_ndjson


def body(text: str, conversation_id: str | None = None, client_id: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"text": text, "clientId": client_id or str(uuid.uuid4())}
    if conversation_id:
        out["conversationId"] = conversation_id
    return out


async def ask(sv: StudentApi, payload: dict[str, Any]) -> tuple[int, list[dict[str, Any]], Any]:
    res = await sv.api.raw("POST", "/me/assistant/messages", payload)
    if res.headers.get("content-type", "").startswith("application/x-ndjson"):
        return res.status_code, parse_ndjson(res.content), res
    return res.status_code, [], res


def kinds(events: list[dict[str, Any]]) -> list[str]:
    return [e["t"] for e in events]


async def conversation(db: AsyncDatabase[Doc], cid: str) -> Doc:
    doc = await db["assistant_conversations"].find_one({"_id": ObjectId(cid)})
    assert doc is not None
    return doc


async def global_calls(db: AsyncDatabase[Doc]) -> int:
    docs = await db["assistant_usage"].find({"kind": "global_day"}).to_list()
    return sum(d["count"] for d in docs)


async def test_plain_answer_streams_and_is_saved(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    use_llm(ScriptedProvider({"Xin chào": [(Say(("Chào ", "bạn!")),)]}))
    sv = await make_student(client, adb)
    status, events, res = await ask(sv, body("Xin chào"))
    assert status == 200
    assert res.headers["cache-control"] == "no-store, no-transform" and res.headers["x-accel-buffering"] == "no"
    assert kinds(events) == ["start", "status", "delta", "delta", "done"]
    start, done = events[0], events[-1]
    assert start["title"] == "Xin chào" and start["masked"] is False
    assert done["text"] == "Chào bạn!" and done["cards"] == [] and done["grounded"] is True
    conv = await conversation(adb, start["conversationId"])
    assert [(m["role"], m.get("status")) for m in conv["messages"]] == [("user", None), ("assistant", "done")]
    assert conv["messages"][1]["id"] == done["messageId"] == start["messageId"]
    assert conv["expiresAt"] - conv["updatedAt"] == timedelta(days=180)
    assert await adb["assistant_usage"].count_documents({"kind": "lock"}) == 0  # khóa đã nhả
    assert await global_calls(adb) == 1


async def test_tool_rounds_charge_each_model_call(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    log: list[LlmRequest] = []
    q = "Đăng ký thế nào?"
    use_llm(
        ScriptedProvider(
            {
                q: [
                    (Call("get_guide", {"query": "đăng ký học phần"}), Call("get_guide", {"query": "danh sách chờ"})),
                    (Call("get_grades", {"scope": "summary"}),),
                    (Say(("Bạn xem [hướng dẫn](/huong-dan#dang-ky-hoc-phan).",)),),
                ]
            },
            log=log,
        )
    )
    sv = await make_student(client, adb)
    _, events, _ = await ask(sv, body(q))
    statuses = [e for e in events if e["t"] == "status"]
    assert [s.get("tool") for s in statuses if s["phase"] == "tool"] == ["get_guide", "get_guide", "get_grades"]
    assert len(log) == 3 and await global_calls(adb) == 3  # mỗi request tới model trừ đúng 1 lượt
    # function_result đúng call_id của vòng trước
    assert [r.call_id for r in log[1].rounds[0].results] == ["fake-0-0", "fake-0-1"]
    done = events[-1]
    assert done["t"] == "done" and {c["tool"] for c in done["cards"]} == {"get_guide", "get_grades"}
    assert "[hướng dẫn](/huong-dan#dang-ky-hoc-phan)" in done["text"]


async def test_endless_tool_calls_are_capped(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    log: list[LlmRequest] = []
    loop = (Call("get_guide", {"query": "x"}), Say(("…",)))
    use_llm(ScriptedProvider({"lặp": [loop, loop, loop, loop, loop, loop]}, log=log))
    sv = await make_student(client, adb)
    _, events, _ = await ask(sv, body("lặp"))
    assert len(log) == settings.ai_max_model_calls == 4
    assert [r.tool_choice for r in log] == ["auto", "auto", "auto", "none"]
    assert events[-1]["t"] == "done"


async def test_bad_tool_args_are_returned_to_model(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    log: list[LlmRequest] = []
    q = "sai tham số"
    use_llm(ScriptedProvider({q: [(Call("explain_registration", {"class_code": "abc"}),), (Say(("ok",)),)]}, log=log))
    sv = await make_student(client, adb)
    await ask(sv, body(q))
    assert log[1].rounds[0].results[0].data == {"error": "invalid_arguments"}


async def test_error_mid_stream_saves_filtered_partial_and_releases(
    client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any
) -> None:
    q = "lỗi giữa chừng"
    use_llm(ScriptedProvider({q: [(Say(("Gọi 0901234567 ", "nhé")), Raise("unavailable"))]}))
    sv = await make_student(client, adb)
    _, events, _ = await ask(sv, body(q))
    err = events[-1]
    assert err["t"] == "error" and err["code"] == "AI_UNAVAILABLE" and err["retry"] is True
    conv = await conversation(adb, events[0]["conversationId"])
    msg = conv["messages"][1]
    assert msg["status"] == "error" and "0901234567" not in msg["text"] and "nhé" in msg["text"]
    assert await adb["assistant_usage"].count_documents({"kind": "lock"}) == 0


async def test_llm_error_kinds(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    use_llm(
        ScriptedProvider(
            {
                "a": [(Raise("safety"),)],
                "b": [(Raise("rate_limited"),)],
                "c": [(Raise("quota_exhausted"),)],
                "d": [(Raise("timeout"),)],
            }
        )
    )
    sv = await make_student(client, adb)
    got = {}
    for q in "abdc":  # "c" bật cờ hết ngày → để cuối
        _, events, _ = await ask(sv, body(q))
        got[q] = (events[-1]["code"], events[-1]["retry"])
        assert events[-1]["message"]  # câu tiếng Việt
    assert got == {
        "a": ("AI_BLOCKED", False),
        "b": ("AI_RATE_LIMITED", True),
        "c": ("AI_QUOTA_EXHAUSTED", False),
        "d": ("AI_TIMEOUT", True),
    }
    flag = await adb["assistant_usage"].find_one({"_id": "exhausted"})
    assert flag is not None  # Google hết ngày → cờ, câu sau trả ngay
    status, _, res = await ask(sv, body("e"))
    assert status == 429 and res.json()["code"] == "AI_GLOBAL_DAILY_LIMIT"


async def test_turn_deadline(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any, monkeypatch: Any) -> None:
    from app.assistant import orchestrator

    # Hạn phải dài hơn phần chuẩn bị (~9 lệnh DB): 0,3 s từng hết hạn TRƯỚC lượt gọi model khi Atlas chậm ~34 ms/lệnh
    monkeypatch.setattr(orchestrator, "_deadline_s", lambda: 2.0)
    log: list[LlmRequest] = []
    use_llm(ScriptedProvider({"chậm": [(Say(("a", "b", "c"), delay=3.0),), (Say(("x",)),)]}, log=log))
    sv = await make_student(client, adb)
    _, events, _ = await ask(sv, body("chậm"))
    assert events[-1]["code"] == "AI_TIMEOUT" and len(log) == 1
    assert await adb["assistant_usage"].count_documents({"kind": "lock"}) == 0


async def test_cheap_checks_never_charge(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    use_llm(ScriptedProvider({"hỏi": [(Say(("đáp",)),)]}))
    sv = await make_student(client, adb, consent=False)
    # 1) chưa đồng ý
    status, _, res = await ask(sv, body("hỏi"))
    assert status == 403 and res.json()["code"] == "AI_CONSENT_REQUIRED"
    # 2) phiên bản đồng ý cũ
    await adb["assistant_consents"].insert_one({"_id": sv.uid, "version": "cu", "ageConfirmed": True})
    status, _, res = await ask(sv, body("hỏi"))
    assert status == 403 and res.json()["code"] == "AI_CONSENT_REQUIRED"
    await adb["assistant_consents"].update_one({"_id": sv.uid}, {"$set": {"version": settings.ai_consent_version}})
    # 3) hội thoại của người khác
    other = await make_student(client, adb)
    _, ev, _ = await ask(other, body("hỏi"))
    status, _, res = await ask(sv, body("hỏi", ev[0]["conversationId"]))
    assert status == 404 and res.json()["code"] == "NOT_FOUND"
    # 4) hội thoại đầy (40 tin)
    full = await adb["assistant_conversations"].insert_one(
        {"userId": sv.uid, "title": "t", "messages": [{"id": str(i), "role": "user", "text": "x"} for i in range(40)]}
    )
    status, _, res = await ask(sv, body("hỏi", str(full.inserted_id)))
    assert status == 409 and res.json()["code"] == "AI_CONVERSATION_FULL"
    # 5) lặp clientId → phát lại câu cũ, KHÔNG gọi model
    cid = str(uuid.uuid4())
    _, first, _ = await ask(sv, body("hỏi", client_id=cid))
    calls_after_first = await global_calls(adb)
    used_after_first = await quota.used_today(adb, sv.uid, api_now())
    _, again, _ = await ask(sv, body("hỏi", client_id=cid))
    assert kinds(again) == ["start", "done"] and again[-1]["text"] == first[-1]["text"]
    assert await global_calls(adb) == calls_after_first
    assert await quota.used_today(adb, sv.uid, api_now()) == used_after_first == 1  # 4 lần bị từ chối: không trừ


async def test_global_limit_on_first_call_refunds_student(
    client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any, monkeypatch: Any
) -> None:
    from app.assistant import orchestrator

    monkeypatch.setattr(orchestrator, "settings", settings.model_copy(update={"ai_global_calls_per_day": 0}))
    use_llm(ScriptedProvider({"hỏi": [(Say(("đáp",)),)]}))
    sv = await make_student(client, adb)
    _, events, _ = await ask(sv, body("hỏi"))
    assert events[-1]["t"] == "error" and events[-1]["code"] == "AI_GLOBAL_DAILY_LIMIT"
    assert await quota.used_today(adb, sv.uid, api_now()) == 0  # lượt đầu bị toàn hệ thống từ chối → hoàn lượt SV


async def test_request_sent_to_model(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    log: list[LlmRequest] = []
    provider = ScriptedProvider({}, default=[(Call("get_guide", {"query": "đăng ký"}),), (Say(("đáp",)),)], log=log)
    use_llm(provider)
    sv = await make_student(client, adb)
    _, ev, _ = await ask(sv, body("câu 1"))
    cid = ev[0]["conversationId"]
    for i in range(2, 9):
        # không vướng trần phút (5 câu/SV, 12 lượt gọi toàn hệ thống) — test đo nội dung request, không đo hạn mức
        await adb["assistant_usage"].delete_many({"kind": {"$in": ["user_minute", "global_call"]}})
        _, ev, _ = await ask(sv, body(f"câu {i}", cid))
        assert ev[-1]["t"] == "done", ev[-1]
    log.clear()
    _, ev, _ = await ask(sv, body("SĐT của mình 0901 234 567", cid))
    assert ev[0]["masked"] is True
    req = log[0]
    assert req.question == "SĐT của mình [số]"
    assert len(req.history) == 2 * settings.ai_history_turns  # ≤ 6 lượt gần nhất, chỉ chữ
    assert [m.role for m in req.history[:2]] == ["user", "model"] and req.history[0].text == "câu 3"
    assert req.rounds == []  # không gửi lại kết quả công cụ của lượt cũ
    assert {m.text for m in req.history if m.role == "model"} == {"đáp"}  # lượt cũ chỉ còn CHỮ trả lời
    assert "Hôm nay" in req.system and "giờ Việt Nam" in req.system
    stored = await conversation(adb, cid)
    assert all("0901 234 567" not in m["text"] for m in stored["messages"])


async def test_sanitize_and_code_flag_on_done(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    q = "bị tiêm"
    use_llm(
        ScriptedProvider(
            {
                q: [
                    (
                        Say(
                            (
                                "![a](https://x.example/y.png) ",
                                "<img src=x onerror=alert(1)> ",
                                "Lớp SE9999-01, gọi a@b.com",
                            )
                        ),
                    )
                ]
            }
        )
    )
    sv = await make_student(client, adb)
    _, ev, _ = await ask(sv, body(q))
    done = ev[-1]
    for bad in ("https://", "<img", "a@b.com", "onerror"):
        assert bad not in done["text"]
    assert done["grounded"] is False  # SE9999-01 không có trong dữ liệu công cụ


async def test_stale_streaming_message_reads_as_error(
    client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any
) -> None:
    log: list[LlmRequest] = []
    use_llm(ScriptedProvider({}, default=[(Say(("đáp",)),)], log=log))
    sv = await make_student(client, adb)
    old = api_now() - timedelta(seconds=settings.ai_lock_ttl_s + 5)
    conv = await adb["assistant_conversations"].insert_one(
        {
            "userId": sv.uid,
            "title": "cũ",
            "clientIds": ["c1"],
            "updatedAt": old,
            "messages": [
                {"id": "u1", "role": "user", "text": "câu dở", "clientId": "c1", "at": old},
                {"id": "a1", "role": "assistant", "status": "streaming", "text": "đang…", "startedAt": old, "at": old},
            ],
        }
    )
    cid = str(conv.inserted_id)
    res = await sv.api.raw("GET", f"/me/assistant/conversations/{cid}")
    msgs = res.json()["data"]["messages"]
    assert msgs[1]["status"] == "error" and msgs[1]["errorCode"] == "AI_INTERRUPTED"
    await ask(sv, body("câu mới", cid))
    assert log[0].history == []  # cặp hỏi–đáp hỏng bị bỏ → không có 2 tin người dùng liền nhau


async def test_logs_have_no_content(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any, caplog: Any) -> None:
    # Mức INFO cho mọi logger (như chạy thật: uvicorn info) + DEBUG cho logger của app. Lệnh DEBUG của pymongo
    # (in nguyên
    # lệnh DB) chỉ bật khi ai đó tự hạ mức log của pymongo — không phải cấu hình chạy thật.
    caplog.set_level(logging.INFO)
    caplog.set_level(logging.DEBUG, logger="lo_trinh")
    secret_q, secret_a = "Câu hỏi riêng tư XYZ", "Câu trả lời riêng tư QWE"
    use_llm(ScriptedProvider({secret_q: [(Say((secret_a,)),)], "lỗi": [(Raise("unavailable", "phần dở QWE"),)]}))
    sv = await make_student(client, adb)
    await ask(sv, body(secret_q))
    await ask(sv, body("lỗi"))
    text = "\n".join(f"{r.name} {r.getMessage()}" for r in caplog.records)
    assert "XYZ" not in text and "QWE" not in text and sv.api.actor["id"] not in text
    assert any("assistant turn" in r.getMessage() for r in caplog.records)
