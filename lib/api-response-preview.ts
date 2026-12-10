export type ResponsePreview = { body: string; json: boolean; truncated: boolean; status?: number };

export const MAX_RESPONSE_PREVIEW_SIZE = 64 * 1024;

export function responsePreview(body: string, truncated = false): ResponsePreview {
  if (truncated || body.length > MAX_RESPONSE_PREVIEW_SIZE) {
    return { body: body.slice(0, MAX_RESPONSE_PREVIEW_SIZE), json: false, truncated: true };
  }
  try {
    const formatted = JSON.stringify(JSON.parse(body), null, 2);
    return { body: formatted.slice(0, MAX_RESPONSE_PREVIEW_SIZE), json: formatted.length <= MAX_RESPONSE_PREVIEW_SIZE, truncated: formatted.length > MAX_RESPONSE_PREVIEW_SIZE };
  } catch {
    return { body, json: false, truncated: false };
  }
}
