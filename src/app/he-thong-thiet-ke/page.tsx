import type { Metadata } from "next";
import Image from "next/image";
import { BookOpenCheck, CalendarClock, GraduationCap, SearchX, Wallet } from "lucide-react";
import { Kicker, Masthead } from "@/components/brand/editorial";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/brand/theme-toggle";
import { EmptyState } from "@/components/features/common/empty-state";
import { RouteLine } from "@/components/features/route/route-line";
import { ErrorState } from "@/components/features/common/error-state";
import { AreaHero } from "@/components/features/shell/area-hero";
import { bentoCell } from "@/components/features/shell/area-overview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { courseColorClass } from "@/lib/course-color";
import { NEWS_CATEGORY_IMAGE, PUBLIC_IMAGES } from "@/lib/public-images";
import { stationStates } from "@/lib/route";
import { ToastDemo } from "./toast-demo";

export const metadata: Metadata = { title: "Hệ thống thiết kế" };

/**
 * Trang xem trước design system (T1.04) — để duyệt giao diện và chụp hình cho báo cáo Chương 3.
 * Không nằm trong menu; truy cập trực tiếp /he-thong-thiet-ke.
 */

const SWATCHES = [
  { name: "primary", className: "bg-primary", note: "Teal — nút, link, trạng thái chọn" },
  { name: "primary-subtle", className: "bg-primary-subtle", note: "Nền chip, hàng đang chọn" },
  { name: "coral", className: "bg-coral", note: "Nhấn thương hiệu (chỉ trang trí)" },
  { name: "background", className: "bg-background border", note: "Nền trang xám lạnh + 2 vệt màu loang" },
  { name: "surface", className: "bg-surface border", note: "Mặt thẻ, bảng — tách lớp khỏi nền" },
  { name: "border", className: "bg-border", note: "Viền thẻ, đường phân cách" },
  { name: "line-1…4", className: "bg-[linear-gradient(90deg,var(--line-1)_25%,var(--line-2)_25%_50%,var(--line-3)_50%_75%,var(--line-4)_75%)]", note: "Màu tuyến: bản đồ, dòng thời gian" },
  { name: "muted", className: "bg-muted", note: "Nền phụ" },
  { name: "spotlight → spotlight-2", className: "bg-gradient-to-br from-spotlight to-spotlight-2", note: "Dải chào trang tổng quan (vùng tối .inverse)" },
  { name: "sidebar", className: "bg-sidebar", note: "Sidebar + menu điện thoại (vùng tối .inverse)" },
  { name: "success", className: "bg-success", note: "Thành công" },
  { name: "warning", className: "bg-warning", note: "Cảnh báo" },
  { name: "danger", className: "bg-danger", note: "Lỗi" },
  { name: "info", className: "bg-info", note: "Thông tin" },
];

