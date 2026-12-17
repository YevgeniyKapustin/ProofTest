// Обычный HTTP-клиент для описания продукта. headers(actor) отдаёт вход участника: токен, cookie.
export function httpRequest({ base, headers = () => ({}), timeoutMs = 30_000 }) {
  return async (actor, { method, path, body }, world) => {
    const form = body instanceof FormData;
    const response = await fetch(new URL(path, typeof base === "function" ? base(world) : base), {
      method,
      headers: { ...(body && !form ? { "content-type": "application/json" } : {}), ...headers(actor, world) },
      body: body && !form ? JSON.stringify(body) : body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: response.status, text, body: json, type: response.headers.get("content-type") };
  };
}
