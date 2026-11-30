"""CÔNG CỤ DỮ LIỆU KIỂM THỬ cho các script HTTP phía Next (T6.06) — thay phần Mongoose/Better Auth của chúng.

Script TS kiểm thử qua HTTP (`scripts/check-guard.ts`, `check-security.ts`, dọn E2E `tests/e2e/cleanup.ts`) KHÔNG còn
kết nối DB trực tiếp: gọi lệnh này (`scripts/lib/testkit.ts`) để dựng/dọn dữ liệu, kết quả in ra JSON 1 dòng.

  python -m app.scripts.testkit check-db
  python -m app.scripts.testkit accounts-create '<json [{username, name, role}]>' <mật khẩu>
  python -m app.scripts.testkit accounts-delete <tên> [<tên>…]
  python -m app.scripts.testkit security-fixture | security-cleanup
  python -m app.scripts.testkit e2e-cleanup
  python -m app.scripts.testkit assistant-reset --student <MSSV>     # xóa hội thoại, đồng ý, lượt dùng Trợ lý của SV đó
  python -m app.scripts.testkit assistant-consent --student <MSSV>   # đặt sẵn đồng ý (phiên bản hiện tại, 18+)
  python -m app.scripts.testkit assistant-switch on|off              # công tắc Trợ lý AI trong DB (ngày bảo vệ)
  python -m app.scripts.testkit login-attempts-clear                 # E2E: xóa lượt đăng nhập của chính máy này
  python -m app.scripts.testkit last-mail <địa chỉ>                  # thư GIẢ mới nhất (E2E) — chỉ trên DB dkhp
  python -m app.scripts.testkit set-password --user <tên> [--db <db>]   # ĐÚNG 1 tài khoản (vd. PĐT quên) — HỎI mật khẩu
  python -m app.scripts.testkit set-passwords --db dkhp_prod [--keep <tên>=<mật khẩu>…] [--out <tệp>]
      # bản DEPLOY: đổi mật khẩu MỌI tài khoản (ngẫu nhiên, trừ --keep), thu hồi mọi phiên, ghi danh sách ra
      # .cache/mat-khau-<db>.txt (gitignore). Từ chối DB dev `dkhp`; luôn phải ghi rõ --db.
  python -m app.scripts.testkit preference-demo [--state open|closed] [--tag e2e] [--force]
      # Gđ 12: đợt nguyện vọng K2024 KTPM + 37 nguyện vọng sinh sẵn; DỜI đợt trực tiếp trùng đối tượng (lưu ngày gốc)
  python -m app.scripts.testkit preference-close [--tag e2e | --period <id>]   # đóng đợt ngay (E2E chốt được luôn)
  python -m app.scripts.testkit preference-undo [--period <id> | --tag e2e | --all] [--force]
      # hủy Enrollment đã ghi (đường lõi), trả chỗ giữ, trả ngày đợt trực tiếp, xóa đợt — chạy lại an toàn
  python -m app.scripts.testkit class-cancel-close [--tag demo] [--force]    # Gđ 13: đóng đợt từ 6′ trước (để hủy lớp)
  python -m app.scripts.testkit class-cancel-reopen [--tag demo] [--force]   # trả ngày gốc (lớp đã hủy KHÔNG mở lại)
  python -m app.scripts.testkit class-cancel-fixture --tag e2e               # 5 lớp A–E cho E2E (chỉ dkhp/dkhp_pytest)
  python -m app.scripts.testkit class-cancel-pending --tag e2e               # lớp E chỉ đổi trạng thái → "đang hủy dở"
  python -m app.scripts.testkit class-cancel-undo --tag e2e                  # xóa đúng dữ liệu fixture + trả ngày đợt
  python -m app.scripts.testkit payment-fixture --tag e2e|zzs    # Gđ 14: 3 SV (còn nợ · thừa · đối soát) — chỉ
  dkhp/dkhp_pytest
  python -m app.scripts.testkit payment-reset --tag e2e          # đầu MỖI ca E2E thanh toán: dựng lại trạng thái gốc
  python -m app.scripts.testkit payment-undo --tag e2e           # xóa lệnh/hoàn/thông báo/nhật ký/bộ đếm của fixture
  python -m app.scripts.testkit payment-age --tag e2e --code <MSSV> --minutes 30   # lùi hạn lệnh chờ (E2E "quá hạn")
"""

