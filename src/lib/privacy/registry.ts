import { HINTS_KEY } from "@/lib/guide/hints-storage";
import { ROLE_COOKIE, SESSION_COOKIE } from "@/lib/session-cookies";

/**
 * DANH MỤC LƯU TRỮ TRÊN TRÌNH DUYỆT (Giai đoạn 9, T9.01) — NGUỒN DUY NHẤT cho:
 *   - trang `/quyen-rieng-tu` (bảng "Trên trình duyệt của bạn");
 *   - `PREFS_KEYS` (khóa phải xóa khi từ chối / rút lại đồng ý — `consent.ts`);
 *   - E2E "hợp đồng cookie" (`tests/e2e/privacy.spec.ts`): so danh mục với cookie / khóa THẬT trình duyệt đang giữ.
 *
 * Thời hạn ghi theo SỐ ĐO, không theo phỏng đoán (red team #3):
 *   - `lt_session`: `expires` = hạn phiên backend cấp (`session_ttl_days = 7`, `backend/app/core/config.py`).
 *   - `lt_role`: cùng hạn khi đăng nhập; proxy GHI LẠI không `expires` (`src/proxy.ts`, `withRole`) → lúc đó thành cookie
 *     phiên trình duyệt (mất khi đóng trình duyệt).
 * Không đọc cookie ở máy chủ để quyết định gì về đồng ý — trang công khai giữ TĨNH.
 */

export const CONSENT_KEY = "ntt.consent";
export const THEME_KEY = "ntt.theme";
/** Khóa cũ của thư viện next-themes (đã gỡ ở T9.02) — chuyển sang `ntt.theme` khi được phép, xóa khi từ chối. */
export const LEGACY_THEME_KEY = "theme";

export type StorageKind = "cookie" | "localStorage";
/** `essential` = Thiết yếu (luôn bật, chỉ thông báo) · `prefs` = Ghi nhớ tùy chọn (chỉ ghi khi được phép). */
export type StorageCategory = "essential" | "prefs";

export type StorageEntry = {
  name: string;
  kind: StorageKind;
  category: StorageCategory;
  purpose: string;
  duration: string;
  /** Tệp mã nguồn ghi mục này (vitest kiểm tệp có thật). */
  setBy: readonly string[];
};

export const COOKIE_REGISTRY: readonly StorageEntry[] = Object.freeze([
  {
    name: SESSION_COOKIE,
    kind: "cookie",
    category: "essential",
    purpose:
      "Giữ bạn ở trạng thái đăng nhập. Chứa mã phiên ngẫu nhiên; trình duyệt không cho mã JavaScript đọc (httpOnly), máy chủ chỉ lưu bản băm.",
    duration: "7 ngày kể từ khi đăng nhập, hoặc tới khi bạn đăng xuất",
    setBy: ["src/server/actions/auth.ts"], // proxy chỉ XÓA cookie này khi phiên đã chết (review T9.04)
  },
  {
    name: ROLE_COOKIE,
    kind: "cookie",
    category: "essential",
    purpose:
      "Ghi vai trò (sinh viên, giảng viên, Phòng Đào tạo) để chuyển bạn tới đúng khu vực nhanh hơn. Không dùng để phân quyền — mọi trang đều hỏi lại máy chủ.",
    duration: "7 ngày như lt_session; khi được làm mới lúc chuyển hướng thì mất khi đóng trình duyệt",
    setBy: ["src/server/actions/auth.ts", "src/proxy.ts"],
  },
  {
    name: CONSENT_KEY,
    kind: "localStorage",
    category: "essential",
    purpose: "Nhớ lựa chọn cookie của bạn để không hỏi lại mỗi lần mở trang.",
    duration: "Tới khi bạn đổi lựa chọn hoặc xóa dữ liệu trang web",
    setBy: ["src/components/features/consent/consent-store.ts"],
  },
  {
    name: THEME_KEY,
    kind: "localStorage",
    category: "prefs",
    purpose: "Nhớ giao diện sáng / tối bạn đã chọn. Không có thì giao diện theo cài đặt của hệ điều hành.",
    duration: "Tới khi bạn tắt “Ghi nhớ tùy chọn” hoặc xóa dữ liệu trang web",
    setBy: ["src/components/theme/theme-provider.tsx"],
  },
  {
    name: HINTS_KEY,
    kind: "localStorage",
    category: "prefs",
    purpose: "Nhớ các gợi ý lần đầu bạn đã xem (hoặc đã tắt) để không hiện lại.",
    duration: "Tới khi bạn tắt “Ghi nhớ tùy chọn” hoặc xóa dữ liệu trang web",
    setBy: ["src/components/features/guide/first-visit-hint.tsx", "src/components/features/guide/hints-reset.tsx"],
  },
] satisfies StorageEntry[]);
