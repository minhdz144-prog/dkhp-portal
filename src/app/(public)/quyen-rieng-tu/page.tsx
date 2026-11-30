import type { Metadata } from "next";
import { CookieSettingsButton } from "@/components/features/consent/cookie-settings-button";
import { PolicyToc } from "@/components/features/public/policy-toc";
import { PageTransition } from "@/components/features/shell/page-transition";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { passwordResetEnabled } from "@/lib/features";
import { COOKIE_REGISTRY, type StorageCategory, type StorageKind } from "@/lib/privacy/registry";

export const metadata: Metadata = {
  title: "Quyền riêng tư & cookie",
  description: "Ntt.site lưu gì trên trình duyệt và trên máy chủ, để làm gì, trong bao lâu — và cách bạn đổi lựa chọn cookie.",
};

/** Ngày cập nhật nội dung trang (đổi khi danh mục / số liệu máy chủ đổi). */
const UPDATED_AT = "22/11/2026";

// khóa trong nháy: quét tĩnh `privacy-registry.test.ts` coi chữ localStorage đứng trước nháy đóng là dữ liệu, không phải lệnh gọi
const KIND_LABEL: Record<StorageKind, string> = { cookie: "Cookie", "localStorage": "Bộ nhớ trình duyệt" };
const CATEGORY_LABEL: Record<StorageCategory, string> = { essential: "Thiết yếu", prefs: "Ghi nhớ tùy chọn" };

/**
 * "MÁY CHỦ LƯU GÌ" (red team #4) — mỗi số đã kiểm trong mã backend (T9.04):
 *   phiên 7 ngày `core/config.py` `session_ttl_days` + TTL `auth_sessions.expiresAt`, đăng xuất xóa `auth_service.logout`;
 *   IP 60 giây / 10 lượt `auth_service.RATE_LIMIT_*` + TTL `login_attempts.at`; khóa 5 lần / 15 phút `domain/lockout.py`
 *   + TTL `loginlocks.lastFailedAt` 24 giờ; mật khẩu scrypt `core/security.py`; nhật ký không có IP (`admin_common.audit`);
 *   thông báo TTL 90 ngày `repositories/indexes.py`; `auditlogs` KHÔNG có TTL (giữ lâu dài).
 *   Gđ 10 — Trợ lý AI: hội thoại `expiresAt` = lần hỏi cuối + 180 ngày (`ai_retention_days`, `assistant/repo.py`);
 *   Quên mật khẩu: `password_resets` TTL 24 giờ (`purgeAt`), bộ đếm ngày giữ khóa băm tới hết ngày + 1 giờ, IP ở khóa `usage_counters` hết hạn 20 phút (`password_reset_service`);
 *   Gđ 11: mật khẩu lần đầu 14 ngày / 10 lần sai `domain/initial_password.py`; ngày sinh + email ở `user` (không ở `students` mà
 *   công cụ AI đọc), nhật ký `emailChanged`/`dateOfBirthChanged` (`user_admin_service.update_contact`); bộ đếm tải dữ liệu `usage_counters` hết hạn cuối ngày giờ VN (`export_service.py`), nhật ký `account.export` metadata rỗng;
 *   bộ đếm lượt `assistant_usage` TTL ≤ 2 ngày (`assistant/quota.py`); bản ghi đồng ý `assistant_consents` giữ tới khi rút.
 */
/** Quên mật khẩu qua mail (T11.04) — chữ chỉ hiện khi tính năng BẬT (công tắc đọc lúc build, trang vẫn tĩnh). */
const RESET = passwordResetEnabled();

