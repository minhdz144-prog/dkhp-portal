"""Khung nhìn học phí của 1 học kỳ — module LÁ (review 29/11, L5): bảng đăng ký / Trợ lý AI / học phí đọc 2 khóa
học phí mà không phải import `semester_service` (kéo theo `allocation_service` → lõi đăng ký)."""

from typing import Any

from app.schemas.common import iso_js


def tuition_view(d: dict[str, Any]) -> dict[str, Any]:
    """Gđ 14: 2 khóa học phí CHỈ khi học kỳ đã có đơn giá → phản hồi của học kỳ chưa công bố giống hệt trước."""
    if d.get("tuitionPerCredit") is None:
        return {}
    view: dict[str, Any] = {"tuitionPerCredit": d["tuitionPerCredit"]}
    if d.get("tuitionDueAt") is not None:
        view["tuitionDueAt"] = iso_js(d["tuitionDueAt"])
    return view