import asyncio
import getpass
import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.assistant import quota
from app.core.config import REPO_ROOT, settings
from app.core.db import Doc, close_client, get_client, get_database, with_transaction
from app.core.security import hash_password
from app.repositories.indexes import ensure_indexes
from app.scripts import class_cancel_kit, payment_kit
from app.scripts.preference_kit import SAFE_DBS, guard_db, preference_close, preference_demo, preference_undo
from app.services.admin_common import timestamp
from app.services.auth_service import credential_doc
from app.services.password_reset_service import account_key
from app.services.password_service import apply_new_password
from app.services.user_admin_service import generate_temp_password

USAGE = __doc__ or ""
DEMO_STUDENT = "2451010001"
SECURITY_GHOST = "zzs-khong-co"  # mã đăng nhập không tồn tại mà `check-security.ts` dùng
SECURITY_RESET_USER = "zzs-reset"  # tài khoản CÓ email trường cấp mà `check-security.ts` dựng cho mục quên mật khẩu


async def check_db(db: AsyncDatabase[Doc]) -> dict[str, Any]:
    """Kết nối + replica set (transaction chỉ chạy trên replica set — Atlas có sẵn)."""
    hello = await db.client.admin.command({"hello": 1})
    return {"database": db.name, "replicaSet": hello.get("setName"), "transactions": bool(hello.get("setName"))}


async def delete_accounts(db: AsyncDatabase[Doc], usernames: list[str]) -> int:
    names = [u.lower() for u in usernames]
    users = await db["user"].find({"username": {"$in": names}}, {"_id": 1}).to_list()
    ids = [u["_id"] for u in users]
    for col, flt in (
        ("auth_sessions", {"userId": {"$in": ids}}),
        ("account", {"userId": {"$in": ids}}),
        ("user", {"_id": {"$in": ids}}),
        ("loginlocks", {"username": {"$in": names}}),
    ):
        await db[col].delete_many(flt)
    return len(ids)


async def create_accounts(db: AsyncDatabase[Doc], rows: list[dict[str, str]], password: str) -> dict[str, str]:
    """Tài khoản đăng nhập (không hồ sơ SV/GV), cùng cấu trúc tài khoản PĐT tạo. Còn sót từ lần trước → xóa trước."""
    await ensure_indexes(db)
    await delete_accounts(db, [r["username"] for r in rows])
    password_hash = await hash_password(password)
    out: dict[str, str] = {}
    for r in rows:
        ts = timestamp()
        username = r["username"].strip().lower()
        uid = (
            await db["user"].insert_one(
                {
                    "name": r["name"],
                    "email": r.get("email") or f"{username}@kiemthu.lotrinh.local",
                    "emailVerified": True,
                    "username": username,
                    "displayUsername": r["username"].strip(),
                    "role": r["role"],
                    "createdAt": ts,
                    "updatedAt": ts,
                }
            )
        ).inserted_id
        await db["account"].insert_one(credential_doc(uid, password_hash, ts))
        out[r["username"]] = str(uid)
    return out


async def security_fixture(db: AsyncDatabase[Doc]) -> dict[str, Any]:
    """Lớp có SV (bất kỳ) + lớp có SV của GV KHÁC gv001 — cho kiểm thử IDOR của `check-security.ts`."""
    some = await db["classsections"].find_one({"enrolledCount": {"$gt": 0}}, {"_id": 1})
    gv = await db["lecturers"].find_one({"lecturerCode": "gv001"}, {"_id": 1})
    if some is None or gv is None:
        raise SystemExit("Chưa seed: thiếu lớp có sinh viên hoặc giảng viên gv001 — chạy `npm run seed`.")
    foreign = await db["classsections"].find_one(
        {"lecturerId": {"$ne": None, "$nin": [gv["_id"]]}, "enrolledCount": {"$gt": 0}}, {"_id": 1, "code": 1}
    )
    if foreign is None:
        raise SystemExit("Không có lớp nào của giảng viên khác gv001.")
    return {"someSectionId": str(some["_id"]), "foreignSectionId": str(foreign["_id"]), "foreignCode": foreign["code"]}


