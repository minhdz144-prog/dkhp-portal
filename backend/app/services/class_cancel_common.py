"""HỦY LỚP HỌC PHẦN (Gđ 13) — phần DÙNG CHUNG, không import service nào khác.

Tách khỏi `class_cancel_service` vì vòng import: `registration_period_service` (chặn mở đợt khi còn lớp hủy dở) và
`dashboard_service` (thẻ "đang hủy dở") cần các hàm này, còn `class_cancel_service` → `allocation_service` →
`preference_period_service` → `registration_period_service`.

CỬA SỔ HỦY LỚP (red team RT6): đợt đăng ký `p` CHẶN hủy lớp khi `openAt − 15′ ≤ now < max(closeAt, cancelDeadline) + 5′`
- sau khi đóng (tính cả hạn hủy được phép SAU giờ đóng) phải chờ ≥ 5′ = "Đồng bộ sĩ số" chờ lớp yên (> 120 s thử lại
  của 1 transaction) → không request đăng ký / hủy nào của SV còn chạy với giờ cũ của đợt;
- không hủy trong 15′ trước khi 1 đợt mở (đang dọn dở mà đợt mở → SV đăng ký lớp đang hủy / bị luật 5 chặn).
"""

from collections.abc import Iterable
from datetime import datetime, timedelta
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc

CLOSED_MARGIN = timedelta(minutes=5)  # = class_section_service.RECONCILE_QUIET (test chốt bằng nhau)
OPENING_MARGIN = timedelta(minutes=15)

# ≡ CANCEL_REASONS của `src/lib/class-cancel/reasons.ts` (vitest đọc tệp này)
REASON_LABEL: dict[str, str] = {
    "below_min": "Không đủ sĩ số tối thiểu",
    "lecturer_unavailable": "Giảng viên không thể giảng dạy",
    "room_unavailable": "Không bố trí được phòng học",
    "other": "Lý do khác",
}


def period_end(p: Doc) -> datetime:
    """Mốc cuối cùng SV còn thao tác được trong đợt: đóng đăng ký hoặc hết hạn hủy (hạn hủy được phép SAU giờ đóng)."""
    deadline = p.get("cancelDeadline")
    return max(p["closeAt"], deadline) if deadline else p["closeAt"]


def period_blocks(p: Doc, now: datetime) -> bool:
    return p["openAt"] - OPENING_MARGIN <= now < period_end(p) + CLOSED_MARGIN


def blocking_periods(periods: Iterable[Doc], now: datetime) -> list[Doc]:
    return [p for p in periods if period_blocks(p, now)]


def cancel_from(blocking: list[Doc]) -> datetime:
    """Sớm nhất lúc nào hủy được (khi chỉ còn các đợt đang chặn): 5′ sau mốc cuối của đợt chặn muộn nhất."""
    return max(period_end(p) for p in blocking) + CLOSED_MARGIN


def period_open_or_soon(p: Doc, now: datetime) -> bool:
    """Đợt đang mở / còn hạn hủy / mở trong 15′ — lúc đó còn lớp hủy dở thì không lưu được đợt (`CANCEL_PENDING`;
    hạn hủy tính vì SV hủy đăng ký kéo theo đôn hàng chờ — review M2). Đóng sớm 1 đợt (đóng + hạn hủy ≤ bây giờ) vẫn
    lưu được."""
    return p["openAt"] - OPENING_MARGIN <= now < period_end(p)


async def pending_cancellations(
    db: AsyncDatabase[Doc], semester_id: ObjectId, session: AsyncClientSession | None = None
) -> list[dict[str, Any]]:
    """Lớp ĐANG HỦY DỞ của học kỳ = đã `cancelled` mà còn sĩ số (SV chưa dọn / chỗ đang giữ) hoặc còn người chờ.

    Không lưu cờ "đang hủy dở" — suy ra từ dữ liệu (không có trạng thái thứ 3 để quên cập nhật)."""
    cancelled = (
        await db["classsections"]
        .find({"semesterId": semester_id, "status": "cancelled"}, {"code": 1, "enrolledCount": 1}, session=session)
        .sort("code", 1)
        .to_list()
    )
    if not cancelled:
        return []
    waiting = set(
        await db["waitlistentries"].distinct(
            "classSectionId", {"classSectionId": {"$in": [c["_id"] for c in cancelled]}}, session=session
        )
    )
    return [
        {"id": str(c["_id"]), "code": c["code"]}
        for c in cancelled
        if (c.get("enrolledCount") or 0) > 0 or c["_id"] in waiting
    ]
