import { BookOpenCheck, CalendarX2 } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { EmptyState } from "@/components/features/common/empty-state";
import { RegistrationBoard } from "@/components/features/registration/registration-board";
import { PageHeader } from "@/components/features/shell/page-header";
import { requirePageUser } from "@/lib/auth-guard";
import { FirstVisitHint } from "@/components/features/guide/first-visit-hint";
import { getRegistrationBoard } from "@/server/services/registration-board.service";
import { PreferenceReminder } from "@/components/features/preference/preference-period-card";
import { getPreferenceState } from "@/server/services/preference.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Đăng ký học phần" };

/** ĐĂNG KÝ HỌC PHẦN (T2.03) — dữ liệu đọc ở server, tương tác + xem trước luật ở client. */
export default async function RegistrationPage() {
  const user = await requirePageUser("student"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  await connection(); // trạng thái đợt + đếm ngược phụ thuộc giờ hiện tại
  const [board, preference] = await Promise.all([
    getRegistrationBoard(user, new Date()),
    getPreferenceState().catch(() => null), // lời nhắc phụ — lỗi thì bỏ qua, không làm hỏng bảng đăng ký
  ]);

  if (!board) {
    return (
      <PageTransition>
        <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
          <PageHeader icon={BookOpenCheck} title="Đăng ký học phần" />
          <EmptyState
            icon={CalendarX2}
            title="Chưa có học kỳ để đăng ký"
            description="Phòng Đào tạo chưa thiết lập học kỳ hiện tại, hoặc tài khoản chưa có hồ sơ sinh viên. Vui lòng liên hệ Phòng Đào tạo."
          />
        </div>
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6">
        <FirstVisitHint screen="dang-ky-hoc-phan" />
        <PageHeader icon={BookOpenCheck}
          title="Đăng ký học phần"
          description={`${board.semester.name} · ${board.student.studentCode}${board.student.semesterIndex ? ` · học kỳ thứ ${board.student.semesterIndex} của khóa ${board.student.cohort}` : ""} · ${board.semester.minCredits}–${board.semester.maxCredits} tín chỉ`}
        />
        <PreferenceReminder state={preference} />
        <RegistrationBoard data={board} />
      </div>
    </PageTransition>
  );
}
