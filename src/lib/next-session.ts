/** Một buổi trong thời khóa biểu: thứ 2…7, Chủ nhật = 8 (như `dayLabel`); `weeks` = các tuần học của lớp. */
export type SessionSlot = { dayOfWeek: number; startPeriod: number; weeks: number[] };

const inWeek = (weeks: number[], week: number | null) => week === null || weeks.includes(week);
const earliest = <T extends SessionSlot>(list: T[]): T | undefined =>
  list.sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startPeriod - b.startPeriod)[0];

/**
 * Buổi kế tiếp SAU hôm nay cho ô "Hôm nay" (T5.06; sửa 16/11): ưu tiên các ngày còn lại của tuần học hiện tại; hết buổi
 * (Chủ nhật, Thứ 7…) thì lấy buổi sớm nhất của TUẦN SAU theo đúng danh sách tuần học của lớp — trước đây chỉ tìm trong
 * cùng tuần nên Chủ nhật luôn trống. Tuần cuối học kỳ hết buổi → `null`.
 * Ngoài thời gian học kỳ (`currentWeek = null`) coi như lịch tuần mẫu (mọi lớp đều có), giữ đúng cách hiển thị cũ.
 */
export function nextSession<T extends SessionSlot>(
  items: readonly T[],
  today: number,
  currentWeek: number | null,
): { item: T; nextWeek: boolean } | null {
  const thisWeek = earliest(items.filter((i) => i.dayOfWeek > today && inWeek(i.weeks, currentWeek)));
  if (thisWeek) return { item: thisWeek, nextWeek: false };
  const following = earliest(items.filter((i) => inWeek(i.weeks, currentWeek === null ? null : currentWeek + 1)));
  return following ? { item: following, nextWeek: true } : null;
}

/**
 * Các buổi của HÔM NAY trong tuần học hiện tại (ngoài học kỳ: mọi buổi đúng thứ), sắp theo tiết — ô "Hôm nay" và số liệu
 * "Hôm nay" ở dải chào Tổng quan GV (v4, Gđ 15) dùng CHUNG hàm này nên 2 nơi luôn khớp.
 */
export function todaySessions<T extends SessionSlot>(items: readonly T[], today: number, currentWeek: number | null): T[] {
  return items.filter((i) => i.dayOfWeek === today && inWeek(i.weeks, currentWeek)).sort((a, b) => a.startPeriod - b.startPeriod);
}
