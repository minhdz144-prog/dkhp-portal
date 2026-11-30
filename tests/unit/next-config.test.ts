import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

describe("next.config", () => {
  // Mặc định bản dev in `ƒ changePasswordAction({"currentPassword":"…"})` ra cửa sổ lệnh: mật khẩu, email, ngày sinh
  // nằm rõ trong log (thấy khi thử mail thật 23/11). Bản build không in, nhưng demo chạy ở máy dev.
  it("bản dev không in tham số của Server Action", () => {
    expect(nextConfig.logging).toMatchObject({ serverFunctions: false });
  });

  it("không lộ X-Powered-By", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
