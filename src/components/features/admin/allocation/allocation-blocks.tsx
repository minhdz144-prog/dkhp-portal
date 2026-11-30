import { CircleAlert, CircleCheck, Download } from "lucide-react";
import { Pagination } from "@/components/features/admin/data-table/pagination";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTimeVN } from "@/lib/datetime";
import { listAllocationResults, type DemandRow, type RunSummary } from "@/server/services/allocation.service";
import type { AllocationResultsQuery } from "@/validations/preference-period";

/** Các khối CHỈ ĐỌC của trang chi tiết đợt nguyện vọng (Server Component). Bảng từng SV CHỈ khi lần chạy đã ghi xong/dừng. */

const at = (iso: string) => formatDateTimeVN(new Date(iso));

export const RUN_STATUS_LABEL: Record<string, string> = {
  frozen: "Đã chốt",
  computing: "Đang phân bổ",
  computed: "Đã phân bổ",
  applying: "Đang ghi",
  applied: "Đã xong",
  stopped: "Đã dừng",
  undoing: "Đang hoàn tác",
  undone: "Đã hoàn tác",
};

const REASON_LABEL: Record<string, string> = {
  CLASS_FULL: "Hết chỗ",
  SCHEDULE_CONFLICT: "Trùng lịch",
  CREDIT_LIMIT_EXCEEDED: "Vượt tín chỉ",
  PREREQUISITE_NOT_MET: "Thiếu tiên quyết",
  CLASS_NOT_AVAILABLE: "Không có lớp chấp nhận",
  DUPLICATE_COURSE: "Đã có lớp",
  SEARCH_LIMIT: "Giới hạn tìm kiếm",
};

const tierText = (tier: string | number) => (Number(tier) === 0 ? "Cả đợt" : `Khóa ${tier}`);

/** Đã chốt: người tham gia theo nhóm, dấu vân tay, vòng số ngẫu nhiên công cộng. */
export function RunOverview({ run }: { run: RunSummary }) {
  const r = run.randomness;
  return (
    <section aria-labelledby="lan-chay" className="space-y-2 rounded-2xl border bg-surface p-4">
      <h2 id="lan-chay" className="text-base font-semibold">
        Danh sách đã chốt · {RUN_STATUS_LABEL[run.status] ?? run.status}
      </h2>
      <p className="text-sm">
        Chốt lúc {at(run.frozenAt)} · {run.participants} người (
        {Object.entries(run.tierCounts)
          .map(([t, n]) => `${tierText(t)}: ${n}`)
          .join(" · ")}
        )
      </p>
      <p className="text-sm">
        Dấu vân tay{" "}
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs" title={run.beacon ?? ""}>
          {(run.beacon ?? "").slice(0, 16)}…
        </code>
      </p>
      <p className="text-sm">
        {r.mode === "drand" && r.round
          ? `Số ngẫu nhiên công cộng: drand vòng ${r.round}${r.roundTime ? ` (≈ ${at(r.roundTime)})` : ""}`
          : r.mode === "fake"
            ? "Số ngẫu nhiên công cộng: giá trị của môi trường thử nghiệm"
            : "Không dùng số ngẫu nhiên công cộng — đảm bảo yếu hơn (chỉ dựa vào mã cam kết)"}
      </p>
    </section>
  );
}