async def _clear_export_counters(db: AsyncDatabase[Doc]) -> int:
    """Lượt "Tải dữ liệu của tôi" trong ngày của SV demo (E2E / kiểm thử bảo mật chạy lặp lại được — trần 3/ngày)."""
    sv = await db["user"].find_one({"username": DEMO_STUDENT}, {"_id": 1})
    if sv is None:
        return 0
    return (await db["usage_counters"].delete_many({"_id": {"$regex": f"^export:{sv['_id']}:"}})).deleted_count


async def security_cleanup(db: AsyncDatabase[Doc]) -> dict[str, int]:
    news = await db["news"].delete_many({"title": {"$regex": r"^\[ZZS\]"}})
    locks = await db["loginlocks"].delete_many({"username": {"$regex": "^zzs-"}})
    exports = await _clear_export_counters(db)
    # Yêu cầu đặt lại mật khẩu của chính script (không gọi flush với yêu cầu thật → không thư nào được gửi)
    keys = [account_key(n) for n in (SECURITY_GHOST, SECURITY_RESET_USER, "phongdaotao")]
    await delete_accounts(db, [SECURITY_RESET_USER])
    resets = await db["password_resets"].delete_many({"usernameKey": {"$in": keys}})
    await db["usage_counters"].delete_many(
        {"_id": {"$regex": f"^pwreset:(ip:zzs-|confirm:zzs-|acct:({'|'.join(keys)}):)"}}
    )
    payments = (await payment_kit.payment_undo(db, tag="zzs"))["fixtures"] if db.name in SAFE_DBS else 0
    return {
        "news": news.deleted_count,
        "loginlocks": locks.deleted_count,
        "exports": exports,
        "resets": resets.deleted_count,
        "payments": payments,
    }


async def e2e_cleanup(db: AsyncDatabase[Doc]) -> dict[str, int]:
    """Dọn dữ liệu kiểm thử E2E (Playwright gọi TRƯỚC và SAU mỗi lượt) — không đụng dữ liệu demo khác.

    - học phần "ZZP…", tin "[E2E]…", bản ghi điểm RỖNG (cả 3 thành phần null) do kịch bản nhập điểm hoàn tác để lại;
    - khóa tạm của tên cố ý đăng nhập sai `2451010099` (chạy E2E ≥ 5 lần/ngày sẽ bị khóa đúng thiết kế);
    - lượt tải dữ liệu trong ngày của SV demo (T11.02);
    - yêu cầu đặt lại mật khẩu + thư giả + bộ đếm `pwreset:…` (T11.04);
    - tài khoản SV dải mã `99…` do kịch bản "đăng nhập lần đầu" tạo, kèm hồ sơ, phiên, khóa, nhật ký (T11.03);
    - học kỳ thử năm học `2090-2091` của `tuition.spec` (Gđ 14) — chỉ khi chưa có lớp/đợt nào gắn vào;
    - thông báo + hàng chờ do kịch bản của SV/GV demo sinh ra (seed không tạo thông báo/hàng chờ nào).
      ⚠ Bản TS cũ xóa hàng chờ theo `userId` — WaitlistEntry KHÔNG có trường đó (chỉ `studentId`) → chưa từng xóa
      được gì; bản này xóa theo `studentId` của SV demo.
    """
    out: dict[str, int] = {}
    out["courses"] = (await db["courses"].delete_many({"code": {"$regex": "^ZZP"}})).deleted_count
    out["news"] = (await db["news"].delete_many({"title": {"$regex": r"^\[E2E\]"}})).deleted_count
    out["semesters"] = await _delete_e2e_semesters(db)
    empty_grade = {"attendance": None, "midterm": None, "final": None, "finalScore": None, "isLocked": False}
    out["grades"] = (await db["grades"].delete_many(empty_grade)).deleted_count
    out["loginlocks"] = (await db["loginlocks"].delete_many({"username": "2451010099"})).deleted_count
    demo_users = await db["user"].find({"username": {"$in": [DEMO_STUDENT, "gv001"]}}, {"_id": 1}).to_list()
    user_ids: list[ObjectId] = [u["_id"] for u in demo_users]
    out["notifications"] = (await db["notifications"].delete_many({"userId": {"$in": user_ids}})).deleted_count
    demo_students = await db["students"].find({"userId": {"$in": user_ids}}, {"_id": 1}).to_list()
    student_ids = [s["_id"] for s in demo_students]
    out["waitlist"] = (await db["waitlistentries"].delete_many({"studentId": {"$in": student_ids}})).deleted_count
    out["exports"] = await _clear_export_counters(db)
    out["e2eStudents"] = await _delete_e2e_students(db)
    out["passwordResets"] = (await db["password_resets"].delete_many({})).deleted_count
    out["mails"] = (await db["mail_outbox"].delete_many({})).deleted_count
    out["resetCounters"] = (await db["usage_counters"].delete_many({"_id": {"$regex": "^pwreset:"}})).deleted_count
    # Gđ 12: đợt nguyện vọng "[E2E]" (kể cả khi lượt trước chết giữa chừng) — trả ngày đợt trực tiếp, hủy
    # Enrollment, chỗ giữ
    out["preferencePeriods"] = (await preference_undo(db, tag="e2e"))["periods"]
    # Gđ 13: fixture hủy lớp "e2e" (lớp, SV, thông báo của fixture) + trả ngày đợt — SAU nguyện vọng (dọn theo thứ tự)
    if db.name in SAFE_DBS:
        out["classCancel"] = (await class_cancel_kit.class_cancel_undo(db, tag="e2e"))["classes"]
        # Gđ 14: fixture thanh toán "e2e" (lệnh, lần hoàn, sổ VNPay giả, thông báo, nhật ký, bộ đếm `pay:`)
        out["payments"] = (await payment_kit.payment_undo(db, tag="e2e"))["fixtures"]
    return out


