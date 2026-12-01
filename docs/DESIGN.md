# DESIGN — Hệ thống thiết kế "Ntt.site"

> Bắt buộc đọc trước khi làm bất kỳ giao diện nào (mọi agent). Không đặt giá trị màu/khoảng cách/bo góc tùy ý — dùng token bên dưới.

## 0. Ngôn ngữ v4 — "làm mới hẳn" (Gđ 15, Minh chọn 30/11) — ĐỌC TRƯỚC
Thay v3 "App hiện đại" sau khi người dùng thật (bạn của Minh) chê giao diện "lỗi thời" — Minh chọn hướng B (làm mới hẳn) thay vì đánh bóng. Spike `25cf376` + `9c666b0` (nhánh `ui-v4`), kế hoạch `plans/261130-1729-giao-dien-v4/plan.md` (red team 20 phát hiện, Minh nhận cả 20). Áp cho cả 3 khu vực + trang công khai/đăng nhập.

**8 nguyên tắc** (1–5, 8 giữ tinh thần v3; 6–7 viết lại cho hiệu ứng):
1. **Lớp rõ:** nền xám lạnh (`--background`) + 2 vệt màu loang (teal trái, coral phải) ở đầu trang (`body`, cuộn theo trang — KHÔNG `background-attachment: fixed`) → thẻ trắng (`--surface`) **bo 20px** (`rounded-2xl`), viền 1px `--border` **ĐẶC** (không `border/70` — 1,18:1 dưới ngưỡng), bóng mềm nhiều lớp (`shadow-xs`; ô bento nâng nhẹ khi rê — `fx-lift`). **Không lồng thẻ trong thẻ.**
2. **Một hành động chính mỗi màn** (Button `default`, v4 có quầng sáng teal + vệt sáng lướt khi rê); hành động phụ `secondary`/`outline`/`ghost`. Đo bằng E2E `main [data-slot="button"][data-variant="default"]` (như v3). Dải chào KHÔNG chứa nút chính.
3. **Việc gấp lên đầu** theo lịch học vụ.
4. **Đầu trang tổng quan = `AreaHero`** (`@/components/features/shell/area-hero`): gradient `spotlight → spotlight-2`, lời chào là `<h1>` DUY NHẤT (vùng `region` mang tên lời chào), ≤ 3 ô số liệu (`<dl>`). SV: tín chỉ tích lũy · học kỳ này · học phí. GV: lớp đang dạy · hôm nay · chưa khóa điểm. PĐT: chỉ dòng học kỳ + lời chào NGUYÊN VĂN "Xin chào, {tên}. Thiết lập học kỳ, mở lớp học phần…" (`check-guard` + `auth.setup` dò câu này). Trang thường: `PageHeader` có chip biểu tượng (`icon`, cùng biểu tượng mục menu).
5. **Một họ chữ sans** (Be Vietnam Pro); `h1` trang thường `text-2xl sm:text-3xl font-bold tracking-tight`, `h1` dải chào `text-3xl sm:text-4xl font-bold`; số liệu `tabular-nums`.
6. **Đồ họa mang dữ liệu** (tuyến – ga, thanh sĩ số, biểu đồ theo khóa dùng `--line-*`/`--primary`). Quầng sáng, vệt sáng ở dải chào là trang trí `aria-hidden`.
7. **Chuyển động HỮU HẠN (phương án A — WCAG 2.2.2):** mọi hiệu ứng tự chạy **dừng trong ≤ 5 s** (không `infinite`), chỉ `transform`/`opacity`: `.stagger` (khối hiện lần lượt 420 ms, trễ ≤ 240 ms — **CHỈ 3 trang tổng quan**: `<Activity>` chạy lại animation khi Back) · `fx-fill` (thanh tô dần 1,4 s — KHÔNG dùng ở `SeatMeter`) · `fx-ping` (sóng lan 2 nhịp = 4,4 s, gốc `opacity:0` → dừng rồi không thành chấm đặc) · `fx-sheen` (vệt sáng quét 1 lần) · `fx-float` (quầng trôi 1 nhịp ≤ 5 s). `fx-lift`/`fx-shine` chỉ khi rê chuột. **Giảm chuyển động:** `*` rút `animation-duration` + **`animation-delay: 0s`** + `transition-duration`; `.fx-ping` `display:none`. Chuyển trang giữ nguyên v3 (≤ 200 ms, chỉ link `nav`, `PageTransition` không `key`). Kiểm: `tests/unit/fx-css.test.ts` (đọc `globals.css`) + E2E "v4 chung" (`getAnimations()` sau 9 s = rỗng).
8. **Chạm ≥ 44px** trên điện thoại; không cuộn ngang ở 375px. Bottom nav SV giữ nguyên chiều cao (gắn cứng 4 nơi).