/** Nhu cầu: học phần trong nguyện vọng — số SV muốn, chỗ còn, chênh (chưa phân bổ). */
export function DemandTable({ rows }: { rows: DemandRow[] }) {
  return (
    <section aria-labelledby="nhu-cau" className="space-y-2">
      <h2 id="nhu-cau" className="text-base font-semibold">
        Nhu cầu theo học phần
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có nguyện vọng nào.</p>
      ) : (
        <div className="overflow-hidden rounded-2xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Học phần</TableHead>
                <TableHead className="text-right">SV muốn</TableHead>
                <TableHead className="text-right">Lớp mở</TableHead>
                <TableHead className="text-right">Chỗ còn</TableHead>
                <TableHead className="text-right">Chênh</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((d) => (
                <TableRow key={d.courseId}>
                  <TableCell className="whitespace-normal">
                    <span className="font-mono text-xs">{d.code}</span> {d.name}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{d.wanted}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.sections}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.seats}</TableCell>
                  <TableCell className={`text-right tabular-nums ${d.gap > 0 ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
                    {d.gap > 0 ? `thiếu ${d.gap}` : "đủ"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

/** Thống kê khi đã xong/dừng — chỉ số tổng hợp của lần phân bổ. */
export function RunStats({ run }: { run: RunSummary }) {
  const s = run.stats;
  if (!s) return null;
  const missing = Object.values(s.unassignedByCode).reduce((a, b) => a + b, 0);
  const wanted = s.picks + missing;
  const pct = wanted ? Math.round((s.picks / wanted) * 100) : 0;
  return (
    <section aria-labelledby="thong-ke" className="space-y-2">
      <h2 id="thong-ke" className="text-base font-semibold">
        Thống kê phân bổ
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Sinh viên tham gia", String(s.participants)],
          ["Học phần được chia", `${s.picks}/${wanted} (${pct}%)`],
          ["Có phương án hòa", String(s.studentsWithTies)],
          ["Bị cắt tìm kiếm", String(s.truncated)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-2xl border bg-surface p-3">
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="text-lg font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {missing > 0 && (
        <p className="text-sm text-muted-foreground">
          Lý do không nhận:{" "}
          {Object.entries(s.unassignedByCode)
            .sort((a, b) => b[1] - a[1])
            .map(([code, n]) => `${REASON_LABEL[code] ?? code} ${n}`)
            .join(" · ")}
        </p>
      )}
      {run.resultDigest && (
        <p className="text-xs text-muted-foreground">
          Mã kết quả{" "}
          <code className="font-mono" title={run.resultDigest}>
            {run.resultDigest.slice(0, 16)}…
          </code>
        </p>
      )}
    </section>
  );
}

const APPLY_TEXT: Record<string, string> = { applied: "Đã ghi", pending: "Chưa ghi", stopped: "Đã dừng" };

/** Bảng kết quả từng SV (chỉ khi đã xong/dừng) + tìm mã SV + lọc + CSV. */
export async function ResultsTable({ periodId, runId, query }: { periodId: string; runId: string; query: AllocationResultsQuery }) {
  const data = await listAllocationResults(runId, { page: query.page, pageSize: 50, q: query.q, outcome: query.outcome });
  if (!data) return null;
  const keep: Record<string, string> = {};
  if (query.q) keep.q = query.q;
  if (query.outcome) keep.outcome = query.outcome;
  return (
    <section aria-labelledby="ket-qua-tung-sv" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="ket-qua-tung-sv" className="text-base font-semibold">
          Kết quả từng sinh viên
        </h2>
        <Button variant="outline" size="sm" render={<a href={`/quan-tri/dot-nguyen-vong/${periodId}/ket-qua.csv`} download />}>
          <Download aria-hidden="true" /> Tải CSV
        </Button>
      </div>
      <form method="get" className="flex flex-wrap items-end gap-2" role="search" aria-label="Lọc kết quả">
        <label className="text-sm">
          <span className="block text-xs text-muted-foreground">Mã sinh viên</span>
          <input name="q" defaultValue={query.q} inputMode="numeric" pattern="\d*" className="h-9 rounded-lg border bg-background px-2 text-sm" />
        </label>
        <label className="text-sm">
          <span className="block text-xs text-muted-foreground">Lọc</span>
          <select name="outcome" defaultValue={query.outcome} className="h-9 rounded-lg border bg-background px-2 text-sm">
            <option value="">Tất cả</option>
            <option value="failed">Có lớp không ghi được</option>
            <option value="none">Không nhận học phần nào</option>
          </select>
        </label>
        <Button type="submit" variant="outline" size="sm">
          Lọc
        </Button>
      </form>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16 text-right">Lượt</TableHead>
              <TableHead>Sinh viên</TableHead>
              <TableHead>Nhóm</TableHead>
              <TableHead>Nhận</TableHead>
              <TableHead>Không nhận</TableHead>
              <TableHead>Ghi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((r) => (
              <TableRow key={r.position}>
                <TableCell className="text-right tabular-nums">{r.position}</TableCell>
                <TableCell className="whitespace-normal">
                  <span className="font-mono text-xs">{r.studentCode}</span> {r.fullName}
                </TableCell>
                <TableCell>{tierText(r.tier)}</TableCell>
                <TableCell className="whitespace-normal text-sm">
                  {r.picks.length === 0
                    ? "—"
                    : r.picks.map((p) => (
                        <span key={p.sectionCode} className="mr-2 inline-flex items-center gap-1">
                          {p.outcome === "failed" ? (
                            <CircleAlert className="size-3.5 text-warning" aria-label={`Không ghi được: ${p.message ?? ""}`} />
                          ) : (
                            <CircleCheck className="size-3.5 text-success" aria-hidden="true" />
                          )}
                          <span className="font-mono text-xs">{p.sectionCode}</span>
                        </span>
                      ))}
                </TableCell>
                <TableCell className="whitespace-normal text-sm text-muted-foreground">
                  {r.unassigned.map((u) => `${u.courseCode}: ${REASON_LABEL[u.code] ?? u.code}`).join(" · ") || "—"}
                </TableCell>
                <TableCell>{APPLY_TEXT[r.applyStatus ?? ""] ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} pageSize={data.pageSize} params={keep} />
    </section>
  );
}
