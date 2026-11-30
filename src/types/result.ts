/**
 * Kết quả chuẩn của mọi service / Server Action (CLAUDE.md mục 5):
 * không ném lỗi thô ra UI — trả `{ ok: false, error }` với câu tiếng Việt dễ hiểu.
 */
export type ServiceResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

export const ok = <T>(data: T): ServiceResult<T> => ({ ok: true, data });

export const fail = (error: string, code?: string): { ok: false; error: string; code?: string } => ({
  ok: false,
  error,
  code,
});