E2E_SEMESTER_YEAR = "2090-2091"  # năm học riêng của `tests/e2e/tuition.spec.ts` — không trùng seed/pytest


async def _delete_e2e_semesters(db: AsyncDatabase[Doc]) -> int:
    ids = [d["_id"] for d in await db["semesters"].find({"academicYear": E2E_SEMESTER_YEAR}, {"_id": 1}).to_list()]
    refs = ("classsections", "registrationperiods")
    used = [c for c in refs if ids and await db[c].find_one({"semesterId": {"$in": ids}})]
    if not ids or used:
        return 0
    return (await db["semesters"].delete_many({"_id": {"$in": ids}})).deleted_count


E2E_STUDENT_CODE = r"^99[0-9]{8}$"  # không trùng mã SV thật/mẫu (mã bắt đầu bằng năm nhập học)


async def _delete_e2e_students(db: AsyncDatabase[Doc]) -> int:
    profiles = await db["students"].find({"studentCode": {"$regex": E2E_STUDENT_CODE}}, {"userId": 1}).to_list()
    users = await db["user"].find({"username": {"$regex": E2E_STUDENT_CODE}}, {"_id": 1}).to_list()
    ids = [p["userId"] for p in profiles] + [u["_id"] for u in users]
    targets = ids + [p["_id"] for p in profiles]
    for col, flt in (
        ("auth_sessions", {"userId": {"$in": ids}}),
        ("account", {"userId": {"$in": ids}}),
        ("notifications", {"userId": {"$in": ids}}),
        ("loginlocks", {"username": {"$regex": E2E_STUDENT_CODE}}),
        ("auditlogs", {"$or": [{"targetId": {"$in": targets}}, {"actorId": {"$in": ids}}]}),
        ("students", {"_id": {"$in": [p["_id"] for p in profiles]}}),
        ("user", {"_id": {"$in": ids}}),
    ):
        await db[col].delete_many(flt)
    return len(profiles)


LOOPBACK = ["127.0.0.1", "::1", "::ffff:127.0.0.1", "unknown"]


async def login_attempts_clear(db: AsyncDatabase[Doc]) -> dict[str, int]:
    """Lượt đăng nhập của CHÍNH máy kiểm thử (bản ghi vốn tự xóa sau 60 giây). E2E đăng nhập qua form nhiều lần trong
    1 phút → chạm giới hạn 10 lần/phút/IP. KHÔNG nâng trần cho E2E: `check-security` kiểm chính giới hạn đó."""
    res = await db["login_attempts"].delete_many({"ip": {"$in": LOOPBACK}})
    return {"deleted": res.deleted_count}


