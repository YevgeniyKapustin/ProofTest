// Обычный HTTP-клиент для описания продукта. headers(actor) отдаёт вход участника: токен, cookie.
// Путь дописывается к base, а не заменяет его: base «http://host/api/v1» и путь «/users» дают «http://host/api/v1/users».
const join = (base, path) => (/^[a-z][a-z\d+.-]*:\/\//iu.test(path) ? path : `${String(base).replace(/\/+$/u, "")}/${path.replace(/^\/+/u, "")}`);

export function httpRequest({ base, headers = () => ({}), timeoutMs = 30_000 }) {
  return async (actor, { method, path, body }, world) => {
    // Форму и готовую строку отправляем как есть, остальное - JSON.
    const ready = body instanceof FormData || body instanceof URLSearchParams || typeof body === "string";
    const response = await fetch(join(typeof base === "function" ? base(world) : base, path), {
      method,
      headers: { ...(body && !ready ? { "content-type": "application/json" } : {}), ...headers(actor, world) },
      body: body && !ready ? JSON.stringify(body) : body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: response.status, text, body: json, type: response.headers.get("content-type") };
  };
}
