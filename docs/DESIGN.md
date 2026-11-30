# DESIGN — Hệ thống thiết kế "Ntt.site"

> Bắt buộc đọc trước khi làm bất kỳ giao diện nào (mọi agent). Không đặt giá trị màu/khoảng cách/bo góc tùy ý — dùng token bên dưới.

## 0. Ngôn ngữ v3 — "App hiện đại" (T7.01, Minh chọn 13/11) — ĐỌC TRƯỚC
Thay v2 "Báo + tuyến" (lý do: nền giấy/thẻ/dải vàng cùng tông → phẳng; trang đăng ký 14+ nút màu chính; tiêu đề serif kiểu báo nặng nề trên điện thoại). Kế hoạch: `plans/261113-1954-ui-v3-modern-app/plan.md`.

**8 nguyên tắc:**
1. **Lớp rõ:** nền ngà sáng (`--background`) → thẻ trắng (`--surface`) viền 1px + `shadow-xs`. **Không lồng thẻ trong thẻ.**
2. **Một hành động chính mỗi màn** (Button `default`); hành động phụ dùng `secondary` (nền teal nhạt) / `outline` / `ghost`. Đo được bằng E2E: `main [data-slot="button"][data-variant="default"]` hiển thị ≤ 1 ở màn ăn điểm (KHÔNG đếm `[data-variant]` trơn — `Badge`, `TabsList`, `DropdownMenuItem` cũng sinh `data-variant="default"`).
3. **Việc gấp lên đầu** theo lịch học vụ (đợt đăng ký đang mở, hôm nay học gì).
4. **Bento có thứ bậc:** ô lớn cho thông tin chính, ô nhỏ cho số liệu; không chia đều mọi thứ.
5. **Một họ chữ sans** (Be Vietnam Pro) — thứ bậc bằng cỡ/độ đậm (`h1`: `text-2xl sm:text-3xl font-semibold tracking-tight`; `h2`: `text-lg font-semibold`); số liệu `font-semibold tabular-nums`. `font-heading`/`font-serif` vẫn tồn tại nhưng trỏ cùng font sans (không còn Newsreader).
6. **Đồ họa mang dữ liệu** (tuyến – ga, thanh sĩ số, biểu đồ) — giữ; không icon/ảnh trang trí vô nghĩa.
7. **Chuyển động có nghĩa** ≤ 200 ms: chỉ khi bấm link điều hướng (type `nav`) + xác nhận đăng ký thành công. `router.refresh()`, Back/Forward, redirect: KHÔNG hiệu ứng. Tắt khi `prefers-reduced-motion`. Cách làm: mỗi `page.tsx` bọc JSX bằng `PageTransition` (React `<ViewTransition>`, KHÔNG `key`, không đặt ở layout, không `template.tsx` — giữ state `<Activity>`); link menu gắn `transitionTypes={NAV_TRANSITION}`. Đo thực tế (T7.02): trang khu vực là động → nội dung mới tới sau `loading.tsx` trong transition KHÔNG type ⇒ chỉ thấy hiệu ứng RA (trang cũ mờ 120 ms); ảnh "root" (khung) không hiệu ứng.
8. **Chạm ≥ 44px** trên điện thoại; không cuộn ngang ở 375px.

**Token v3** (bổ sung bảng mục 2; tương phản đo bằng `tests/unit/design-tokens.test.ts` — test đọc thẳng `globals.css`):
| Token | Light | Dark | Ghi chú |
|---|---|---|---|
| `--background` (= `--paper`) | `#FAF9F6` | `#0C1113` | ngà sáng / đêm |
| `--surface` (= card, popover) | `#FFFFFF` | `#131A1D` | thẻ — chênh nền 1,05:1 (sáng) · 1,08:1 (tối) → tách lớp |
| `--surface-muted` (= `--muted`) | `#F3F1EC` | `#1A2226` | nền phụ, track tab, hover hàng bảng |
| `--border` (= `--rule`, bí danh) | `#E5E1D8` | `#253136` | mép thẻ 1,30:1 / 1,32:1 trên mặt thẻ |
| `--accent` | `#F1EEE7` | `#1C262A` | nền hover menu (KHÔNG phải màu nhấn thương hiệu) |
| `--foreground` | `#1B1E22` (15,9:1) | `#E9E5DC` (15,1:1) | |
| `--muted-foreground` | `#4A4F57` (7,8:1 nền · 7,3:1 nền phụ) | `#A3AAB0` (8,1:1 · 6,9:1) | |
| `--course-1..8` tối | `#104340` · `#5A2A20` · `#1C3782` · `#4F3907` · `#3B2A6B` · `#114626` · `#5B2140` · `#0A405F` | | v3 làm tối 5 màu để chữ phụ trên ô TKB ≥ 4,5:1 (v2 chỉ 3,9–4,4:1) |
| Bóng | `--shadow-xs` thẻ · `--shadow-md` dropdown/hover · `--shadow-lg` dialog | | trung tính (bỏ pha teal) |

