// Kesehatan link (v1.7.6): cek apakah sebuah URL masih hidup.
//
// Aturan klasifikasi (keputusan user — situs ber-Cloudflare/bot-check
// seperti Komiku atau MangaDex dari jaringan tertentu bisa menjawab
// 403 padahal link-nya hidup, jadi 403 TIDAK boleh ditandai mati):
// - 'alive'   — jawaban akhir 2xx (redirect diikuti) / 3xx.
// - 'dead'    — kegagalan yang JELAS: HTTP 404/410, HTTP 5xx, DNS
//               gagal, koneksi ditolak, timeout. Ditandai di UI
//               sebagai "Link mati" + alasannya.
// - 'unknown' — tidak bisa dicek: HTTP 401/403/429 (kemungkinan
//               login/bot-check/rate-limit) atau status lain yang
//               tidak konklusif. UI: "Tidak bisa dicek".
//
// Cara cek: HEAD dulu (murah); server yang menolak HEAD (405/501)
// atau menjawab 403 ke HEAD diulang dengan GET, karena sebagian
// situs memblokir HEAD tapi melayani GET. GET tidak membaca body
// (langsung dibatalkan setelah header) supaya tetap murah.
export type LinkHealthStatus = 'alive' | 'dead' | 'unknown';

export interface LinkHealth {
  status: LinkHealthStatus;
  reason: string;
}

const LINK_HEALTH_TIMEOUT_MS = 8_000;
const LINK_HEALTH_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function classifyLinkStatus(httpStatus: number): LinkHealth {
  if (httpStatus >= 200 && httpStatus < 400) {
    return { status: 'alive', reason: `HTTP ${httpStatus}` };
  }
  if (httpStatus === 404 || httpStatus === 410) {
    return { status: 'dead', reason: `HTTP ${httpStatus}` };
  }
  if (httpStatus >= 500) {
    return { status: 'dead', reason: `HTTP ${httpStatus}` };
  }
  if (httpStatus === 401 || httpStatus === 403 || httpStatus === 429) {
    return {
      status: 'unknown',
      reason: `HTTP ${httpStatus} (mungkin login/bot-check, tidak bisa dicek)`,
    };
  }
  return { status: 'unknown', reason: `HTTP ${httpStatus} (tidak konklusif)` };
}

function errorReason(err: unknown): LinkHealth {
  // Undici membungkus error jaringan: err.message "fetch failed",
  // kode aslinya (ECONNREFUSED/ENOTFOUND/...) ada di rantai cause.
  const codes: string[] = [];
  const messages: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    messages.push(current.message);
    const code = (current as Error & { code?: string }).code;
    if (typeof code === 'string') codes.push(code);
    current = (current as Error & { cause?: unknown }).cause;
  }
  const message = messages.join(' ');
  if (
    message.includes('abort') ||
    message.includes('timeout') ||
    codes.includes('ABORT_ERR') ||
    codes.includes('UND_ERR_CONNECT_TIMEOUT') ||
    codes.includes('UND_ERR_HEADERS_TIMEOUT') ||
    codes.includes('UND_ERR_BODY_TIMEOUT')
  ) {
    return { status: 'dead', reason: 'timeout' };
  }
  if (
    codes.includes('ENOTFOUND') ||
    codes.includes('EAI_AGAIN') ||
    message.includes('ENOTFOUND') ||
    message.includes('EAI_AGAIN') ||
    message.includes('getaddrinfo')
  ) {
    return { status: 'dead', reason: 'DNS gagal' };
  }
  if (
    codes.includes('ECONNREFUSED') ||
    codes.includes('ECONNRESET') ||
    codes.includes('ETIMEDOUT') ||
    codes.includes('EHOSTUNREACH') ||
    codes.includes('ENETUNREACH')
  ) {
    return { status: 'dead', reason: `koneksi gagal (${codes[0]})` };
  }
  return {
    status: 'unknown',
    reason: `tidak bisa dicek (${err instanceof Error ? err.message : String(err)})`,
  };
}

async function requestStatus(
  url: string,
  method: 'HEAD' | 'GET',
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': LINK_HEALTH_USER_AGENT, Accept: '*/*' },
    });
    // Body tidak dibutuhkan; batalkan supaya koneksi tidak menggantung.
    try {
      await response.body?.cancel();
    } catch {
      // best-effort
    }
    return response.status;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkLinkHealth(
  url: string,
  fetchImpl: typeof fetch = globalThis.fetch,
  timeoutMs: number = LINK_HEALTH_TIMEOUT_MS,
): Promise<LinkHealth> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { status: 'dead', reason: 'URL tidak valid' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { status: 'unknown', reason: `skema ${parsed.protocol} tidak bisa dicek` };
  }
  let headStatus: number | null = null;
  let headError: unknown = null;
  try {
    headStatus = await requestStatus(url, 'HEAD', fetchImpl, timeoutMs);
  } catch (err) {
    headError = err;
  }
  // HEAD tidak didukung / diblokir bot-check -> coba GET (sebagian
  // situs memblokir HEAD tapi melayani GET, dan sebaliknya).
  if (headStatus === null || headStatus === 405 || headStatus === 501 || headStatus === 403) {
    try {
      const getStatus = await requestStatus(url, 'GET', fetchImpl, timeoutMs);
      return classifyLinkStatus(getStatus);
    } catch (err) {
      // GET juga gagal: kalau HEAD tadi memberi status HTTP yang
      // jelas (mis. 403), status itu lebih informatif dari error GET.
      if (headStatus !== null) return classifyLinkStatus(headStatus);
      return errorReason(headError ?? err);
    }
  }
  return classifyLinkStatus(headStatus);
}

/** Cek banyak URL sekaligus dengan batas konkurensi. */
export async function checkLinksHealth(
  urls: string[],
  fetchImpl: typeof fetch = globalThis.fetch,
  options: { concurrency?: number; timeoutMs?: number } = {},
): Promise<Map<string, LinkHealth>> {
  const concurrency = Math.max(1, options.concurrency ?? 5);
  const unique = [...new Set(urls)];
  const results = new Map<string, LinkHealth>();
  let index = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const current = unique[index];
      index += 1;
      if (current === undefined) return;
      results.set(current, await checkLinkHealth(current, fetchImpl, options.timeoutMs));
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, () => worker()));
  return results;
}
