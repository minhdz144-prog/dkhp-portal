/**
 * Bộ tải trang "lịch sự" cho script crawl:
 * - Tuần tự, giãn cách tối thiểu giữa 2 request mạng → không gây tải cho máy chủ của trường.
 * - Cache HTML trên đĩa (.cache/ntt/) → chạy lại script không gửi lại request đã có.
 * - Thử lại có giãn cách khi lỗi mạng/5xx; KHÔNG thử lại lỗi 4xx.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";

export type FetcherOptions = {
  userAgent: string;
  minIntervalMs: number;
  cacheDir: string;
  /** true → bỏ qua cache, luôn tải mới */
  refresh: boolean;
  timeoutMs?: number;
  retries?: number;
};

export class PoliteFetcher {
  private lastRequestAt = 0;
  private stats = { network: 0, cached: 0, failed: 0, bytes: 0 };

  constructor(private readonly options: FetcherOptions) {}

  getStats() {
    return { ...this.stats };
  }

  /** Đợi cho đủ khoảng giãn cách kể từ request mạng gần nhất. */
  private async throttle() {
    const wait = this.lastRequestAt + this.options.minIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastRequestAt = Date.now();
  }

  private async request(url: string): Promise<Response> {
    const retries = this.options.retries ?? 2;
    let lastError: unknown;

    for (let attempt = 0; attempt <= retries; attempt++) {
      await this.throttle();
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": this.options.userAgent, "Accept-Language": "vi" },
          redirect: "follow",
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 20_000),
        });
        this.stats.network++;
        if (res.ok) return res;
        // 4xx: lỗi phía yêu cầu (không tồn tại, cấm truy cập) → thử lại cũng vô ích
        if (res.status < 500) throw new HttpError(url, res.status);
        lastError = new HttpError(url, res.status);
      } catch (error) {
        if (error instanceof HttpError && error.status < 500) throw error;
        lastError = error;
      }
      if (attempt < retries) await sleep(3_000 * (attempt + 1));
    }
    throw lastError;
  }

  /** Tải HTML (có cache). Trả về cả URL cuối cùng sau chuyển hướng. */
  async getHtml(url: string): Promise<{ html: string; finalUrl: string }> {
    const file = path.join(this.options.cacheDir, `${hash(url)}.json`);

    if (!this.options.refresh && (await exists(file))) {
      this.stats.cached++;
      return JSON.parse(await readFile(file, "utf8")) as { html: string; finalUrl: string };
    }

    try {
      const res = await this.request(url);
      const html = await res.text();
      this.stats.bytes += html.length;
      const entry = { html, finalUrl: res.url || url };
      await mkdir(this.options.cacheDir, { recursive: true });
      await writeFile(file, JSON.stringify(entry), "utf8");
      return entry;
    } catch (error) {
      this.stats.failed++;
      throw error;
    }
  }

  /**
   * Tải file nhị phân (ảnh) về `dest`. Bỏ qua nếu file đã tồn tại.
   * @returns true nếu file có sẵn hoặc tải thành công.
   */
  async download(url: string, dest: string, maxBytes: number): Promise<boolean> {
    if (await exists(dest)) {
      this.stats.cached++;
      return true;
    }
    try {
      const res = await this.request(url);
      const type = res.headers.get("content-type") ?? "";
      if (!type.startsWith("image/")) return false;
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length > maxBytes) return false;
      this.stats.bytes += buffer.length;
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, buffer);
      return true;
    } catch {
      this.stats.failed++;
      return false;
    }
  }
}

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`HTTP ${status} khi tải ${url}`);
  }
}

function hash(value: string) {
  return createHash("sha1").update(value).digest("hex");
}

async function exists(file: string) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