**Component thương hiệu (giữ tên + prop từ v2, đổi ruột):**
| Cần | Dùng |
|---|---|
| Đầu trang công khai | `Masthead` (dòng nhỏ ấn phẩm · ngày → tiêu đề → mô tả), `Kicker` (nhãn nhỏ `text-xs` chữ phụ, không in hoa) — `@/components/brand/editorial` |
| Phân cách | `border-b` / `border-t` (v3 đã gỡ `DoubleRule` ở T7.06) · ô bento: `bentoCell` (`@/components/features/shell/area-overview`) |
| Tuyến – ga | `RouteLine`, `StationDot` (`@/components/features/route/route-line`); dữ liệu: `stationStates`, `timelinePosition` (`@/lib/route`) |
| Ảnh bìa tin không ảnh | `NewsCover` (`@/components/features/news/news-cover`), `extractDocNumber` (`@/lib/news-cover`) |

### Ngoại lệ có chủ đích: slide đầu trang chủ (24/11, Minh chọn — kiểu EduTalk)
Trang chủ mở bằng `HeroCarousel` (`@/components/features/public/hero-carousel`, dữ liệu `@/lib/home-hero`): 5 ảnh của trường (ntt.edu.vn, đã cắt logo/dải liên hệ in sẵn) + H1 lớn đổi theo slide. **Lệch nguyên tắc 6–7 có chủ đích:** ảnh trang trí (không mang dữ liệu) và mờ chéo ảnh 700 ms / chữ 500 ms (> 200 ms) — CHỈ ở khối này.
- **Bố cục:** máy tính — chữ ở cột trái trên nền `--hero` (teal đậm ĐẶC), ảnh ở nửa phải (`lg:w-1/2 xl:w-[58%]`) trong suốt tới `--hero-fade-start` (20%) rồi rõ dần tới `--hero-fade-end` (55%) → chữ không bao giờ nằm trên phần ảnh đã hiện (E2E đo ở 1024/1280/1440/1920px). Điện thoại — ảnh trên, chữ dưới. Token `--hero`, `--hero-foreground`, `--hero-muted` giống nhau ở 2 chế độ (dải luôn tối).
- **Việc gấp vẫn trên mép gấp:** thẻ "Lịch đăng ký học phần" thành THANH NGANG nổi (`-mt-10`, `shadow-md`) đè mép dưới dải — thẻ nằm TRONG dải sẽ che mặt người trong ảnh. Nút chính duy nhất của trang vẫn là "Đăng nhập để đăng ký"; nút của slide là `outline` tô màu riêng (trắng / chữ `--hero`) — `outline` không đặt màu chữ nên kế thừa chữ trắng của dải (E2E đo tương phản bắt được).
- **Hành vi:** HTML máy chủ = slide 1 đủ chữ + 1 ảnh (`fetchPriority="high"`); tắt JS vẫn đọc được, nút điều khiển ẩn (`invisible` + `inert`, giữ chỗ). Tự chuyển 6 s; dừng khi bấm Tạm dừng (WCAG 2.2.2) / tự chọn slide / focus BÀN PHÍM vào dải / rê chuột (tạm thời) / tab ẩn; giảm chuyển động → không tự chuyển, không có nút Tạm dừng. Đang tự chuyển thì `aria-live="off"`. 1 `<h1>`; khung chữ cao cố định (`min-h-[Nlh]`) → đổi slide không xô nội dung. Chỉ tải ảnh slide đang xem + slide kế.
- **Chân trang** đổi theo (Minh chọn): "Ntt.site là sản phẩm khóa luận tốt nghiệp, không phải cổng thông tin chính thức của Trường Đại học Nguyễn Tất Thành."

### Lịch sử: v2 "Báo + tuyến" (T5.01, 10/11 → 13/11/2026)
Hai ẩn dụ: **báo học vụ** cho cổng công khai (đầu báo, tin đầu trang, nhãn chuyên mục in hoa coral) và **bản đồ tuyến** cho khu sau đăng nhập (học kỳ = ga). Nguyên tắc v2: đường kẻ trước thẻ sau, tiêu đề serif Newsreader, bất đối xứng 2fr/1fr, hình minh họa mang dữ liệu. v3 GIỮ ý "hình minh họa mang dữ liệu" + tuyến – ga; BỎ serif, đường kẻ đôi, nền giấy cùng tông thẻ. Ảnh v2: `docs/anh-giao-dien/v2/`. Quay lại v2: tag git `v2-final`.

