import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatPanel } from "@/components/features/assistant/chat-panel";
import { PageHeader } from "@/components/features/shell/page-header";
import { PageTransition } from "@/components/features/shell/page-transition";
import { Skeleton } from "@/components/ui/skeleton";
import { requirePageUser, type CurrentUser } from "@/lib/auth-guard";
import { getAssistantStatus, getConversation, listConversations } from "@/server/services/assistant.service";

export const metadata: Metadata = { title: "Trợ lý AI" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * TRỢ LÝ AI (Gđ 10) — hỏi đáp về học vụ của CHÍNH sinh viên. `?c=<id>` mở cuộc đã lưu, `?q=` CHỈ điền sẵn ô nhập (không
 * tự gửi). Đọc trạng thái + lịch sử trong `<Suspense>` (cacheComponents). Luồng hỏi đi qua route handler `/api/tro-ly`.
 */
export default async function AssistantPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePageUser("student"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={Sparkles}
          title="Trợ lý AI"
          description="Hỏi về tín chỉ còn thiếu, lịch học, đợt đăng ký hay vì sao chưa đăng ký được một lớp. Trợ lý chỉ xem dữ liệu của bạn, không đăng ký hay hủy thay bạn."
        />
        <Suspense fallback={<Skeleton className="h-[32rem] w-full rounded-xl" />}>
          <AssistantContent user={user} searchParams={searchParams} />
        </Suspense>
      </div>
    </PageTransition>
  );
}

async function AssistantContent({ user, searchParams }: { user: CurrentUser; searchParams: SearchParams }) {
  const sp = await searchParams;
  const c = typeof sp.c === "string" && /^[0-9a-f]{24}$/.test(sp.c) ? sp.c : null;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 2000) : "";
  const [status, conversations, conversation] = await Promise.all([
    getAssistantStatus(),
    listConversations().catch(() => []),
    c ? getConversation(c) : Promise.resolve(null),
  ]);
  return (
    <ChatPanel
      variant="page"
      userId={user.id}
      status={status.ok ? status.data : null}
      conversations={conversations}
      initialConversation={conversation}
      prefill={q}
    />
  );
}
