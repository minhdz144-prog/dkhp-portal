import { requirePageUser, type CurrentUser } from "@/lib/auth-guard";
import type { Role } from "@/lib/roles";

/**
 * Cổng kiểm tra vai trò CÓ THẨM QUYỀN cho layout của 1 khu vực.
 * PHẢI đặt trong <Suspense> (đọc phiên theo request — bắt buộc khi bật cacheComponents):
 *
 *   <Suspense fallback={<AreaSkeleton />}>
 *     <RoleGate role="student">{children}</RoleGate>
 *   </Suspense>
 *
 * Truyền `render` khi cần dùng thông tin người dùng (ví dụ header hiển thị tên):
 *   <RoleGate role="admin" render={(user) => <Shell user={user}>{children}</Shell>} />
 */
export async function RoleGate({
  role,
  children,
  render,
}: {
  role: Role;
  children?: React.ReactNode;
  render?: (user: CurrentUser) => React.ReactNode;
}) {
  const user = await requirePageUser(role);
  return <>{render ? render(user) : children}</>;
}