## 1. Thương hiệu
- **Tên sản phẩm:** Ntt.site (T7.07, Minh đổi từ "Lộ Trình" ngày 14/11). Dòng phụ: *"Cổng đào tạo & đăng ký học phần — dành cho Trường ĐH Nguyễn Tất Thành"* (dạng chữ).
- **Logo:** chữ "Ntt.site" + biểu tượng con đường nối 2 mốc (`LogoMark`) màu primary. **Không** dùng logo chính thức của trường khi chưa có đồng ý của GVHD.
- **Icon (T11.01):** tab, iOS, Android dựng từ CHÍNH `LogoMark` bằng `node scripts/make-icons.mjs` (chạy tay, commit kết quả — sửa logo thì chạy lại, vitest `app-icons` so đường vẽ). Màu cố định (tệp đứng riêng không đọc token); maskable + apple kín nền. `manifest.ts` + `themeColor` 1 giá trị `THEME_COLOR` (`src/lib/brand.ts`), KHÔNG khai theo `media` (sáng/tối theo class người dùng chọn). KHÔNG service worker — cài như ứng dụng vẫn cần mạng.
- **Cảm giác:** học thuật nhưng tươi mới, tin cậy, gọn, kiểu "app" — KHÔNG giống template mặc định của shadcn.
- **Không có chữ "demo" trên giao diện** (T7.07, Minh yêu cầu web như sản phẩm thật — đã gỡ dải demo, cảnh báo vàng, hộp tài khoản demo; E2E `a11y.spec` kiểm ~37 trang không còn "demo"/"Lộ Trình"). Giữ **1 câu trung tính**: chân trang "© 2026 · Ntt.site là sản phẩm khóa luận tốt nghiệp, không phải cổng thông tin chính thức của Trường Đại học Nguyễn Tất Thành." (24/11, kiểu EduTalk — trước là "cổng độc lập, không phải trang chính thức…") và dưới nút Đăng nhập "Dùng tài khoản Ntt.site được cấp, không dùng mật khẩu cổng của trường." (tên có chữ NTT + liên hệ thật của trường + form hỏi mã SV → tránh bị nhầm là cổng chính thức). Metadata `robots: noindex, nofollow` giữ nguyên.
- Mỗi bài tin: dòng "Nguồn: Phòng Quản lý Đào tạo – Trường ĐH Nguyễn Tất Thành" + nút "Xem bài gốc" (`sourceUrl`).

## 2. Token (CSS variables trong `src/app/globals.css`)

> Giá trị v3 (T7.01). Nguồn sự thật là `globals.css`; mọi cặp chữ/nền dưới đây được `tests/unit/design-tokens.test.ts` đo tự động.

| Token | Light | Dark | Ghi chú |
|---|---|---|---|
| `--background` | `#FAF9F6` | `#0C1113` | nền trang (ngà sáng) |
| `--surface` | `#FFFFFF` | `#131A1D` | thẻ, bảng |
| `--surface-muted` | `#F3F1EC` | `#1A2226` | nền phụ, hover |
| `--foreground` | `#1B1E22` | `#E9E5DC` | chữ chính |
| `--muted-foreground` | `#4A4F57` | `#A3AAB0` | chữ phụ (≥4.5:1) |
| `--border` | `#E5E1D8` | `#253136` | viền (`--rule` là bí danh) |
| `--primary` | `#0F766E` | `#2DD4BF` | teal — nút, link, trạng thái chọn |
| `--primary-foreground` | `#FFFFFF` | `#042F2E` | chữ trên primary |
| `--primary-subtle` | `#E6F4F2` | `#0F2E2B` | nền chip, hàng được chọn |
| `--accent` | `#F97360` | `#FB8A78` | coral — **chỉ trang trí/nền nhấn**, không dùng làm màu chữ nhỏ |
| `--accent-foreground-text` | `#C2410C` | `#FDA594` | khi cần chữ màu cam/coral |
| `--success` | `#166534` | `#4ADE80` | |
| `--warning` | `#92400E` | `#FBBF24` | |
| `--warning-subtle` | `#FEF3C7` | `#3A2A08` | nền cảnh báo |
| `--danger` | `#B91C1C` | `#F87171` | |
| `--info` | `#1D4ED8` | `#60A5FA` | |
| `--ring` | `#0F766E` | `#2DD4BF` | focus ring 2px + offset 2px |