**Vùng tối `.inverse`** (sidebar máy tính, Sheet menu điện thoại, dải chào): lớp phạm vi định nghĩa lại `--foreground`, `--muted-foreground`, `--border`, `--ring` (TRẮNG), `--popover*`, `--accent*`, `--muted` cho con cháu → tiêu đề/mô tả/nút Đóng/vòng focus đọc được trên nền tối. Giống nhau 2 chế độ. Mục menu tối: vòng focus `ring-sidebar-ring`.

**Lớp chồng (red team #3):** test màu phẳng không thấy chữ trên lớp bán trong suốt → `design-tokens.test` có hàm `blend()` đo trường hợp XẤU NHẤT: header kính mờ `bg-background/85` đè dải chào (85% nền + 15% `spotlight-2`) và ô số liệu = `spotlight` + quầng `spotlight-glow` 25% + trắng 10%. Test quét tĩnh cả độ đục trong `app-shell.tsx`/`area-hero.tsx` (đổi độ đục là test đỏ). Ô số liệu KHÔNG `backdrop-blur`.

**In:** bản in LUÔN dùng token sáng — khối `.dark` và biến thể `dark:` chỉ áp `@media not print`.

**Token v4** (thay đổi so với v3; chế độ tối giữ nguyên v3 trừ sidebar):
| Token | Light | Dark | Ghi chú |
|---|---|---|---|
| `--background` (= `--paper`) | `#F2F4F7` | `#0C1113` | xám lạnh / đêm + 2 vệt loang (body) |
| `--surface` (= card, popover) | `#FFFFFF` | `#131A1D` | thẻ trắng bo 20px |
| `--surface-muted` (= `--muted`, `--accent`) | `#EEF1F5` | `#1A2226` | nền phụ, đầu bảng, hover |
| `--border` | `#DFE4EA` | `#253136` | viền ĐẶC |
| `--foreground` · `--muted-foreground` | `#0F172A` · `#475569` | `#E9E5DC` · `#A3AAB0` | chữ slate |
| `--sidebar` · `--sidebar-accent` · `--sidebar-ring` | `#0C1B1D` · `#17393A` · `#2DD4BF` | `#070E10` · `#123130` · `#2DD4BF` | sidebar TỐI cả 2 chế độ |
| `--spotlight` → `--spotlight-2` | `#0B504B` → `#0B3B38` | (giống) | dải chào; `--spotlight-muted` `#E6F4F2` |
| `--spotlight-glow` | `#14B8A6` | (giống) | quầng ≤ 25% — CỐ ĐỊNH (không coral/primary vì đổi theo chế độ) |
| Bóng | `--shadow-xs` thẻ · `--shadow-md` rê/dropdown · `--shadow-lg` dialog, dải chào | | nhiều lớp, mềm |
| Bo góc | ô nhập/chọn/tab `rounded-xl` · thẻ/bảng `rounded-2xl` · dialog/dải chào `rounded-3xl` | | |

**Component thương hiệu:**
| Cần | Dùng |
|---|---|
| Đầu trang tổng quan | `AreaHero` + `OverviewSkeleton` (khung tải có hình dải chào — không chớp sáng → tối) — `@/components/features/shell/area-hero` |
| Đầu trang thường | `PageHeader` (`title`, `description`, `actions`, `icon`) — `@/components/features/shell/page-header` |
| Đầu trang công khai | `PageHero` (Gđ 16 — dải ảnh: chữ trên nền `--hero` đặc, ảnh nửa phải mờ dần; `image` = khóa `PUBLIC_IMAGES`) — `@/components/features/public/page-hero`; tiêu đề khối `SectionHeading`; `Kicker` — `@/components/brand/editorial` |
| Ô bento | `bentoCell` (`@/components/features/shell/area-overview`) |
| Tuyến – ga | `RouteLine`, `StationDot` (`@/components/features/route/route-line`); dữ liệu `stationStates`, `timelinePosition` (`@/lib/route`) |
| Ảnh tin / chuyên mục | ảnh chuyên mục `newsCategoryImage(slug)` (`@/lib/public-images` — Gđ 16 thay bìa chữ `NewsCover` đã gỡ); nhãn `CategoryLabel` + ô ngày `DateBox` (`@/components/features/news/news-story`) |
| Huy hiệu trạng thái | `Badge` `success`/`warning`/`info` — viên thuốc có chấm đầu (chấm trang trí, trạng thái nói bằng CHỮ) |

### Ngoại lệ có chủ đích: ảnh ở TRANG CÔNG KHAI (Gđ 16, 01/12 — theo góp ý GVHD "toàn chữ, chưa có hình ảnh")
Nguyên tắc v2 "minh họa phải mang dữ liệu" được NỚI cho trang công khai (khu sau đăng nhập GIỮ nguyên — ở đó hình ảnh là dữ
liệu: biểu đồ, tuyến – ga, thanh sĩ số).
- **Nguồn ảnh theo thứ tự:** (1) ảnh chụp CHÍNH Ntt.site (khung video hướng dẫn, bản đồ tuyến — `public/media/`); (2) ảnh
  ntt.edu.vn + website các khoa (GVHD cho phép, phi thương mại) — **ghi nguồn**; (3) KHÔNG ảnh AI / stock / minh họa kiểu unDraw.
- **1 danh mục là nguồn sự thật:** `PUBLIC_IMAGES` (`@/lib/public-images`) — tệp, mô tả, URL tệp gốc, trang nguồn, vị trí lấy
  nét, vùng cắt. Chân trang "Ảnh: Trường ĐH Nguyễn Tất Thành (ntt.edu.vn) · Nguồn ảnh" → `/gioi-thieu#nguon-anh` dựng TỪ danh
  mục. Mọi ảnh `/images/` hiển thị phải có trong danh mục (E2E `public-images.spec`); ảnh của Ntt.site để ở `/media/`.
- **Không logo trường, không chữ in sẵn:** cắt dải website/điện thoại, logo STARS, huy hiệu góc ảnh và trên mặt tiền tòa nhà
  (`crop` trong danh mục); không bệnh nhân/trẻ em, không cận mặt 1 người. Tệp dựng lại được: `npm run images:build`
  (sharp, bỏ EXIF, dải đầu ≤ 1600px / 200 KB, thẻ ≤ 960px / 120 KB).
- **`PageHero`** (dải đầu trang công khai): dùng LẠI cách của slide — chữ trên nền `--hero` ĐẶC cột trái, ảnh nửa phải
  `.hero-photo` mờ dần (chữ không nằm trên phần ảnh đã hiện — E2E đo 1024–1920px), điện thoại ảnh 16:7 phía trên. Ảnh trang trí
  → `alt=""`; ảnh màn hình phần mềm mang thông tin → `alt` mô tả. Không token màu mới.
- **Không đặt chữ lên ảnh** ở thẻ (tin, Tra cứu, khối ngành, khoa): ảnh trên, chữ dưới trên nền thẻ.
- Trang đăng nhập KHÔNG có ảnh (cột trái 1024–1280px không có vùng nào ảnh không nằm dưới chữ/tuyến ga).

### Ngoại lệ có chủ đích: slide đầu trang chủ (24/11, Minh chọn — kiểu EduTalk)
Trang chủ mở bằng `HeroCarousel` (`@/components/features/public/hero-carousel`, dữ liệu `@/lib/home-hero`): 5 ảnh của trường (ntt.edu.vn, đã cắt logo/dải liên hệ in sẵn) + H1 lớn đổi theo slide. **Lệch nguyên tắc 6–7 có chủ đích:** ảnh trang trí (không mang dữ liệu) và mờ chéo ảnh/chữ dài hơn chuyển trang — CHỈ ở khối này; tự chuyển dừng được bằng nút Tạm dừng (WCAG 2.2.2).
- **Bố cục:** máy tính — chữ ở cột trái trên nền `--hero` (teal đậm ĐẶC), ảnh ở nửa phải (`lg:w-1/2 xl:w-[58%]`) trong suốt tới `--hero-fade-start` (20%) rồi rõ dần tới `--hero-fade-end` (55%) → chữ không bao giờ nằm trên phần ảnh đã hiện (E2E đo ở 1024/1280/1440/1920px). Điện thoại — ảnh trên, chữ dưới. Token `--hero`, `--hero-foreground`, `--hero-muted` giống nhau ở 2 chế độ (dải luôn tối).
- **Việc gấp vẫn trên mép gấp:** thẻ "Lịch đăng ký học phần" thành THANH NGANG nổi (`-mt-10`, `shadow-md`) đè mép dưới dải — thẻ nằm TRONG dải sẽ che mặt người trong ảnh. Nút chính duy nhất của trang vẫn là "Đăng nhập để đăng ký"; nút của slide là `outline` tô màu riêng (trắng / chữ `--hero`) — `outline` không đặt màu chữ nên kế thừa chữ trắng của dải (E2E đo tương phản bắt được).
- **Hành vi:** HTML máy chủ = slide 1 đủ chữ + 1 ảnh (`fetchPriority="high"`); tắt JS vẫn đọc được, nút điều khiển ẩn (`invisible` + `inert`, giữ chỗ). Tự chuyển 6 s; dừng khi bấm Tạm dừng (WCAG 2.2.2) / tự chọn slide / focus BÀN PHÍM vào dải / rê chuột (tạm thời) / tab ẩn; giảm chuyển động → không tự chuyển, không có nút Tạm dừng. Đang tự chuyển thì `aria-live="off"`. 1 `<h1>`; khung chữ cao cố định (`min-h-[Nlh]`) → đổi slide không xô nội dung. Chỉ tải ảnh slide đang xem + slide kế.
- **Chân trang** đổi theo (Minh chọn): "Ntt.site là sản phẩm khóa luận tốt nghiệp, không phải cổng thông tin chính thức của Trường Đại học Nguyễn Tất Thành."

### Lịch sử: v3 "App hiện đại" (T7.01, 13/11 → 30/11/2026)
Thay v2 (nền giấy/thẻ/dải vàng cùng tông → phẳng; 14+ nút màu chính ở trang đăng ký; serif nặng trên điện thoại). Nền ngà sáng `#FAF9F6` → thẻ trắng viền `#E5E1D8`, chữ `#1B1E22`/`#4A4F57`, sidebar sáng, đầu trang tổng quan là lời chào chữ thường; chuyển động chỉ ≤ 200 ms khi chuyển trang/đăng ký xong. v4 GIỮ: 1 nút chính/màn, bento, tuyến – ga, `PageTransition`, token chế độ tối, 8 màu học phần. Ảnh v3: `docs/anh-giao-dien/v3/`. Kế hoạch v3: `plans/261113-1954-ui-v3-modern-app/plan.md`.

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

> Giá trị v3 (T7.01); v4 (Gđ 15) đổi nền/viền/chữ chế độ SÁNG + sidebar + dải chào — bảng "Token v4" ở mục 0 ưu tiên hơn bảng này. Nguồn sự thật là `globals.css`; mọi cặp chữ/nền dưới đây được `tests/unit/design-tokens.test.ts` đo tự động.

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
