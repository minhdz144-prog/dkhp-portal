/**
 * DANH SÁCH URL THANH TOÁN ĐƯỢC PHÉP chuyển trang tới (Gđ 14, P3) — hàm thuần. Trình duyệt CHỈ `window.location.assign` khi:
 * - đúng trang thanh toán sandbox của VNPay: `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?…` hoặc
 *   `https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html?…` (thư cấp mã merchant mới — spike 30/11) — không user/cổng lạ, hoặc
 * - cổng GIẢ LẬP của chính Ntt.site (chế độ kiểm thử): đường dẫn tương đối `/sinh-vien/hoc-phi/cong-gia-lap?…` (không `//`).
 * Chuyển trang bằng script nên không vướng `form-action 'self'` của CSP (không nới CSP).
 */

const VNPAY_SANDBOX = ["https://sandbox.vnpayment.vn/paymentv2/vpcpay.html", "https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html"];
const FAKE_GATEWAY = "/sinh-vien/hoc-phi/cong-gia-lap?";

export function isAllowedPayUrl(url: string): boolean {
  if (url.startsWith(FAKE_GATEWAY)) return !url.includes("//") && !url.includes("\\");
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return VNPAY_SANDBOX.some(
    (base) =>
      parsed.protocol === "https:" &&
      parsed.username === "" &&
      parsed.password === "" &&
      parsed.port === "" &&
      `${parsed.origin}${parsed.pathname}` === base &&
      url.startsWith(`${base}?`),
  );
}