- Độ tương phản chữ đạt **WCAG AA** (primary trên trắng ≈ 5.4:1).
- **Màu theo học phần** (TKB): 8 màu pastel cố định `--course-1..8`, gán theo `hash(courseCode) % 8`, chữ `--foreground` hoặc `--muted-foreground` (cả 2 đều ≥ 4.5:1 trên mọi ô, cả chế độ tối — test canh).

**Thang cố định**
- Khoảng cách: bội số 4px (Tailwind mặc định: 1, 2, 3, 4, 6, 8, 12, 16).
- Bo góc (lớp Tailwind): `rounded-full` (chip) · `rounded-lg` 12px (input, nút) · `rounded-xl` 16px (thẻ, hộp thoại, trạng thái rỗng/lỗi).
- Bóng (v3, trung tính): thẻ = viền 1px + `--shadow-xs`; `--shadow-md` (dropdown, thẻ hover), `--shadow-lg` (dialog).
- Chữ: font **Be Vietnam Pro** (`next/font/google`, subset `vietnamese` + `latin`, weight 400/500/600/700). Thang: 12 · 14 (mặc định bảng) · 16 (mặc định thân) · 18 · 20 · 24 · 30 · 36. Số liệu, mã HP, sĩ số, tín chỉ dùng `tabular-nums`.
- Icon: `lucide-react`, cỡ **20px** (16px trong bảng/chip), `stroke-width` 1.75.
- Chuyển động: 150–250ms, `ease-out`; tắt khi `prefers-reduced-motion: reduce`.

## 3. Quy chuẩn bắt buộc mọi màn hình
- **Loading:** skeleton đúng hình dạng nội dung (dùng `loading.tsx` hoặc `<Suspense>`), không dùng spinner trơ trọi.
- **Rỗng:** icon minh họa + câu giải thích + nút hành động ("Chưa có lớp nào được mở — Tạo lớp học phần").
- **Lỗi:** câu tiếng Việt dễ hiểu nói *chuyện gì xảy ra* và *làm gì tiếp* + nút "Thử lại" (`error.tsx`). Không hiện mã lỗi kỹ thuật.
- **Toast:** `sonner`, góc trên-phải (desktop) / trên-giữa (mobile).
- **A11y:** dùng được bằng bàn phím, focus ring rõ, `<label>` cho mọi input, `aria-*` cho icon-button, dialog, trạng thái động (`aria-live` cho kết quả đăng ký).
- **Responsive:** khu sinh viên **mobile-first** (bottom nav ≤ 768px); khu quản trị tối ưu desktop (sidebar), không vỡ trên tablet (sidebar thu gọn).
- Nút gửi luôn có trạng thái đang xử lý (disabled + nhãn "Đang xử lý…").

## 3b. Component có sẵn — DÙNG LẠI, không tự viết mới
> Xem trực quan tất cả tại **`/he-thong-thiet-ke`** (chạy `npm run dev`).