const COURSES = [
  { code: "IT2101", name: "Cấu trúc dữ liệu và giải thuật", day: 0, start: 1, len: 3 },
  { code: "IT2201", name: "Cơ sở dữ liệu", day: 1, start: 4, len: 3 },
  { code: "IT2202", name: "Mạng máy tính", day: 2, start: 1, len: 3 },
  { code: "GE1103", name: "Tiếng Anh 3", day: 3, start: 7, len: 2 },
  { code: "IT2203", name: "Hệ điều hành", day: 4, start: 4, len: 3 },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignSystemPage() {
  return (
    <>
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Logo withTagline />
          <ThemeToggle />
        </div>
      </header>

      <main tabIndex={-1} className="mx-auto w-full max-w-6xl space-y-12 px-4 py-10 outline-none">
        <div className="space-y-2">
          <Badge variant="secondary">Design system</Badge>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Hệ thống thiết kế Ntt.site</h1>
          <p className="max-w-2xl text-muted-foreground">
            Token màu, chữ, component và các trạng thái bắt buộc. Mọi màn hình chỉ dùng các token này —
            xem <code className="rounded bg-muted px-1.5 py-0.5 text-sm">docs/DESIGN.md</code>.
          </p>
        </div>

        <Section title="Ngôn ngữ v4 — làm mới hẳn (Gđ 15)">
          <p className="max-w-3xl text-sm text-muted-foreground">
            Nền xám lạnh có vệt màu loang → thẻ trắng bo 20px, bóng mềm nhiều lớp; vùng tối (sidebar, menu điện thoại, dải chào)
            dùng lớp <code className="rounded bg-muted px-1.5 py-0.5">.inverse</code> (chữ phụ sáng, vòng focus trắng).{" "}
            <strong className="font-semibold text-foreground">Một nút chính mỗi màn</strong> (teal). Hiệu ứng trang trí{" "}
            <strong className="font-semibold text-foreground">tự dừng trong ≤ 5 giây</strong> (WCAG 2.2.2), chỉ đổi transform/opacity; bật
            “giảm chuyển động” thì đứng yên. Chi tiết: <code className="rounded bg-muted px-1.5 py-0.5">docs/DESIGN.md</code> mục 0.
          </p>
          <AreaHero
            headingLevel={2}
            id="mau-dai-chao"
            kicker="Khu vực Sinh viên · thứ hai, 30/11/2026"
            title="Xin chào, Nguyễn Văn A"
            intro="Dải chào đầu trang tổng quan: lời chào là tiêu đề duy nhất, tối đa 3 ô số liệu."
            stats={[
              { icon: GraduationCap, label: "Tín chỉ tích lũy", value: "96 / 150" },
              { icon: BookOpenCheck, label: "Học kỳ này", value: "6 lớp · 18 tín chỉ" },
              { icon: Wallet, label: "Học phí", value: "Đã đủ" },
            ]}
          />
          <div className="grid gap-4 lg:grid-cols-3">
            <div className={`${bentoCell} space-y-3 lg:col-span-2`}>
              <Kicker>Lộ trình của bạn</Kicker>
              <RouteLine
                label="Ví dụ tuyến 8 học kỳ"
                stations={stationStates(8, 5, [6]).map((state, i) => ({ key: String(i), label: `HK${i + 1}`, detail: i < 5 ? "đạt" : undefined, state }))}
              />
            </div>
            {/* Gđ 16: bìa chữ (NewsCover) đã gỡ — tin dùng ẢNH CHUYÊN MỤC; dải đầu trang công khai = PageHero (chữ trên nền
                đặc, ảnh nửa phải mờ dần) — xem /thong-bao */}
            <div className="grid grid-cols-2 gap-3">
              {(["dao-tao", "tot-nghiep"] as const).map((slug) => {
                const img = PUBLIC_IMAGES[NEWS_CATEGORY_IMAGE[slug]];
                return (
                  <figure key={slug} className="space-y-1">
                    <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-surface-muted">
                      <Image src={img.file} alt={img.alt} fill sizes="12rem" className="object-cover" style={{ objectPosition: img.position }} />
                    </div>
                    <figcaption className="text-xs text-muted-foreground">Ảnh chuyên mục “{slug}”</figcaption>
                  </figure>
                );
              })}
            </div>
          </div>
          <Masthead headingLevel={2} edition="Cổng đào tạo · Trường ĐH Nguyễn Tất Thành" title="Thông báo đào tạo" lead="Đầu trang công khai: dòng nhỏ (ấn phẩm · ngày) → tiêu đề → mô tả." />
        </Section>

        <Section title="Màu sắc">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {SWATCHES.map((s) => (
              <div key={s.name} className="overflow-hidden rounded-2xl border bg-card shadow-xs">
                <div className={`h-16 ${s.className}`} />
                <div className="p-3">
                  <p className="font-mono text-sm font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground">{s.note}</p>
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Chữ">
          <Card>
            <CardContent className="space-y-3">
              <p className="text-4xl font-bold tracking-tight">Đăng ký học phần học kỳ 2</p>
              <p className="text-2xl font-semibold">Tiêu đề khối nội dung — 24px</p>
              <p className="text-base">
                Thân bài 16px: Sinh viên kiểm tra học phần tiên quyết và lịch học trước khi gửi đăng ký.
              </p>
              <p className="text-sm text-muted-foreground">Chữ phụ 14px — ghi chú, mô tả</p>
              <p className="text-2xl font-semibold tabular-nums">18 / 25 tín chỉ · 0123456789</p>
            </CardContent>
          </Card>
        </Section>

        <Section title="Nút & ô nhập">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Đăng ký</Button>
            <Button variant="coral">Nổi bật</Button>
            <Button variant="secondary">Phụ</Button>
            <Button variant="outline">Viền</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Hủy đăng ký</Button>
            <Button disabled>Đang xử lý…</Button>
            <Button size="lg">Lớn</Button>
            <Button size="sm">Nhỏ</Button>
          </div>
          <div className="grid max-w-xl gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="demo-code">Mã sinh viên</Label>
              <Input id="demo-code" placeholder="2251xxxxxx" inputMode="numeric" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="demo-err">Mật khẩu</Label>
              <Input id="demo-err" type="password" aria-invalid defaultValue="sai" />
              <p className="text-sm text-destructive">Mật khẩu chưa đúng. Còn 3 lần thử.</p>
            </div>
          </div>
          <ToastDemo />
        </Section>

        <Section title="Badge & thẻ">
          <div className="flex flex-wrap gap-2">
            <Badge>Mặc định</Badge>
            <Badge variant="secondary">Đào tạo</Badge>
            <Badge variant="outline">Học phí</Badge>
            <Badge className="bg-coral text-coral-foreground">Mới</Badge>
            <Badge variant="success">Đang mở</Badge>
            <Badge variant="warning">Sắp mở</Badge>
            <Badge variant="destructive">Đã đầy</Badge>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader>
                <CardDescription className="flex items-center gap-2">
                  <CalendarClock className="size-4" aria-hidden="true" /> Đợt đăng ký HK2
                </CardDescription>
                <CardTitle className="text-2xl tabular-nums">02 ngày 14:33:05</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">Mở lúc 08:00 ngày 16/11/2026</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>Sĩ số còn lại</CardDescription>
                <CardTitle className="text-2xl tabular-nums">42 / 60</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={70} aria-valuemin={0} aria-valuemax={100} aria-label="Đã đăng ký 70%">
                  <div className="h-full w-[70%] rounded-full bg-primary" />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>Đang tải (skeleton)</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-1/2" />
              </CardContent>
            </Card>
          </div>
        </Section>

        <Section title="Màu học phần — thời khóa biểu">
          <div className="overflow-x-auto rounded-2xl border bg-card p-3">
            <div className="grid min-w-[640px] grid-cols-5 gap-2">
              {["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6"].map((d, day) => (
                <div key={d} className="space-y-2">
                  <p className="text-center text-sm font-medium text-muted-foreground">{d}</p>
                  {COURSES.filter((c) => c.day === day).map((c) => (
                    <div key={c.code} className={`rounded-lg p-3 ${courseColorClass(c.code)}`}>
                      <p className="font-mono text-xs font-semibold">{c.code}</p>
                      <p className="text-sm font-medium leading-snug">{c.name}</p>
                      <p className="mt-1 text-xs tabular-nums">
                        Tiết {c.start}–{c.start + c.len - 1}
                      </p>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Trạng thái rỗng & lỗi">
          <div className="grid gap-4 md:grid-cols-2">
            <EmptyState
              icon={SearchX}
              title="Không tìm thấy lớp phù hợp"
              description="Thử bỏ bớt bộ lọc hoặc tìm theo mã học phần khác."
              action={<Button variant="outline">Xóa bộ lọc</Button>}
            />
            <ErrorState description="Không tải được danh sách lớp. Kiểm tra kết nối mạng rồi thử lại." />
          </div>
          <EmptyState
            icon={BookOpenCheck}
            title="Bạn chưa đăng ký học phần nào"
            description="Đợt đăng ký học kỳ 2 đang mở. Chọn lớp để xem trước thời khóa biểu."
            action={<Button>Bắt đầu đăng ký</Button>}
          />
        </Section>
      </main>
    </>
  );
}
