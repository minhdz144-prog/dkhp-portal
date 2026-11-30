import type { Metadata } from "next";
import { NotificationPage } from "@/components/features/notifications/notification-page";
import { PageTransition } from "@/components/features/shell/page-transition";
import { requirePageUser } from "@/lib/auth-guard";

export const metadata: Metadata = { title: "Thông báo của tôi" };

/** THÔNG BÁO CÁ NHÂN (T4.07). */
export default async function MyNotificationsPage() {
  const user = await requirePageUser("lecturer"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  return (
    <PageTransition>
      <NotificationPage user={user} />
    </PageTransition>
  );
}