| Cần | Dùng | Ghi chú |
|---|---|---|
| Nút | `Button` (`@/components/ui/button`) | variant: default · coral · secondary · outline · ghost · destructive · link; size: sm (32px) · default (40px) · lg (44px) · icon. **v3: 1 nút `default` mỗi màn; hành động phụ = `secondary`.** DOM có `data-slot="button"` + `data-variant` → E2E đo `main [data-slot="button"][data-variant="default"]` |
| Ô nhập, nhãn | `Input`, `Label`, `Select` | luôn có `<Label htmlFor>`; lỗi → `aria-invalid` + đoạn `text-destructive` bên dưới |
| Thẻ, badge, bảng | `Card…`, `Badge`, `Table…` | badge trạng thái: `variant="success" \| "warning" \| "info" \| "destructive"` (v3 — thay chuỗi lớp `bg-success-subtle text-success`) |
| Hộp thoại / menu | `Dialog`, `Sheet` (menu mobile), `DropdownMenu`, `Tabs`, `Tooltip` | shadcn style **base-nova** dùng Base UI (prop `render` thay cho `asChild` của Radix) |
| Loading | `Skeleton` | đúng hình dạng nội dung, đặt trong `loading.tsx` |
| Rỗng | `EmptyState` (`@/components/features/common/empty-state`) | **Server Component** → truyền được `icon={SearchX}` |
| Lỗi | `ErrorState` (`@/components/features/common/error-state`) | **Client Component** → dùng trong `error.tsx`: `<ErrorState onRetry={reset} />` |
| Toast | `toast.success/error(...)` từ `"sonner"` | `<Toaster>` đã gắn sẵn trong `Providers` |
| Thương hiệu | `Logo`, `LogoMark`, `ThemeToggle` (`@/components/brand/*`) — `DemoBanner` đã gỡ ở T7.07 | `ThemeToggle` dùng `useTheme()` của bộ tự viết (T9.02) |
| Màu học phần | `courseColorClass(code)` (`@/lib/course-color`) | trả lớp `bg-course-1..8` |
| Slug tiếng Việt | `slugify()` (`@/lib/slug`) | |
| Khung khu vực | `AppShell`, `PageHeader`, `AreaPlaceholder`, `PageSkeleton` (`@/components/features/shell/*`) | trang khu vực bọc bằng `<div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">`, KHÔNG `<main>`; menu: `nav-config.ts` (tên trang trên header = `findNavItem`, `HeaderTitle`) |
| Thời khóa biểu | `WeekTimetable` (`@/components/features/timetable/week-timetable`) | `density="compact"` cho cột hẹp (~24rem, ô chỉ mã HP + lớp/phòng); `TimetableItem.highlight` = lớp vừa đăng ký (viền xanh + "Vừa đăng ký") |
| Chuyển trang | `PageTransition`, `NAV_TRANSITION` (`@/components/features/shell/page-transition`) | **Trang mới: bọc JSX trả về bằng `<PageTransition>`** (sau dòng `requirePageUser`); link MENU mới: `transitionTypes={NAV_TRANSITION}` |
| Form quản trị | `FormField`, `FormError`, `nativeInputClass` (`@/components/features/admin/form-field`) | ô date/datetime-local dùng `nativeInputClass` |
| Xóa có xác nhận | `ConfirmDeleteButton` (`@/components/features/admin/confirm-delete-button`) | truyền Server Action qua prop `action` |
| Sĩ số | `SeatMeter` (`@/components/features/admin/class-section/seat-meter`) | xanh → cam (≥ 80%) → đỏ (đầy), `role="meter"` |
| Ngày giờ | `formatDateVN`, `formatDateTimeVN`, `parseDateTimeVN`, `toDateTimeInputVN` (`@/lib/datetime`) | LUÔN giờ Việt Nam |
| Lịch học | `dayLabel`, `formatWeeks`, `formatOverlapPeriods` (`@/server/rules`) | hàm thuần, dùng được ở client |
| Video hướng dẫn | `GuidePlayer` (`@/components/features/guide/guide-player`) + `GUIDES`/`guidesByRole` (`@/lib/guide`) | T8.02: bấm bước → tua; tự phát khi ≥ 50% khung trong khung nhìn, chỉ tự dừng khi khuất hẳn; `prefers-reduced-motion` không tự phát; HTML máy chủ có `<video controls src>` (không JS vẫn phát); điện thoại (< 768px) dùng bản `-dt`. Video quay bằng `npm run guide:record`, KHÔNG quay tay. Liên kết tới mục của vai trò: `guideHrefForRole(role)` (`@/lib/guide/links`). T8.03: `variant="compact"` (trang chủ — không đổi URL) + `autoAdvance` (hết video → chức năng kế; người dùng tương tác / giảm chuyển động thì thôi) |
| Gợi ý lần đầu | `FirstVisitHint screen="…"` (`@/components/features/guide/first-visit-hint`) + `HINT_SETS` (`@/lib/guide/hints`) | T8.04: Base UI `Popover` `anchor` vào phần tử có `data-guide="<màn>.<bước>"` (gắn trên phần tử CÓ SẴN); không modal, không cướp focus, `aria-label="Gợi ý"`; đặt trong khung nội dung SAU dòng `requirePageUser`. Thêm bước mới = thêm `data-guide` + mục trong `HINT_SETS` (vitest kiểm khớp). Trạng thái 1 khóa `ntt.hints` |
| Cookie / lưu trên trình duyệt | `useConsent`, `setConsent`, `openCookieSettings` (`@/components/features/consent/consent-store`) · `CookieSettingsButton` · `COOKIE_REGISTRY` (`@/lib/privacy/registry`) · `Switch` (`@/components/ui/switch`) | Gđ 9: **thêm khóa localStorage / cookie mới = thêm mục vào `COOKIE_REGISTRY` + danh sách tệp ở `tests/unit/privacy-registry.test.ts`** (vitest quét tĩnh, E2E `privacy.spec` so với trình duyệt thật). Khóa nhóm "Ghi nhớ tùy chọn" chỉ đọc/ghi khi `prefsAllowed(useConsent())`. Sáng/tối: `useTheme()` (`@/components/theme/theme-provider`) — KHÔNG dùng lại next-themes |
| Số đếm động | `CountUp` (`@/components/features/common/count-up`) + `countUpValue` (`@/lib/count-up`) | T8.03: máy chủ render SỐ THẬT; chỉ đếm lên khi phần tử chưa trong khung nhìn rồi cuộn tới; `aria-hidden` số trên màn hình + `sr-only` số thật. Dữ liệu dùng nó phải có trong HTML máy chủ (không bọc `<Suspense>` nếu là hàm `use cache`) |