async def last_mail(db: AsyncDatabase[Doc], to: str) -> dict[str, str]:
    """Thư giả mới nhất gửi tới `to`. Đọc `mail_outbox` của DB — KHÔNG theo nhà cung cấp mail của tiến trình testkit
    (tiến trình này đọc `.env.local`, khác backend đang chạy)."""
    if db.name != "dkhp" and "test" not in db.name:
        raise SystemExit(f"Từ chối: last-mail chỉ dùng trên DB dev/kiểm thử, không phải {db.name}.")
    docs = await db["mail_outbox"].find({"to": to.strip().lower()}).sort("_id", -1).to_list(1)
    if not docs:
        raise SystemExit(f"Chưa có thư giả nào gửi tới {to}.")
    m = re.search(r"\b(\d{8})\b", docs[0]["text"])
    return {"subject": docs[0]["subject"], "text": docs[0]["text"], "code": m.group(1) if m else ""}


async def _student_user_id(db: AsyncDatabase[Doc], code: str) -> ObjectId:
    student = await db["students"].find_one({"studentCode": code}, {"userId": 1})
    if student is None:
        raise SystemExit(f"Không có sinh viên {code} — chạy `npm run seed`.")
    return student["userId"]


async def assistant_reset(db: AsyncDatabase[Doc], code: str) -> dict[str, int]:
    """Dữ liệu Trợ lý AI của ĐÚNG 1 SV (E2E gọi trước mỗi ca). Không đụng bộ đếm toàn hệ thống / công tắc.

    `e2e-cleanup` cố ý KHÔNG xóa dữ liệu Trợ lý (tránh xóa lịch sử Minh test tay bằng tài khoản khác).
    """
    uid = await _student_user_id(db, code)
    return {
        "conversations": (await db["assistant_conversations"].delete_many({"userId": uid})).deleted_count,
        "consents": (await db["assistant_consents"].delete_many({"_id": uid})).deleted_count,
        "usage": (await db["assistant_usage"].delete_many({"userId": uid})).deleted_count,
    }


async def assistant_consent(db: AsyncDatabase[Doc], code: str) -> dict[str, str]:
    uid = await _student_user_id(db, code)
    await db["assistant_consents"].update_one(
        {"_id": uid},
        {"$set": {"version": settings.ai_consent_version, "ageConfirmed": True, "grantedAt": datetime.now(UTC)}},
        upsert=True,
    )
    return {"version": settings.ai_consent_version}


async def _store_password(db: AsyncDatabase[Doc], user_id: ObjectId, password: str) -> bool:
    """Qua CHÍNH hàm ghi mật khẩu của hệ thống (cờ, hạn, phiên, khóa tạm, phiên bản) — không tự sửa `account`."""
    password_hash = await hash_password(password)

    async def tx(s: AsyncClientSession) -> Doc | None:
        return await apply_new_password(db, user_id, password_hash, now=timestamp(), session=s)

    return await with_transaction(tx) is not None


async def set_password(db: AsyncDatabase[Doc], username: str, password: str) -> dict[str, str]:
    """Đặt mật khẩu cho ĐÚNG 1 tài khoản (PĐT quên mật khẩu — trước đây chỉ có lệnh đổi cả ~300 tài khoản)."""
    name = username.strip().lower()
    user = await db["user"].find_one({"username": name}, {"_id": 1})
    if user is None or not await _store_password(db, user["_id"], password):
        raise SystemExit(f"Không có tài khoản: {name}")
    return {"database": db.name, "username": name}


def _write_list(out: Path, lines: list[str]) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("".join(f"{line}\n" for line in lines), encoding="utf-8")