const SERVER_DATA = [
  {
    title: "Phiên đăng nhập",
    text: "Chỉ lưu bản băm SHA-256 của mã phiên (không lưu mã gốc), kèm tài khoản và thời điểm hết hạn: 7 ngày. Đăng xuất hoặc hết hạn thì phiên bị xóa.",
  },
  {
    title: "Chống dò mật khẩu",
    text: "Địa chỉ IP của mỗi lượt đăng nhập được giữ khoảng 60 giây để giới hạn 10 lượt mỗi phút, rồi tự xóa.",
  },
  {
    title: "Khóa tạm tài khoản",
    text: "Sai mật khẩu 5 lần liên tiếp thì tài khoản bị khóa 15 phút. Bản ghi số lần sai tự xóa sau 24 giờ kể từ lần sai cuối.",
  },
  {
    title: "Mật khẩu",
    text: "Chỉ lưu dạng băm scrypt có muối — không ai đọc lại được mật khẩu gốc, kể cả Phòng Đào tạo.",
  },
  {
    title: "Mật khẩu lần đầu",
    text: "Mật khẩu do người quản trị cấp chỉ để vào lần đầu: bắt buộc đổi, hết hạn sau 14 ngày. Máy chủ đếm số lần nhập sai (tối đa 10, rồi mật khẩu đó bị vô hiệu) cho tới khi bạn đổi.",
  },
  {
    title: "Ngày sinh, email trường cấp",
    text: `Chỉ có khi người cấp tài khoản Ntt.site nhập. Ngày sinh dùng để tạo mật khẩu ban đầu và để từ chối mật khẩu mới chứa ngày sinh; email để ${RESET ? "nhận mã đặt lại mật khẩu" : "liên hệ về tài khoản"}. Không hiện ở danh sách, không gửi cho Trợ lý AI, nhật ký chỉ ghi “có thay đổi”; có trong tệp dữ liệu của bạn.`,
  },
  ...(RESET
    ? [
        {
          title: "Yêu cầu đặt lại mật khẩu",
          text: "Mã đăng nhập đã nhập, mã yêu cầu và mã 8 số chỉ lưu dạng băm, kèm thời điểm — tự xóa sau khoảng 25 giờ. Địa chỉ IP chỉ nằm ở bộ đếm chống lạm dụng, tự xóa sau khoảng 20 phút.",
        },
      ]
    : []),
  {
    title: "Nhật ký thao tác",
    text: "Mỗi lượt đăng ký, hủy học phần, thao tác quản trị, lần đồng ý / ngừng dùng Trợ lý AI, lần tải dữ liệu và lần tự đặt lại mật khẩu của bạn được ghi: ai, làm gì, lúc nào (không ghi địa chỉ IP, không có nội dung trò chuyện hay nội dung tệp) — giữ lâu dài, không tự xóa, để đối soát khi có thắc mắc.",
  },
  {
    title: "Thông báo cá nhân",
    text: "Thông báo về kết quả đăng ký, điểm… tự xóa sau 90 ngày.",
  },
  {
    title: "Cuộc trò chuyện với Trợ lý AI",
    text: "Câu hỏi (dãy số dài đã che), câu trả lời, thẻ dữ liệu và 👍/👎 của bạn — tự xóa 180 ngày sau lần hỏi cuối; bạn xóa được ngay ở trang Trợ lý AI.",
  },
  {
    title: "Bộ đếm lượt hỏi Trợ lý AI",
    text: "Số câu bạn đã hỏi trong phút / trong ngày (để chống lạm dụng hạn mức dùng chung) — tự xóa sau tối đa 2 ngày.",
  },
  {
    title: "Bộ đếm lượt tải dữ liệu",
    text: "Số lần bạn tải dữ liệu của mình trong ngày (tối đa 3 lần) — tự xóa khi hết ngày.",
  },
  {
    title: "Đồng ý dùng Trợ lý AI",
    text: "Phiên bản nội dung bạn đã đồng ý, kèm xác nhận từ 18 tuổi trở lên và thời điểm đồng ý — giữ tới khi bạn ngừng dùng Trợ lý AI.",
  },
  {
    title: "Nguyện vọng đăng ký và kết quả phân bổ",
    text: "Mỗi lần nộp nguyện vọng: thứ tự học phần, lớp chấp nhận, sở thích lịch, một mã ngẫu nhiên (nonce) và biên nhận; sau khi phân bổ: lượt, lớp được chia và lý do không nhận. Có trong “Tải dữ liệu của tôi”. Để ai cũng tự kiểm được bốc thăm, danh sách biên nhận và mã lượt của cả đợt được công bố cho người cùng đợt — nhưng KHÔNG suy ra được danh tính: mã lượt tính từ biên nhận có mã ngẫu nhiên, không từ mã sinh viên; người cùng đợt biết một mã lượt đứng thứ mấy, không biết đó là ai.",
  },
];

