import type { Metadata } from "next";
import { AccountView } from "@/components/features/account/account-view";
import { MyDataSection } from "@/components/features/account/my-data-section";
import { PageTransition } from "@/components/features/shell/page-transition";
import { requirePageUser } from "@/lib/auth-guard";
import { getMyProfile } from "@/server/services/profile.service";

export const metadata: Metadata = { title: "Tài khoản" };

export default async function AccountPage() {
  const user = await requirePageUser("student"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  return (
    <PageTransition>
      <AccountView profile={await getMyProfile(user)}>
        <MyDataSection />
      </AccountView>
    </PageTransition>
  );
}
