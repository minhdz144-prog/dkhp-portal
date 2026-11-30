import { z } from "zod";
import { objectIdSchema } from "./common";

/** Đánh dấu đã đọc: danh sách id (tối đa 100) — rỗng = tất cả thông báo của chính mình. */
export const markNotificationsReadSchema = z.object({ ids: z.array(objectIdSchema).max(100).default([]) });