/** Trợ lý AI (Gđ 10) — dữ liệu đi RA NGOÀI Ntt.site: nói đúng sự thật của gói miễn phí Gemini API. */
const ASSISTANT_FLOW = [
  {
    data: "Câu hỏi của bạn (dãy từ 9 chữ số trở lên bị thay bằng [số] trước khi gửi)",
    to: "Google (Gemini API, gói miễn phí)",
    where: "Ngoài Việt Nam",
    why: "Soạn câu trả lời",
    keep: "Theo điều khoản của Google",
  },
  {
    data: "Phần dữ liệu học tập Trợ lý tra để trả lời: thời khóa biểu, điểm, chương trình đào tạo, đăng ký học phần — KHÔNG có họ tên, mã sinh viên, email của bạn, KHÔNG có tên giảng viên",
    to: "Google (Gemini API, gói miễn phí)",
    where: "Ngoài Việt Nam",
    why: "Trả lời đúng dữ liệu của bạn",
    keep: "Theo điều khoản của Google",
  },
];

const sectionTitle = "scroll-mt-24 text-lg font-semibold tracking-tight";

/** Tiêu đề từng mục — MỘT nguồn cho h2 và mục lục (T11.01). Id KHÔNG đổi: `#tro-ly-ai`, `#may-chu` được liên kết từ nơi khác. */
const TITLE = {
  "tren-trinh-duyet": "Trên trình duyệt của bạn",
  "may-chu": "Máy chủ lưu gì",
  "khong-co-gi-khac": "Không có gì khác",
  "tro-ly-ai": "Trợ lý AI",
  "thanh-toan": "Thanh toán học phí",
  "lua-chon": "Lựa chọn của bạn",
} as const;
const SECTIONS = Object.entries(TITLE).map(([id, title]) => ({ id, title }));

/**
 * QUYỀN RIÊNG TƯ & COOKIE (Giai đoạn 9, T9.04) — trang công khai TĨNH (không đọc cookie ở máy chủ).
 * Bảng "Trên trình duyệt của bạn" render từ CHÍNH `COOKIE_REGISTRY` → E2E `privacy.spec` so danh mục với cookie / khóa thật
 * trình duyệt đang giữ (không thừa, không thiếu). Chỉ mô tả sự thật đã đo; KHÔNG tuyên bố "tuân thủ" (tham khảo Luật Bảo
 * vệ dữ liệu cá nhân 91/2025/QH15 — không phải tư vấn pháp lý).
 */