### 3c. Video hướng dẫn (Giai đoạn 8)
- **KHÔNG quay tay.** `npm run guide:record [-- --grep <take>]` quay bằng Playwright `page.screencast` trên BẢN BUILD (script bọc chặn DB ≠ `dkhp`, seed trước + sau). Mốc bước do kịch bản ghi (`rec.step(id)` trùng `steps[].id` ở `src/lib/guide/content.ts`), thời lượng đo trên chính tệp → `timeline.json` (máy sinh, không sửa tay).
- Ngân sách (chốt sau spike T8.01, vitest canh): 1280×800 / 412×914 @ 15 fps, VP9 crf 36; ≤ 1,5 MB/video, ≤ 12 MB tổng, ≤ 45 s.
- Tiêu đề thao tác của Playwright LUÔN ẩn (in cả tham số — lộ mật khẩu); gõ mật khẩu bằng `rec.fillSecret`. Quay xong rà khung ở mọi mốc (`test-results/guide-frames/<take>/tep-*.jpg`).
- Đổi giao diện một màn đã quay → chỉ quay lại take đó (mỗi lần quay cả bộ làm repo nặng thêm ~5 MB).
- Gợi ý lần đầu + số đếm KHÔNG xuất hiện trong video (bộ quay ghi trạng thái tắt gợi ý).

### 3d. Xin phép dùng cookie (Giai đoạn 9)
- **Banner** chỉ hiện khi CHƯA QUYẾT (sau hydrate — tắt JS không có), đáy màn hình, NGOÀI `<main>` (không đụng luật "1 nút chính"), không modal, không cướp focus; trên điện thoại nằm trên menu dưới (`BottomNav` đặt `--consent-offset` trên `<body>`); ghim khi chuyển trang (`view-transition-name: cookie-banner`).
- **Từ chối dễ như chấp nhận:** "Chấp nhận tất cả" và "Chỉ dùng thiết yếu" CÙNG kiểu nút (`outline`), "Tùy chỉnh" `ghost`; hộp "Cài đặt cookie" không tick sẵn; rút lại ở chân trang / menu người dùng / `/quyen-rieng-tu`.
- Chọn xong → focus về `<main>` ĐANG HIỆN (3 khung có `tabIndex={-1}`; Next giữ trang cũ trong `<Activity>` nên chọn theo `getClientRects()`).
- Câu chữ: chỉ mô tả sự thật đã đo, "áp dụng cho trình duyệt này"; KHÔNG viết "tuân thủ luật".

### 3e. Trợ lý AI (Giai đoạn 10)
- **Trang `/sinh-vien/tro-ly`**: máy tính 2 cột (Lịch sử `<nav>` trái · khung trò chuyện); điện thoại 1 cột + nút "Lịch sử" mở Sheet. Menu: mục sidebar "Trợ lý AI" (KHÔNG thêm vào bottom nav — đã đủ 5 cột).
- **Nút nổi "Hỏi Trợ lý AI"** (tròn 56 px, góc dưới phải; điện thoại TRÊN bottom nav): NGOÀI `<main>` (không tính vào "1 nút chính"), ghim khi chuyển trang (`view-transition-name: assistant-fab`); ẨN khi banner cookie đang hiện, ở trang Trợ lý, và dưới `md` ở trang đăng ký (thanh "Tổng tín chỉ" dính đáy). Mở mini-chat trong Sheet (phải / dưới) — cùng store với trang.
- **Khối "Trước khi bắt đầu"** THAY ô nhập (không modal): dữ liệu đi Google gói miễn phí, người duyệt có thể đọc, 180 ngày, ô "Tôi từ 18 tuổi trở lên" bắt buộc; "Đồng ý và bắt đầu" là nút chính DUY NHẤT (mờ tới khi tick) · "Để sau" ghost.
- **1 nút chính**: Gửi (hoặc "Đồng ý và bắt đầu"). Chip gợi ý `outline`; Dừng `outline` ở CÙNG chỗ nút Gửi (Esc cũng dừng; focus về ô nhập).
- **Bong bóng**: người hỏi nền `primary` bên phải; trợ lý thẻ `card` viền 1px bên trái; đang chảy `aria-busy` + dòng pha ("Đang xem thời khóa biểu…"). Vùng tin KHÔNG `aria-live`; 1 vùng `role="status"` ẩn đọc pha + câu trả lời 1 lần.
- **Thẻ "Dữ liệu đã dùng"** dưới câu trả lời (dựng ở máy chủ, liên kết trang gốc + giờ lấy); thẻ LUẬT (mã + câu của bộ luật); "Nguồn" cho tin; không công cụ → "Câu trả lời này không dựa trên dữ liệu của bạn"; mã chưa đối chiếu → dải `warning-subtle`.
- **Giọng văn**: ngắn, "mình – bạn"; câu lỗi nói chuyện gì xảy ra + làm gì tiếp + Thử lại khi có ích; không "demo".