async def set_passwords(db: AsyncDatabase[Doc], keep: dict[str, str], out: Path) -> dict[str, Any]:
    """Đổi mật khẩu MỌI tài khoản của `db` (T10.06): README công khai mật khẩu mẫu → trên bản deploy ~300 tài khoản
    đăng nhập được và đốt hạn mức Trợ lý AI dùng chung. Ngẫu nhiên cho từng tài khoản (như mật khẩu tạm PĐT cấp), riêng
    `keep` (tài khoản dùng buổi bảo vệ) đặt theo yêu cầu. Thu hồi MỌI phiên. Danh sách chỉ ghi ra tệp, không in."""
    users = await db["user"].find({}, {"username": 1}).to_list()
    names = {str(u.get("username", "")) for u in users}
    missing = sorted(k for k in keep if k not in names)
    if missing:
        raise SystemExit(f"Không có tài khoản: {', '.join(missing)}")
    lines: list[str] = []
    skipped: list[str] = []

    async def one(u: Doc) -> None:
        name = str(u["username"])
        password = keep.get(name) or generate_temp_password()
        if await _store_password(db, u["_id"], password):
            lines.append(f"{name}\t{password}")
        else:
            skipped.append(name)  # không có bản ghi mật khẩu → KHÔNG ghi mật khẩu không dùng được (review)

    # Mỗi lần ghi mật khẩu đã thu hồi phiên của CHÍNH tài khoản đó; đếm trước để báo tổng số phiên mất hiệu lực
    revoked = await db["auth_sessions"].count_documents({})
    try:
        for i in range(0, len(users), 8):  # scrypt ~0,36 s/lần → 8 lần song song mỗi đợt
            await asyncio.gather(*(one(u) for u in users[i : i + 8]))
    finally:
        # Lỗi giữa chừng (mất kết nối Atlas…) vẫn GHI danh sách đã đổi + thu hồi phiên — không có tài khoản nào bị đổi
        # mà không ai biết mật khẩu mới (review)
        await asyncio.to_thread(_write_list, out, sorted(lines))
        await db["auth_sessions"].delete_many({})  # kể cả phiên của tài khoản bị bỏ qua
    return {
        "database": db.name,
        "updated": len(lines),
        "skipped": sorted(skipped),
        "kept": sorted(keep),
        "sessionsRevoked": revoked,
        "file": str(out),
    }


def _set_passwords_args(args: list[str]) -> tuple[str, dict[str, str], Path | None]:
    db_name, keep, out = "", {}, None
    it = iter(args)
    for a in it:
        if a == "--db":
            db_name = next(it, "")
        elif a == "--keep":
            # `--keep <tên>` → HỎI mật khẩu (không lộ trong lịch sử shell / danh sách tiến trình); `<tên>=<mk>` vẫn nhận
            name, sep, pw = next(it, "").partition("=")
            if not name:
                raise SystemExit("--keep cần dạng <tên> (sẽ hỏi mật khẩu) hoặc <tên>=<mật khẩu>")
            if not sep:
                pw = getpass.getpass(f"Mật khẩu giữ cho {name.strip()}: ")
            if not pw:
                raise SystemExit(f"Mật khẩu cho {name.strip()} rỗng")
            keep[name.strip().lower()] = pw
        elif a == "--out":
            out = Path(next(it, ""))
        else:
            raise SystemExit(f"Tham số lạ: {a}")
    if not db_name:
        raise SystemExit("Cần ghi rõ --db <tên DB bản deploy> (không bao giờ tự chọn DB).")
    if db_name == "dkhp":
        raise SystemExit("Từ chối: dkhp là DB máy dev (giữ mật khẩu mẫu cho E2E / test tay).")
    return db_name, keep, out


def _set_password_args(args: list[str]) -> tuple[str, str]:
    """→ (tên đăng nhập, tên DB hoặc "" = DB trong MONGODB_URI)."""
    user, db_name = "", ""
    it = iter(args)
    for a in it:
        if a == "--user":
            user = next(it, "")
        elif a == "--db":
            db_name = next(it, "")
        else:
            raise SystemExit(f"Tham số lạ: {a}")
    if not user:
        raise SystemExit("Cần --user <tên đăng nhập>.")
    return user, db_name


def _ask_password(label: str) -> str:
    """Hỏi 2 lần (không lộ trong lịch sử shell / danh sách tiến trình), tối thiểu 8 ký tự."""
    first = getpass.getpass(f"Mật khẩu mới cho {label}: ")
    if len(first) < 8:
        raise SystemExit("Mật khẩu tối thiểu 8 ký tự.")
    if getpass.getpass("Nhập lại: ") != first:
        raise SystemExit("Nhập lại không khớp.")
    return first


def _flags(args: list[str], names: set[str]) -> dict[str, str]:
    """`--ten giá-trị` → {"--ten": "giá-trị"} (chỉ các tên cho phép)."""
    out: dict[str, str] = {}
    for i, a in enumerate(args):
        if a in names and i + 1 < len(args):
            out[a] = args[i + 1]
    return out