export default function PrivacyPage() {
  return (
    <PageTransition>
      <div className="mx-auto max-w-4xl space-y-10 px-4 py-10 sm:px-6">
        <header className="space-y-3">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Quyền riêng tư &amp; cookie</h1>
          <p className="text-muted-foreground">
            Ntt.site lưu gì, ở đâu, để làm gì và trong bao lâu. Cập nhật ngày <time dateTime="2026-11-22">{UPDATED_AT}</time>.
          </p>
        </header>

        <PolicyToc sections={SECTIONS} />

        <section aria-labelledby="tren-trinh-duyet" className="space-y-4">
          <h2 id="tren-trinh-duyet" className={sectionTitle}>
            {TITLE["tren-trinh-duyet"]}
          </h2>
          <p className="text-sm text-muted-foreground">
            Khách chưa đăng nhập: không có cookie nào. <strong className="font-medium text-foreground">Thiết yếu</strong> luôn
            bật vì thiếu chúng cổng không hoạt động; <strong className="font-medium text-foreground">Ghi nhớ tùy chọn</strong>{" "}
            chỉ được ghi khi bạn cho phép.
          </p>
          <div className="overflow-x-auto rounded-2xl border bg-surface">
            <Table aria-labelledby="tren-trinh-duyet">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Tên</TableHead>
                  <TableHead scope="col">Loại</TableHead>
                  <TableHead scope="col">Nhóm</TableHead>
                  <TableHead scope="col">Mục đích</TableHead>
                  <TableHead scope="col">Thời hạn</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {COOKIE_REGISTRY.map((e) => (
                  <TableRow key={e.name}>
                    <TableCell className="align-top font-mono text-xs whitespace-nowrap">{e.name}</TableCell>
                    <TableCell className="align-top whitespace-nowrap">{KIND_LABEL[e.kind]}</TableCell>
                    <TableCell className="align-top whitespace-nowrap">{CATEGORY_LABEL[e.category]}</TableCell>
                    <TableCell className="min-w-64 align-top whitespace-normal">{e.purpose}</TableCell>
                    <TableCell className="min-w-44 align-top whitespace-normal">{e.duration}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="text-sm text-muted-foreground">
            Lựa chọn cookie áp dụng cho <strong className="font-medium text-foreground">trình duyệt này</strong>, không theo tài
            khoản. Dùng máy chung (phòng máy, thư viện): hãy Đăng xuất khi dùng xong — người dùng sau sẽ thấy lựa chọn cookie của
            bạn cho tới khi họ đổi.
          </p>
        </section>

        <section aria-labelledby="may-chu" className="space-y-4">
          <h2 id="may-chu" className={sectionTitle}>
            {TITLE["may-chu"]}
          </h2>
          <p className="text-sm text-muted-foreground">
            Ngoài dữ liệu học tập (hồ sơ, đăng ký học phần, điểm), máy chủ giữ một số dữ liệu để đăng nhập an toàn:
          </p>
          <dl className="grid gap-3 sm:grid-cols-2">
            {SERVER_DATA.map((d) => (
              <div key={d.title} className="rounded-2xl border bg-surface p-4">
                <dt className="font-medium">{d.title}</dt>
                <dd className="mt-1 text-sm text-muted-foreground">{d.text}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-muted-foreground">
            Khi triển khai, dữ liệu nằm ở cơ sở dữ liệu MongoDB Atlas (vùng Singapore); máy chủ ứng dụng chạy trên Vercel cùng
            vùng.
          </p>
        </section>

        <section aria-labelledby="khong-co-gi-khac" className="space-y-3">
          <h2 id="khong-co-gi-khac" className={sectionTitle}>
            {TITLE["khong-co-gi-khac"]}
          </h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>Không quảng cáo, không công cụ phân tích hay theo dõi người dùng.</li>
            <li>
              Trình duyệt chỉ tải chữ, ảnh và mã từ chính Ntt.site — không gọi máy chủ của bên thứ ba (máy chủ Ntt.site gọi
              Google thay bạn khi bạn dùng Trợ lý AI{RESET && " hoặc yêu cầu mã đặt lại mật khẩu"}). Liên kết sang website của trường chỉ mở khi bạn bấm.
            </li>
            <li>
              {RESET
                ? "Không bán dữ liệu. Chỉ gửi cho Google trong 2 trường hợp: khi bạn dùng Trợ lý AI (mục bên dưới), và khi bạn yêu cầu mã đặt lại mật khẩu — địa chỉ email trường cấp của bạn cùng thư chứa mã đi qua dịch vụ Gmail của Google."
                : "Không bán dữ liệu. Chỉ gửi cho Google khi bạn dùng Trợ lý AI (mục bên dưới)."}
            </li>
          </ul>
        </section>

        <section aria-labelledby="tro-ly-ai" className="scroll-mt-24 space-y-4">
          <h2 id="tro-ly-ai" className={sectionTitle}>
            {TITLE["tro-ly-ai"]}
          </h2>
          <p className="text-sm text-muted-foreground">
            Trợ lý AI chỉ dành cho sinh viên đã đăng nhập và chỉ chạy khi bạn đồng ý ở khối “Trước khi bắt đầu”. Khi bạn hỏi, máy
            chủ Ntt.site gửi những dữ liệu sau cho Google:
          </p>
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Dữ liệu</TableHead>
                  <TableHead>Bên nhận</TableHead>
                  <TableHead>Nơi xử lý</TableHead>
                  <TableHead>Mục đích</TableHead>
                  <TableHead>Thời hạn</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ASSISTANT_FLOW.map((r) => (
                  <TableRow key={r.data}>
                    <TableCell className="min-w-64 whitespace-normal">{r.data}</TableCell>
                    <TableCell className="whitespace-normal">{r.to}</TableCell>
                    <TableCell>{r.where}</TableCell>
                    <TableCell className="whitespace-normal">{r.why}</TableCell>
                    <TableCell className="whitespace-normal">{r.keep}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>
              Theo điều khoản gói miễn phí của Gemini API, Google dùng nội dung gửi tới để cải thiện sản phẩm, và{" "}
              <strong className="font-medium text-foreground">người duyệt của Google có thể đọc</strong> câu hỏi cùng câu trả lời.
              Bản đã gửi cho Google, Ntt.site không xóa được. Đừng nhập số giấy tờ, số điện thoại hay mật khẩu.
            </li>
            <li>
              Ntt.site lưu cuộc trò chuyện (kèm 👍/👎) <strong className="font-medium text-foreground">180 ngày</strong> kể từ
              lần hỏi cuối; bạn xóa từng cuộc hoặc xóa tất cả ngay ở trang Trợ lý AI. Không có màn hình nào cho Phòng Đào tạo
              hay giảng viên xem cuộc trò chuyện.
            </li>
            <li>
              Dành cho người từ <strong className="font-medium text-foreground">18 tuổi</strong> trở lên (điều khoản Gemini API)
              — bạn tự xác nhận khi đồng ý. Bản ghi đồng ý giữ tới khi bạn ngừng dùng.
            </li>
            <li>
              Ngừng dùng bất cứ lúc nào: trang Trợ lý AI → “Ngừng dùng Trợ lý AI” (chọn xóa luôn lịch sử hay không). Trợ lý chỉ
              xem dữ liệu, không đăng ký hay hủy thay bạn, và có thể trả lời sai.
            </li>
          </ul>
        </section>

        <section aria-labelledby="thanh-toan" className="scroll-mt-24 space-y-3">
          <h2 id="thanh-toan" className={sectionTitle}>
            {TITLE["thanh-toan"]}
          </h2>
          <p className="text-sm text-muted-foreground">
            Khi sinh viên bấm thanh toán học phí, máy chủ Ntt.site gửi cho VNPay (môi trường THỬ NGHIỆM — chỉ dùng thẻ thử, không trừ
            tiền thật): mã giao dịch (dạng <span className="font-mono">HP…</span>), số tiền, nội dung chuyển khoản “Nop hoc phi … SV
            &lt;mã sinh viên&gt;” và địa chỉ IP của bạn (VNPay yêu cầu).
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>
              Bạn nhập thẻ trên trang của VNPay — <strong className="font-medium text-foreground">Ntt.site không nhận và không lưu số
              thẻ</strong>. VNPay trả về: kết quả, mã giao dịch của VNPay, mã ngân hàng, thời điểm trả.
            </li>
            <li>
              Ntt.site lưu lệnh thanh toán (mã, số tiền, trạng thái, mã giao dịch VNPay, IP lúc tạo lệnh) và lần hoàn tiền do Phòng
              Đào tạo ghi nhận — làm sổ học phí. Tệp “Tải dữ liệu của tôi” có mã lệnh, học kỳ, số tiền, trạng thái, thời điểm và các lần hoàn.
            </li>
            <li>Số liệu học phí trên Ntt.site là tạm tính để tham khảo; mức thu chính thức theo thông báo học phí của Nhà trường.</li>
          </ul>
        </section>

        <section aria-labelledby="lua-chon" className="space-y-3">
          <h2 id="lua-chon" className={sectionTitle}>
            {TITLE["lua-chon"]}
          </h2>
          <p className="text-sm text-muted-foreground">
            Bạn có thể đồng ý, không đồng ý, hoặc rút lại đồng ý “Ghi nhớ tùy chọn” bất cứ lúc nào. Tắt thì Ntt.site xóa ngay
            các mục thuộc nhóm này trên trình duyệt; giao diện vẫn đổi được sáng/tối khi đang dùng nhưng tải lại sẽ theo hệ điều
            hành, và gợi ý lần đầu không hiện.
          </p>
          <CookieSettingsButton />
          <p className="text-sm text-muted-foreground">
            Lấy bản sao dữ liệu: sinh viên mở trang Tài khoản → “Tải dữ liệu của tôi” để nhận tệp JSON gồm hồ sơ, đăng ký học phần,
            điểm, thông báo và cuộc trò chuyện với Trợ lý AI (tối đa 3 lần mỗi ngày).
          </p>
          <p className="text-xs text-muted-foreground">
            Trang này mô tả cách Ntt.site đang hoạt động, tham khảo các quyền của người dùng trong Luật Bảo vệ dữ liệu cá nhân số
            91/2025/QH15 (được biết, đồng ý, không đồng ý, rút lại đồng ý). Đây không phải tư vấn pháp lý. Ntt.site là cổng độc
            lập, không phải trang chính thức của Trường ĐH Nguyễn Tất Thành.
          </p>
        </section>
      </div>
    </PageTransition>
  );
}