⚠ **Bẫy RSC:** file có `"use client"` KHÔNG nhận được prop là hàm/component từ Server Component (ví dụ `icon={SearchX}`, `onClick`). Nếu component không cần state/sự kiện → bỏ `"use client"`.

### 3f. Vòng đời mật khẩu + tải dữ liệu (Giai đoạn 11)
- **Form ngoài khu vực đăng nhập** (đăng nhập, đổi mật khẩu lần đầu, quên mật khẩu): khung + form TĨNH, `useActionState` + `<form action>` — không nằm trong `<Suspense>` → chạy khi tắt JavaScript, mật khẩu không bao giờ nằm trên URL. Form client chỉ có `onSubmit` thì PHẢI thêm `method="post"` (Enter trước khi React chạy = GET).
- Kiểm ở client bằng React Hook Form rồi gửi CHÍNH form đó (`startTransition(() => action(new FormData(form)))`) — không để React tự xóa ô sau khi gửi (mã 8 số còn dùng lại khi mật khẩu bị chê).
- **Không mã lỗi riêng** cho mật khẩu ban đầu hết hạn / bị vô hiệu / mã đặt lại sai: cùng 1 câu với "sai"; lời giải thích là DÒNG TĨNH cho mọi người.
- Khi cần trợ giúp tài khoản: "người đã cấp tài khoản Ntt.site" — không đẩy người đọc về Phòng Đào tạo thật của trường.
- `PolicyToc` cho trang chính sách; `MyDataSection` (nút `secondary`, form thường POST tới route handler); `ContactDialog` (tự đọc khi mở, trạng thái kích hoạt bằng chữ + `Badge`).

### 3g. Đợt nguyện vọng (Giai đoạn 12)
- **Danh sách xếp hạng:** số thứ tự trong vòng tròn + ↑ ↓ × dạng `ghost` `icon-lg` (≥ 44px); ↑ ở đầu / ↓ ở cuối KHÔNG khóa (`aria-disabled` + mờ) để focus không rơi; sau khi đổi chỗ focus GIỮ trên nút vừa bấm. Lớp chấp nhận = ô chọn có lịch + "còn x/y chỗ"; không chọn = "lớp nào cũng được".
- **1 nút chính theo TRẠNG THÁI:** SV đang mở = "Lưu nguyện vọng"; PĐT: đã đóng ≥ 2' = "Chốt danh sách" → "Phân bổ chính thức" → "Ghi kết quả"/"Tiếp tục ghi" → xong: không. Lời nhắc ở trang Đăng ký + ô Tổng quan = LIÊN KẾT (không thêm nút chính).
- **Khối tự kiểm:** 6 dòng ✓/✗ có câu giải thích, ghi rõ nguồn ("theo tệp biên nhận bạn giữ" / "theo bản máy chủ — yếu hơn") + câu giới hạn.
- **Tiến độ lô:** `role="progressbar"` có `aria-valuenow`, dòng "Đã ghi x/y sinh viên · n có lớp không ghi được"; Tạm dừng (`outline`), Dừng ghi và trả chỗ (`destructive` + hộp xác nhận "không làm lại được"); thông báo `role="alert"` khi tạm dừng / đang ghi ở nơi khác.

