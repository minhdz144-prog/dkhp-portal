import type { Role } from "@/lib/roles";
import { GUIDE_CONTENT, type GuideContent } from "./content";
import type { GuideMedia } from "./player";
import timeline from "./timeline.json";

/**
 * HƯỚNG DẪN SỬ DỤNG = nội dung chữ (`content.ts`) + số liệu video do máy sinh (`timeline.json`, `npm run guide:record`).
 * Chức năng chưa có video (chưa quay) vẫn hiện chữ + danh sách bước (`media.may` = null).
 */

type TimelineEntry = Omit<GuideMedia, "file">;
type Timeline = Record<string, Partial<Record<"may" | "dt", TimelineEntry>>>;

export type GuideFeature = GuideContent & { media: { may: GuideMedia | null; dt: GuideMedia | null } };

const TIMELINE = timeline as Timeline;

function mediaOf(id: string, device: "may" | "dt"): GuideMedia | null {
  const entry = TIMELINE[id]?.[device];
  return entry ? { ...entry, file: `${id}-${device}` } : null;
}

export const GUIDES: GuideFeature[] = GUIDE_CONTENT.map((c) => ({
  ...c,
  media: { may: mediaOf(c.id, "may"), dt: c.mobile ? mediaOf(c.id, "dt") : null },
}));

export function guidesByRole(role: Role): GuideFeature[] {
  return GUIDES.filter((g) => g.role === role);
}

export { GUIDE_CONTENT, ROLE_SECTIONS } from "./content";
export type { GuideContent, GuideStep } from "./content";
export type { GuideChapter, GuideMedia } from "./player";
