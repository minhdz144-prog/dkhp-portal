import { apiGet, apiGetOrNull, apiSend, seg } from "@/lib/api/server";
import type { ApplyProgress } from "@/lib/preference/apply-loop";
import type { Paginated } from "@/server/services/course.service";
import type { RunStatus } from "@/server/services/preference.service";
import type { ServiceResult } from "@/types/result";
import type { PreferencePeriodInput } from "@/validations/preference-period";

/**
 * ĐỢT NGUYỆN VỌNG + LẦN PHÂN BỔ phía Phòng Đào tạo (Gđ 12) — facade gọi `/admin/preference-periods*` và `/admin/allocation-runs*`
 * (`backend/app/services/{preference_period_service,allocation_service}.py`). Trước khi ghi xong: CHỈ số tổng hợp (không dữ liệu
 * từng SV); bảng từng SV + kiểm toán khi đã xong/dừng. Mọi lệnh ghi do backend kiểm trạng thái (CAS) — gọi 2 lần không hỏng.
 */

export type AllocationStats = {
  participants: number;
  picks: number;
  unassignedByCode: Record<string, number>;
  truncated: number;
  studentsWithTies: number;
  tieUnknown: number;
  explored: number;
};

export type RunSummary = {
  id: string;
  status: RunStatus;
  frozenAt: string;
  participants: number;
  /** số người theo nhóm ưu tiên (khóa; "0" = cả đợt 1 nhóm) */
  tierCounts: Record<string, number>;
  beacon: string | null;
  randomness: { mode: "drand" | "fake" | "off" | null; round: number | null; roundTime: string | null; value: string | null };
  stats: AllocationStats | null;
  resultDigest: string | null;
  heldSeats: number;
  progress: { applied: number; total: number };
  computedAt: string | null;
  appliedAt: string | null;
  note: string | null;
};

export type AdminPreferencePeriod = {
  id: string;
  semesterId: string;
  name: string;
  openAt: string;
  closeAt: string;
  targetCohorts: number[];
  targetMajorIds: string[];
  priority: "none" | "cohort";
  maxCourses: number;
  commitment: string;
  status: "upcoming" | "open" | "closed";
  runId: string | null;
};

export type PreferencePeriodRow = AdminPreferencePeriod & { semesterCode: string; wishCount: number; run: RunSummary | null };

export type DemandRow = { courseId: string; code: string; name: string; credits: number; wanted: number; sections: number; seats: number; gap: number };

export type PreferencePeriodDetail = AdminPreferencePeriod & {
  semester: { code: string; name: string } | null;
  wishCount: number;
  demand: DemandRow[];
  /** đợt trực tiếp trùng đối tượng đang chặn chốt/phân bổ (thế giới đóng) */
  overlap: { id: string; name: string; message: string } | null;
  run: RunSummary | null;
};

export type Spread = { avg: number; min: number; max: number };

export type DryRunReport = {
  requested: number;
  runs: number;
  participants: number;
  courses: { courseId: string; code: string; name: string; wanted: number; seats: number; received: Spread; unassigned: Record<string, Spread> }[];
  sections: { sectionId: string; code: string; seats: number; filled: Spread }[];
  truncated: Spread;
};

export type FreezeResult = {
  runId: string;
  participants: number;
  dropped: number;
  beacon: string;
  randomness: { mode: "drand" | "fake" | "off"; round: number | null; roundTime: string | null };
};

export type ComputeResult = { stats: AllocationStats; resultDigest: string; heldSeats: number };

export type AuditReport = { runStatus: RunStatus; checks: { id: number; ok: boolean; label: string; detail: string; items: unknown[] }[] };

export type AllocationResultRow = {
  position: number;
  studentCode: string;
  fullName: string;
  tier: number;
  wanted: number;
  picks: { courseCode: string; sectionCode: string; outcome: string | null; message: string | null }[];
  unassigned: { courseCode: string; courseId: string; code: string; message: string }[];
  applyStatus: string | null;
};

const PERIODS = "/admin/preference-periods";
const RUNS = "/admin/allocation-runs";

export async function listPreferencePeriods(): Promise<PreferencePeriodRow[]> {
  return apiGet<PreferencePeriodRow[]>(PERIODS);
}

export async function getPreferencePeriodDetail(id: string): Promise<PreferencePeriodDetail | null> {
  return apiGetOrNull<PreferencePeriodDetail>(`${PERIODS}/${seg(id)}`);
}

export async function savePreferencePeriod(id: string | null, input: PreferencePeriodInput): Promise<ServiceResult<{ id: string }>> {
  return id ? apiSend<{ id: string }>("PUT", `${PERIODS}/${seg(id)}`, input) : apiSend<{ id: string }>("POST", PERIODS, input);
}

export async function deletePreferencePeriod(id: string): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("DELETE", `${PERIODS}/${seg(id)}`);
}

export async function dryRun(periodId: string, runs: number): Promise<ServiceResult<DryRunReport>> {
  return apiSend<DryRunReport>("POST", `${PERIODS}/${seg(periodId)}/dry-run`, { runs });
}

export async function freezePeriod(periodId: string): Promise<ServiceResult<FreezeResult>> {
  return apiSend<FreezeResult>("POST", `${PERIODS}/${seg(periodId)}/freeze`);
}

export async function computeRun(runId: string): Promise<ServiceResult<ComputeResult>> {
  return apiSend<ComputeResult>("POST", `${RUNS}/${seg(runId)}/compute`);
}

export async function applyChunk(runId: string): Promise<ServiceResult<ApplyProgress>> {
  return apiSend<ApplyProgress>("POST", `${RUNS}/${seg(runId)}/apply`);
}

export async function stopRun(runId: string): Promise<ServiceResult<{ released: number }>> {
  return apiSend<{ released: number }>("POST", `${RUNS}/${seg(runId)}/stop`);
}

export async function auditRun(runId: string): Promise<ServiceResult<AuditReport>> {
  return apiSend<AuditReport>("POST", `${RUNS}/${seg(runId)}/audit`);
}

/** null = chưa có bảng (lần chạy chưa ghi xong/dừng — không lộ dữ liệu từng SV). */
export async function listAllocationResults(
  runId: string,
  query: { page: number; pageSize: number; q: string; outcome: "" | "failed" | "none" },
): Promise<Paginated<AllocationResultRow> | null> {
  return apiGetOrNull<Paginated<AllocationResultRow>>(`${RUNS}/${seg(runId)}/results`, { query });
}
