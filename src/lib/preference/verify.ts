import { beaconOf, commitmentOf, LABEL, receiptOf, seedOf, tokenOf } from "./canonical";

/**
 * SV TỰ KIỂM bốc thăm 6 bước (Gđ 12, claude-02 mục 9) — chạy hoàn toàn ở trình duyệt (`crypto.subtle`), không tải lên gì.
 * Dựa trên thứ SV GIỮ (tệp biên nhận tải lúc nộp): ① tệp tự nhất quán · ② biên nhận có trong danh sách đã chốt ·
 * ③ H(bí mật) = mã cam kết TRONG TỆP (server không đổi được bí mật sau này) · ④ H(danh sách) = dấu vân tay ·
 * ⑤ số ngẫu nhiên công cộng (đối chiếu trang drand) · ⑥ khóa, mã lượt = H(khóa, biên nhận), vị trí trong danh sách = lượt.
 * Không có tệp → dùng bản server (yếu hơn — ghi rõ). Giới hạn: không chống được người có quyền GHI thẳng DB.
 */

export type ReceiptFile = {
  version: string;
  periodId: string;
  periodName: string;
  commitmentSeen: string;
  nonce: string;
  wishCanonical: string;
  receipt: string;
  savedAt: string;
};

export type VerificationData = {
  periodId: string;
  algorithm: string;
  priority: "none" | "cohort";
  commitment: string;
  secret: string;
  receipts: string[];
  beacon: string;
  randomness: { mode: "drand" | "fake" | "off" | null; round: number | null; value: string; link: string | null };
  seed: string;
  tiers: { tier: number; tokens: string[] }[];
  me: { tier: number; token: string; position: number; receipt: string; nonce: string; commitmentSeen: string; wishCanonical: string };
  resultDigest: string | null;
};

export type Check = { id: 1 | 2 | 3 | 4 | 5 | 6; ok: boolean; label: string; detail: string };

const HEX64 = /^[0-9a-f]{64}$/;
const FIELDS = ["version", "periodId", "periodName", "commitmentSeen", "nonce", "wishCanonical", "receipt", "savedAt"] as const;

/** Tệp biên nhận (JSON) SV tải về lúc lưu — tạo ở trình duyệt từ phản hồi của server, KHÔNG lưu vào trình duyệt. */
export function receiptFileOf(input: Omit<ReceiptFile, "version">): ReceiptFile {
  return { version: LABEL, ...input };
}

export function parseReceiptFile(text: string): ReceiptFile | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "Tệp không phải JSON hợp lệ." };
  }
  if (!data || typeof data !== "object") return { error: "Tệp không đúng định dạng biên nhận." };
  const obj = data as Record<string, unknown>;
  for (const f of FIELDS) if (typeof obj[f] !== "string") return { error: `Tệp thiếu trường "${f}".` };
  if (obj.version !== LABEL) return { error: `Phiên bản tệp "${String(obj.version)}" không đúng (cần ${LABEL}).` };
  return Object.fromEntries(FIELDS.map((f) => [f, obj[f] as string])) as ReceiptFile;
}

export async function verifyLottery(data: VerificationData, file: ReceiptFile | null): Promise<{ source: "file" | "server"; checks: Check[] }> {
  const src = file
    ? { periodId: file.periodId, nonce: file.nonce, commitmentSeen: file.commitmentSeen, wish: file.wishCanonical, receipt: file.receipt }
    : { periodId: data.periodId, nonce: data.me.nonce, commitmentSeen: data.me.commitmentSeen, wish: data.me.wishCanonical, receipt: data.me.receipt };
  const checks: Check[] = [];

  const recomputed = await receiptOf(src.nonce, src.periodId, src.commitmentSeen, src.wish);
  const samePeriod = src.periodId === data.periodId;
  checks.push({
    id: 1,
    ok: samePeriod && recomputed === src.receipt,
    label: file ? "Tệp biên nhận tự nhất quán" : "Biên nhận khớp nguyện vọng (bản trên máy chủ)",
    detail: !samePeriod
      ? "Tệp này của đợt khác."
      : recomputed === src.receipt
        ? "Tính lại H(nonce, đợt, mã cam kết, nguyện vọng) ra đúng biên nhận."
        : "Tính lại KHÔNG ra biên nhận — tệp/nguyện vọng đã bị sửa.",
  });

  const listed = data.receipts.includes(src.receipt);
  checks.push({
    id: 2,
    ok: listed,
    label: "Biên nhận của bạn có trong danh sách đã chốt",
    detail: listed ? `Có trong ${data.receipts.length} biên nhận đã chốt.` : "KHÔNG có trong danh sách đã chốt.",
  });

  const commit = await commitmentOf(data.secret);
  checks.push({
    id: 3,
    ok: commit === src.commitmentSeen,
    label: file ? "Bí mật bốc thăm khớp mã cam kết bạn thấy lúc nộp" : "Bí mật bốc thăm khớp mã cam kết",
    detail:
      commit === src.commitmentSeen
        ? "H(bí mật) = mã cam kết công bố lúc tạo đợt — bí mật không bị đổi sau khi biết nguyện vọng."
        : "H(bí mật) KHÁC mã cam kết — bí mật đã bị thay.",
  });

  const beacon = await beaconOf(data.receipts);
  checks.push({
    id: 4,
    ok: beacon === data.beacon,
    label: "Dấu vân tay danh sách khớp",
    detail: beacon === data.beacon ? "H(danh sách biên nhận đã chốt) = dấu vân tay công bố lúc chốt." : "Dấu vân tay KHÔNG khớp danh sách.",
  });

  const r = data.randomness;
  const rOk = r.mode === "off" ? r.value === "" : HEX64.test(r.value);
  checks.push({
    id: 5,
    ok: rOk,
    label: "Số ngẫu nhiên công cộng",
    detail:
      r.mode === "drand"
        ? `drand vòng ${r.round}: ${r.value.slice(0, 16)}… — đối chiếu trên trang drand (không kiểm chữ ký BLS ở đây).`
        : r.mode === "off"
          ? "Đợt này KHÔNG dùng số ngẫu nhiên công cộng — đảm bảo yếu hơn (chỉ dựa vào mã cam kết)."
          : "Số ngẫu nhiên giả của môi trường thử.",
  });

  const seed = await seedOf(data.secret, data.beacon, r.value);
  const token = await tokenOf(seed, src.receipt);
  const order = data.tiers.flatMap((t) => t.tokens);
  const sortedTiers =
    data.tiers.every((t, i) => i === 0 || data.tiers[i - 1].tier < t.tier) &&
    data.tiers.every((t) => t.tokens.every((x, i) => i === 0 || t.tokens[i - 1] < x));
  const position = order.indexOf(token) + 1;
  const ok6 = seed === data.seed && token === data.me.token && sortedTiers && position === data.me.position;
  checks.push({
    id: 6,
    ok: ok6,
    label: "Khóa bốc thăm, mã lượt và lượt của bạn",
    detail: ok6
      ? `Khóa = H(bí mật, dấu vân tay, số công cộng); mã lượt = H(khóa, biên nhận); đứng thứ ${position}/${order.length} khi sắp theo (nhóm, mã lượt).`
      : seed !== data.seed
        ? "Khóa bốc thăm KHÔNG khớp công thức."
        : token !== data.me.token
          ? "Mã lượt KHÔNG khớp H(khóa, biên nhận)."
          : !sortedTiers
            ? "Danh sách mã lượt không sắp đúng thứ tự."
            : `Vị trí tính lại (${position}) khác lượt công bố (${data.me.position}).`,
  });
  return { source: file ? "file" : "server", checks };
}
