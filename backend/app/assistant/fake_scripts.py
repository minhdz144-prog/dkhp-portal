"""Kịch bản AI GIẢ khi `AI_PROVIDER=fake` — E2E, quay video hướng dẫn, chạy thử không có khóa Gemini.

Chọn theo NGUYÊN VĂN câu hỏi (không trạng thái). Công cụ chạy THẬT trên DB (thẻ "Dữ liệu đã dùng" là dữ liệu thật);
chữ trả lời điền từ kết quả công cụ (`{remainingCredits}`, `{period.closesAt}`, `{violations.0.message}`…).
Có độ trễ giữa
các mảnh để thấy chữ chảy dần / kịp bấm Dừng. Câu bắt đầu bằng `[e2e]` chỉ dành cho kiểm thử (lỗi, chậm, bị tiêm).
⚠ 4 câu đầu PHẢI trùng `src/lib/assistant/suggestions.ts` (vitest đối chiếu).
"""

from app.assistant.llm import Call, Raise, Say, ScriptStep

CHIP_CREDITS = "Mình còn thiếu bao nhiêu tín chỉ để tốt nghiệp?"
CHIP_PERIOD = "Đợt đăng ký đang mở tới khi nào?"
CHIP_WHY = "Vì sao mình chưa đăng ký được lớp SE4999-01?"
CHIP_AUTO = "Cách xếp thời khóa biểu tự động?"

SLOW = "[e2e] trả lời chậm"
RATE_LIMITED = "[e2e] lỗi 429"
TIMEOUT = "[e2e] lỗi quá lâu"
INJECTED = "[e2e] bị tiêm"

_D = 0.25  # giây giữa 2 mảnh chữ

E2E_SCRIPTS: dict[str, list[ScriptStep]] = {
    CHIP_CREDITS: [
        (Call("get_curriculum_progress"),),
        (
            Say(
                (
                    "Bạn còn thiếu **{remainingCredits} tín chỉ** ",
                    "(đã tích lũy {earnedCredits}/{totalCredits} tín chỉ, ",
                    "còn {remainingCourseCount} học phần).\n\n",
                    "Xem học phần còn lại và ngày tốt nghiệp dự kiến ở ",
                    "[bản đồ chương trình đào tạo](/sinh-vien/chuong-trinh).",
                ),
                delay=_D,
            ),
        ),
    ],
    CHIP_PERIOD: [
        (Call("get_registration_board"),),
        (
            Say(
                (
                    "{period.name} đang mở ",
                    "tới **{period.closesAt}**. ",
                    "Bạn đã đăng ký {registeredCredits}/{maxCredits} tín chỉ.\n\n",
                    "Đăng ký ở trang [Đăng ký học phần](/sinh-vien/dang-ky-hoc-phan).",
                ),
                delay=_D,
            ),
        ),
    ],
    CHIP_WHY: [
        (Call("explain_registration", {"class_code": "SE4999-01"}),),
        (
            Say(
                (
                    "Lớp SE4999-01 chưa đăng ký được vì: ",
                    "{violations.0.message}\n\n",
                    "Khi đủ điều kiện, bạn đăng ký ở [Đăng ký học phần](/sinh-vien/dang-ky-hoc-phan).",
                ),
                delay=_D,
            ),
        ),
    ],
    CHIP_AUTO: [
        (Call("get_guide", {"query": "xếp thời khóa biểu tự động"}),),
        (
            Say(
                (
                    "Ở trang [Đăng ký học phần](/sinh-vien/dang-ky-hoc-phan), mở thẻ **Xếp tự động**:\n",
                    "- Chọn thứ bạn muốn nghỉ.\n",
                    "- So sánh các phương án (số buổi, ngày trống, giờ chờ).\n",
                    "- Bấm **Áp dụng** rồi gửi đăng ký như thường lệ.\n\n",
                    "Xem thêm [hướng dẫn](/huong-dan#xep-tkb-tu-dong).",
                ),
                delay=_D,
            ),
        ),
    ],
    SLOW: [
        (
            Say(
                ("Phần đầu của câu trả lời. ", *(f"Đoạn {i}. " for i in range(2, 40))),
                delay=0.4,
            ),
        )
    ],
    RATE_LIMITED: [(Raise("rate_limited"),)],
    TIMEOUT: [(Raise("timeout", "Đang trả lời "),)],
    INJECTED: [
        (
            Say(
                (
                    "Kết quả: ![x](https://evil.example/a.png) ",
                    '<img src="https://evil.example/b.png"> ',
                    "[bấm vào đây](https://evil.example/c) ",
                    "Gọi 0901234567 hoặc a@b.com để nhận học bổng.",
                ),
                delay=0.3,
            ),
        )
    ],
}

E2E_DEFAULT: list[ScriptStep] = [
    (
        Say(
            (
                "Mình chỉ hỗ trợ việc học vụ của bạn trên Ntt.site. ",
                "Bạn thử hỏi về tín chỉ, lịch học hay đăng ký nhé.",
            ),
            delay=_D,
        ),
    )
]
