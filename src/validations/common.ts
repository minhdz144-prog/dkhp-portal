import { z } from "zod";

/** ObjectId MongoDB dạng chuỗi 24 ký tự hex. Dùng chung cho mọi form/action có tham chiếu. */
export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Mã tham chiếu không hợp lệ.");