async def run(argv: list[str]) -> Any:
    db = get_database()
    cmd, args = (argv[0], argv[1:]) if argv else ("", [])
    match cmd:
        case "check-db":
            return await check_db(db)
        case "accounts-create" if len(args) == 2:
            return await create_accounts(db, json.loads(args[0]), args[1])
        case "accounts-delete" if args:
            return {"deleted": await delete_accounts(db, args)}
        case "security-fixture":
            return await security_fixture(db)
        case "security-cleanup":
            return await security_cleanup(db)
        case "e2e-cleanup":
            return await e2e_cleanup(db)
        case "assistant-reset" if len(args) == 2 and args[0] == "--student":
            return await assistant_reset(db, args[1])
        case "assistant-consent" if len(args) == 2 and args[0] == "--student":
            return await assistant_consent(db, args[1])
        case "login-attempts-clear":
            return await login_attempts_clear(db)
        case "last-mail" if len(args) == 1:
            return await last_mail(db, args[0])
        case "set-password":
            user, db_name = _set_password_args(args)
            target = get_client()[db_name] if db_name else db
            return await set_password(target, user, _ask_password(f"{user} ({target.name})"))
        case "set-passwords":
            db_name, keep, out = _set_passwords_args(args)
            target = get_client()[db_name]
            return await set_passwords(target, keep, out or REPO_ROOT / ".cache" / f"mat-khau-{db_name}.txt")
        case "assistant-switch" if args in (["on"], ["off"]):
            await quota.set_switch(db, args[0] == "on")
            return {"enabled": args[0] == "on"}
        case "preference-demo":
            opts = _flags(args, {"--state", "--tag"})
            guard_db(db.name, "--force" in args)
            state = opts.get("--state", "open")
            if state not in ("open", "closed"):
                raise SystemExit(USAGE)
            return await preference_demo(db, state=state, tag=opts.get("--tag"))
        case "preference-close":
            opts = _flags(args, {"--tag", "--period"})
            guard_db(db.name, "--force" in args)
            return await preference_close(db, tag=opts.get("--tag"), period_id=opts.get("--period"))
        case "preference-undo":
            opts = _flags(args, {"--tag", "--period"})
            guard_db(db.name, "--force" in args)
            return await preference_undo(
                db, tag=opts.get("--tag"), period_id=opts.get("--period"), all_="--all" in args
            )
        case "class-cancel-close" | "class-cancel-reopen":
            tag = _flags(args, {"--tag"}).get("--tag", "demo")
            if cmd == "class-cancel-close":
                return await class_cancel_kit.class_cancel_close(db, tag=tag, force="--force" in args)
            return await class_cancel_kit.class_cancel_reopen(db, tag=tag, force="--force" in args)
        case "class-cancel-fixture" | "class-cancel-pending" | "class-cancel-undo":
            tag = _flags(args, {"--tag"}).get("--tag", "e2e")
            fn = {
                "class-cancel-fixture": class_cancel_kit.class_cancel_fixture,
                "class-cancel-pending": class_cancel_kit.class_cancel_pending,
                "class-cancel-undo": class_cancel_kit.class_cancel_undo,
            }[cmd]
            return await fn(db, tag=tag)
        case "payment-fixture" | "payment-reset" | "payment-undo":
            tag = _flags(args, {"--tag"}).get("--tag", "e2e")
            pay = {
                "payment-fixture": payment_kit.payment_fixture,
                "payment-reset": payment_kit.payment_reset,
                "payment-undo": payment_kit.payment_undo,
            }[cmd]
            return await pay(db, tag=tag)
        case "payment-ipn-sample":
            return await payment_kit.payment_ipn_sample(db, tag=_flags(args, {"--tag"}).get("--tag", "zzs"))
        case "payment-fake-complete":
            opts = _flags(args, {"--tag", "--code", "--outcome"})
            if "--code" not in opts:
                raise SystemExit(USAGE)
            return await payment_kit.payment_fake_complete(
                db, tag=opts.get("--tag", "e2e"), code=opts["--code"], outcome=opts.get("--outcome", "success_no_ipn")
            )
        case "payment-age":
            opts = _flags(args, {"--tag", "--code", "--minutes"})
            if "--code" not in opts:
                raise SystemExit(USAGE)
            return await payment_kit.payment_age(
                db, tag=opts.get("--tag", "e2e"), code=opts["--code"], minutes=int(opts.get("--minutes", "30"))
            )
        case _:
            raise SystemExit(USAGE)


async def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    try:
        result = await run(sys.argv[1:])
    finally:
        await close_client()
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    asyncio.run(main())