## 4. Màn hình "ăn điểm"
1. **Đăng ký học phần (SV):** danh sách lớp mở (tìm; lọc theo học phần / thuộc CTĐT / thứ) + thanh sĩ số còn lại (xanh → cam → đỏ khi gần đầy); **xem trước TKB tuần** cập nhật ngay khi chọn lớp; cảnh báo trùng lịch / thiếu tiên quyết / vượt tín chỉ **trước khi gửi**; thanh tổng tín chỉ cố định (sticky); kết quả từng lớp (thành công / bị từ chối theo luật nào); đếm ngược khi đợt chưa mở. Sĩ số làm mới định kỳ, server luôn kiểm tra lại.
2. **Thời khóa biểu:** lưới tuần (thứ 2–CN × tiết 1–15), ô màu theo học phần; ≤ 768px chuyển sang danh sách theo ngày, mặc định mở hôm nay.
3. **Bảng điều khiển Phòng Đào tạo:** thẻ số liệu (lượt đăng ký, lớp đầy, lớp dưới ngưỡng), biểu đồ đơn giản, bảng dữ liệu có tìm/lọc/phân trang phía server.
4. **Trang chủ:** hero + khối đợt đăng ký sắp tới (đếm ngược), thông báo theo chuyên mục (tab), khối đăng nhập / lối tắt theo vai trò sau đăng nhập.
5. **Thông báo & CTĐT công khai:** lọc chuyên mục, tìm kiếm, badge "Mới" (≤ 7 ngày), trang chi tiết dễ đọc (độ rộng ≤ 72ch); CTĐT dạng cây theo học kỳ, hiện tín chỉ và học phần tiên quyết.

## 5. Sơ đồ trang (sitemap)
> Đã chốt sau khảo sát (T1.03, `docs/khao-sat-he-thong.md`). Giữ nhóm menu quen thuộc của trường, bỏ các mục chỉ là link ra website khác (LMS, thư viện, việc làm → đưa xuống footer "Liên kết").
> Nguồn dữ liệu: tin → `news.json` · ngành/CTĐT → `majors.json`, `programs.json`, `curriculum-*.json` · văn bản → `regulations.json` · khoa/viện → `faculties.json` · footer → `site.json`.

**Công khai** (menu theo cấu trúc trang trường)
- `/` Trang chủ
- `/gioi-thieu` Giới thiệu
- `/huong-dan` Hướng dẫn sử dụng (T8.02) — 3 mục `#sinh-vien` · `#giang-vien` · `#phong-dao-tao` + `#cau-hoi-thuong-gap`; `#<id chức năng>` mở đúng video. Menu công khai 7 mục → menu đầy đủ chỉ từ 1280px (`xl`, logo bỏ dòng phụ), dưới đó dùng ☰ (đo: 7 mục cần ~828px). Video/ảnh bìa ở `/media/huong-dan/` (cache 7 ngày + `noindex`)
- `/thong-bao` Thông báo — chuyên mục `/thong-bao/[chuyenMuc]`: `dao-tao`, `lich-hoc-lich-thi`, `tan-sinh-vien`, `hoc-phi`, `hoc-vu`, `tot-nghiep`, `cong-tac-sinh-vien`, `tuyen-sinh`; chi tiết `/thong-bao/bai/[slug]`
- `/chuong-trinh-dao-tao` (tiến độ đào tạo, danh mục ngành, chuẩn đầu ra) — chi tiết `/chuong-trinh-dao-tao/[nganh]`
- `/van-ban-quy-dinh` — lọc theo nhóm (Quy định của Trường, Bộ GD&ĐT, Chính phủ, Luật), mỗi văn bản link về bài gốc
- `/khoa-vien` — thẻ đơn vị theo nhóm Khoa / Viện / Trung tâm; khoa có ngành → hiển thị ngành + link CTĐT; nút "Website khoa"
- `/quyen-rieng-tu` Quyền riêng tư & cookie (T9.04) · `/dieu-khoan` Điều khoản sử dụng (T11.01) — cả 2 có mục lục `PolicyToc` (`@/components/features/public/policy-toc`; truyền CHÍNH danh sách mục trang render, E2E so chữ + thứ tự với h2)
- `/dang-nhap`

**Sinh viên** `/sinh-vien`: tổng quan · `dang-ky-hoc-phan` · `thoi-khoa-bieu` · `ket-qua` (điểm, GPA) · `chuong-trinh` (tiến độ CTĐT) · `tai-khoan`

**Giảng viên** `/giang-vien`: tổng quan · `lop-hoc-phan` · `lop-hoc-phan/[id]` (danh sách SV, nhập điểm) · `lich-day` · `tai-khoan`

**Phòng Đào tạo** `/quan-tri`: bảng điều khiển · `hoc-phan` · `hoc-ky` · `lop-hoc-phan` · `dot-dang-ky` · `khoa-nganh` · `chuong-trinh-dao-tao` · `tin-tuc` · `nguoi-dung` · `nhat-ky` (AuditLog)
