import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseReceiptFile, receiptFileOf, verifyLottery, type ReceiptFile, type VerificationData } from "@/lib/preference/verify";

type Vector = {
  periodId: string;
  secret: string;
  commitment: string;
  priority: "none" | "cohort";
  randomness: string;
  wishes: { cohort: number; nonce: string; wishCanonical: string; receipt: string }[];
  receipts: string[];
  beacon: string;
  seed: string;
  order: { position: number; receipt: string; tier: number; token: string }[];
};
const CASES = (JSON.parse(readFileSync("backend/tests/fixtures/allocation/lottery-vectors.json", "utf8")) as { cases: Vector[] }).cases;

/** Dữ liệu `GET /me/preferences/{id}/verification` dựng từ 1 bộ vector, "tôi" = nguyện vọng đầu tiên. */
function scene(c: Vector): { data: VerificationData; file: ReceiptFile } {
  const me = c.wishes[0];
  const mine = c.order.find((o) => o.receipt === me.receipt)!;
  const tiers: VerificationData["tiers"] = [];
  for (const o of c.order) {
    if (!tiers.length || tiers[tiers.length - 1].tier !== o.tier) tiers.push({ tier: o.tier, tokens: [] });
    tiers[tiers.length - 1].tokens.push(o.token);
  }
  const data: VerificationData = {
    periodId: c.periodId,
    algorithm: "NTT-NV/1",
    priority: c.priority,
    commitment: c.commitment,
    secret: c.secret,
    receipts: [...c.receipts],
    beacon: c.beacon,
    randomness: { mode: c.randomness ? "drand" : "off", round: c.randomness ? 1234 : null, value: c.randomness, link: null },
    seed: c.seed,
    tiers,
    me: { tier: mine.tier, token: mine.token, position: mine.position, receipt: me.receipt, nonce: me.nonce, commitmentSeen: c.commitment, wishCanonical: me.wishCanonical },
    resultDigest: null,
  };
  const file = receiptFileOf({
    periodId: c.periodId,
    periodName: "Đợt thử",
    commitmentSeen: c.commitment,
    nonce: me.nonce,
    wishCanonical: me.wishCanonical,
    receipt: me.receipt,
    savedAt: "10:00 25/11/2026",
  });
  return { data, file };
}

const okIds = async (data: VerificationData, file: ReceiptFile | null) =>
  (await verifyLottery(data, file)).checks.filter((c) => c.ok).map((c) => c.id);
const failIds = async (data: VerificationData, file: ReceiptFile | null) =>
  (await verifyLottery(data, file)).checks.filter((c) => !c.ok).map((c) => c.id);

describe("SV tự kiểm bốc thăm 6 bước", () => {
  it.each(CASES.map((c, i) => [i, c] as const))("vector %i: tệp biên nhận → 6 ✓; bản server → 6 ✓ (ghi rõ nguồn)", async (_i, c) => {
    const { data, file } = scene(c);
    const withFile = await verifyLottery(data, file);
    expect(withFile.source).toBe("file");
    expect(withFile.checks.map((x) => x.ok)).toEqual([true, true, true, true, true, true]);
    const server = await verifyLottery(data, null);
    expect(server.source).toBe("server");
    expect(server.checks.every((x) => x.ok)).toBe(true);
  });

  it("sửa 1 chỗ → ĐÚNG bước kiểm đó ✗", async () => {
    const { data, file } = scene(CASES[0]);
    expect(await failIds(data, { ...file, wishCanonical: file.wishCanonical.replace("false", "true") })).toEqual([1]);
    expect(await failIds(data, { ...file, periodId: "0".repeat(24) })).toEqual([1]); // tệp của đợt khác
    expect(await failIds({ ...data, secret: "f".repeat(64) }, file)).toEqual(expect.arrayContaining([3, 6]));
    const forged = [...data.receipts];
    forged[forged.length - 1] = "0".repeat(64);
    expect(await failIds({ ...data, receipts: forged, beacon: data.beacon }, file)).toContain(4);
    expect(await failIds({ ...data, randomness: { ...data.randomness, value: "a".repeat(64) } }, file)).toEqual([6]);
    expect(await failIds({ ...data, me: { ...data.me, token: "b".repeat(64) } }, file)).toEqual([6]);
    expect(await failIds({ ...data, me: { ...data.me, position: data.me.position + 1 } }, file)).toEqual([6]);
    // server đổi bí mật SAU KHI biết nguyện vọng (cam kết mới khớp bí mật mới) → tệp của SV (cam kết CŨ) vẫn bắt được
    expect(await okIds({ ...data, secret: "c".repeat(64) }, null)).not.toContain(3);
  });

  it("đọc tệp biên nhận: đúng dạng / thiếu trường / sai phiên bản / không phải JSON", () => {
    const { file } = scene(CASES[1]);
    expect(parseReceiptFile(JSON.stringify(file))).toEqual(file);
    expect(parseReceiptFile(JSON.stringify({ ...file, nonce: undefined }))).toEqual({ error: 'Tệp thiếu trường "nonce".' });
    expect(parseReceiptFile(JSON.stringify({ ...file, version: "X/9" }))).toMatchObject({ error: expect.stringContaining("Phiên bản") });
    expect(parseReceiptFile("{không phải json")).toEqual({ error: "Tệp không phải JSON hợp lệ." });
  });
});
