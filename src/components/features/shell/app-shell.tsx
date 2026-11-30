import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/brand/theme-toggle";
import { AssistantFab } from "@/components/features/assistant/assistant-fab";
import { RoleGate } from "@/components/features/auth/role-gate";
import { NotificationBell } from "@/components/features/notifications/notification-bell";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/server";
import { getCurrentUser } from "@/lib/auth-guard";
import { ROLE_HOME, type Role } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { listMyNotifications } from "@/server/services/notification.service";
import { AppSidebar } from "./app-sidebar";
import { BottomNav } from "./bottom-nav";
import { HeaderTitle } from "./header-title";
import { MobileSidebar } from "./mobile-sidebar";
import { UserMenu } from "./user-menu";

/**
 * Khung chung 3 khu vực sau đăng nhập (T1.12).
 *
 * Tối ưu "instant navigation" của Next 16 (cacheComponents): phần KHÔNG phụ thuộc người dùng
 * (sidebar, thanh trên) là khung tĩnh → hiện ngay khi chuyển trang. Chỉ 2 chỗ đọc phiên,
 * mỗi chỗ trong <Suspense> riêng: menu người dùng, và RoleGate bọc nội dung trang.
 * (Bảo mật thật vẫn nằm ở `requirePageUser` dòng đầu MỖI page — CLAUDE.md mục 5.)
 */
export function AppShell({ role, children }: { role: Role; children: React.ReactNode }) {
  const isStudent = role === "student";
  return (
    <>
      <a
        href="#noi-dung"
        className="sr-only rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
      >
        Bỏ qua đến nội dung chính
      </a>
      <div className="flex flex-1">
        <AppSidebar role={role} header={<Logo href={ROLE_HOME[role]} tone="inverse" />} />
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Ghim header khi chuyển trang (Minh chọn ở checkpoint T7.02): có tên → nằm TRÊN ảnh nội dung cũ (không bị đè khi
              đang cuộn). Đánh đổi: trong ~120 ms đang chuyển trang, bấm vào header không ăn. CSS: globals.css "Ghim khung". */}
          <header
            style={{ viewTransitionName: "app-header" }}
            className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-background/85 px-4 backdrop-blur-xl sm:px-6 print:hidden"
          >
            <MobileSidebar role={role} />
            <div className="shrink-0 lg:hidden">
              <Logo href={ROLE_HOME[role]} />
            </div>
            <div className="hidden min-w-0 md:block md:pl-2 lg:pl-0">
              <HeaderTitle role={role} />
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <ThemeToggle />
              {role !== "admin" && (
                <Suspense fallback={<Skeleton className="size-9 rounded-lg" />}>
                  <CurrentUserBell role={role} />
                </Suspense>
              )}
              <Suspense fallback={<Skeleton className="size-9 rounded-full" />}>
                <CurrentUserMenu />
              </Suspense>
            </div>
          </header>
          {/* tabIndex -1: nhận focus bằng mã (chọn xong banner cookie, link "Bỏ qua") mà không vào thứ tự Tab — T9.03 */}
          {/* SV: chừa chỗ cho bottom nav (điện thoại) + nút nổi Trợ lý AI (Gđ 10) để không che nội dung cuối trang */}
          <main id="noi-dung" tabIndex={-1} className={cn("flex-1 outline-none", isStudent && "pb-36 md:pb-24")}>
            <Suspense fallback={<PageSkeleton />}>
              <RoleGate role={role}>{children}</RoleGate>
            </Suspense>
          </main>
        </div>
      </div>
      {isStudent && <BottomNav />}
      {isStudent && (
        <Suspense fallback={null}>
          <CurrentUserAssistantFab />
        </Suspense>
      )}
    </>
  );
}

/**
 * Phần của KHUNG chung (layout) gọi backend: mất kết nối (`ApiError`) → ẩn phần đó thay vì làm vỡ cả trang — phía trên
 * layout không có error boundary; lỗi của NỘI DUNG trang vẫn tới `error.tsx` của khu vực ("Không tải được trang" + Thử lại).
 * Chỉ bắt `ApiError`: tín hiệu nội bộ của Next (hoãn prerender khi đọc cookies, redirect…) phải được ném tiếp.
 */
async function unlessBackendDown<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

/** Chuông thông báo cá nhân (T4.07) — đọc phiên + thông báo trong Suspense riêng (khung vẫn hiện ngay). */
async function CurrentUserBell({ role }: { role: Role }) {
  const user = await unlessBackendDown(getCurrentUser);
  if (!user || user.role !== role) return null;
  const notifications = await unlessBackendDown(() => listMyNotifications(user, 8));
  if (!notifications) return null;
  return <NotificationBell items={notifications.items} unread={notifications.unread} allHref={`${ROLE_HOME[role]}/thong-bao-ca-nhan`} />;
}

/** Nút nổi Trợ lý AI (Gđ 10) — cần `userId` do MÁY CHỦ đọc từ phiên để gắn store (đổi người trên cùng tab → xóa sạch). */
async function CurrentUserAssistantFab() {
  const user = await unlessBackendDown(getCurrentUser);
  if (!user || user.role !== "student") return null;
  return <AssistantFab userId={user.id} />;
}

async function CurrentUserMenu() {
  const user = await unlessBackendDown(getCurrentUser);
  if (!user) return null;
  return <UserMenu name={user.name} username={user.username} role={user.role} />;
}

/** Skeleton mặc định của nội dung trang khu vực (trang có loading.tsx riêng sẽ dùng của nó). */
export function PageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6" aria-busy="true" aria-label="Đang tải">
      <div className="space-y-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-2xl" />
    </div>
  );
}
