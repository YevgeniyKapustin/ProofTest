// То, чем описание продукта пользуется во время теста: обращения к продукту, чтения, ожидание, итоги.
import { randomBytes } from "node:crypto";

export class Verdict extends Error {
  constructor(verdict, message) {
    super(message);
    this.verdict = verdict;
  }
}
// Участник из теста подписан своим именем в given. У служебного (стендового) входа подписи нет: берём его name.
export const who = (actor) => actor.label ?? actor.name ?? "служебный вход";
export const stop = (verdict, message) => { throw new Verdict(verdict, message); };
// absent - не дождались того, что должно было появиться. Такое бывает и от сбоя стенда, а лишнее, что продукт показал, - нет.
export const red = (message, { absent = false } = {}) => { throw Object.assign(new Verdict("упало", message), { absent }); };

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const ok = (status) => status >= 200 && status < 300;
const NETWORK = new Set(["TimeoutError", "AbortError"]);

// Независимые чтения идут разом. Ждём все, чтобы уборка не началась при незавершённых запросах.
export async function together(list, read) {
  const settled = await Promise.allSettled([...list].map(read));
  const failed = settled.find((one) => one.status === "rejected");
  if (failed) throw failed.reason;
  return settled.map((one) => one.value);
}

export function createContext(product, world) {
  const items = new Map();
  const log = [];
  const ctx = {
    world, items, log, evidence: [], undo: [], expected: null,
    // Случайное имя: данные теста не путаются ни с чужими, ни с прошлым прогоном.
    unique: (prefix = "") => `${prefix}${randomBytes(6).toString("hex")}`,
    fill: (text) => text.replace(/\{(\w+)\.(\w+)\}/gu, (_, name, field) => items.get(name)[field]),
    fail: (message) => red(message, { absent: true }),
    unsure: (message) => stop("не проверено", message),
    stand: (message) => stop("стенд", message),
    cleanup: (undo) => ctx.undo.push(undo),
    code: (response) => product.refusal?.(response) ?? null,
    call: (actor, [method, path, body]) => call(product, ctx, actor, { method, path, body }),
    must: async (actor, request, status) => {
      const response = await ctx.call(actor, request);
      if (status ? response.status !== status : !ok(response.status)) red(`${who(actor)}: ${answered(ctx, request, response)}, ожидался ${status ?? "успех"}`, { absent: true });
      return response.body;
    },
    until: async (ready, late, waitMs = product.timing.seenMs) => {
      const deadline = Date.now() + waitMs;
      while (!(await ready())) {
        if (Date.now() > deadline) return late();
        await sleep(product.timing.pollMs);
      }
      return null;
    },
    // Ждёт, пока read() не перестанет меняться на ms миллисекунд: когда заранее неизвестно, сколько частей придёт.
    still: async (read, ms) => {
      let last = JSON.stringify(await read());
      for (let since = Date.now(); Date.now() - since < ms;) {
        await sleep(Math.min(ms, product.timing.pollMs));
        const now = JSON.stringify(await read());
        if (now !== last) since = Date.now();
        last = now;
      }
    },
    // Чтения одного момента: одно и то же место для одного человека спрашиваем один раз.
    moment: () => {
      const memo = new Map();
      return { ...ctx, read: (actor, path, closed) => {
        const key = `${who(actor)} ${path}`;
        if (!memo.has(key)) memo.set(key, ctx.call(actor, ["GET", path]));
        return memo.get(key).then((response) => opened(product, ctx, actor, path, closed, response));
      } };
    },
    read: (actor, path, closed) => ctx.moment().read(actor, path, closed),
  };
  return ctx;
}

const answered = (ctx, [method, path], response) => `${method} ${path.split("?")[0]} ответил ${response.status} ${ctx.code(response) ?? ""}`.trim();

async function call(product, ctx, actor, request) {
  const what = `${request.method} ${request.path.split("?")[0]}`;
  const said = `${who(actor)}: ${what}`;
  let response;
  try {
    response = await product.request(actor, request, ctx.world);
  } catch (error) {
    ctx.log.push({ what, text: "", said: `${said} → ${error.cause?.code ?? error.message}` });
    if (error.cause?.code || NETWORK.has(error.name)) stop("стенд", `${what}: нет ответа (${error.cause?.code ?? error.name})`);
    throw error;
  }
  response.text ??= JSON.stringify(response.body ?? null);
  ctx.log.push({ what, text: response.text, said: `${said} → ${response.status} ${ctx.code(response) ?? ""}`.trim() });
  blame(product, ctx, what, response);
  const broken = product.shape?.(request, response);
  // Ответ не той формы - поломка продукта, когда бы она ни встретилась, даже при подготовке данных.
  if (broken) throw Object.assign(new Verdict("упало", `${what}: ${broken}`), { certain: true });
  return response;
}

// Лимит, недоступный стенд и сбой сервера - не ответ продукта по контракту. Если именно этот отказ и проверяют, не вмешиваемся.
function blame(product, ctx, what, response) {
  if (ctx.expected && ctx.code(response) === ctx.expected) return;
  const verdict = product.blame?.(response) ?? usual(response.status);
  if (verdict) stop(verdict, `${what} ответил ${response.status} ${ctx.code(response) ?? ""}`.trim());
}
const usual = (status) => (status === 429 ? "лимит" : [502, 503, 504].includes(status) ? "стенд" : status >= 500 ? "упало" : null);

// Чтение закрытого места: данные или честный отказ. Любой другой ответ - поломка, а не «не видно».
function opened(product, ctx, actor, path, closed, response) {
  if (ok(response.status)) return response.body;
  if (closed && [closed].flat().includes(ctx.code(response))) {
    refusalForm(product, ctx, actor, ["GET", path], response, `${who(actor)} читает ${path.split("?")[0]}`);
    return null;
  }
  return red(`${who(actor)}: ${answered(ctx, ["GET", path], response)}, ожидался успех`);
}

// Значение целиком, а не кусок другого: номер 5 не виден в числе 15.
const named = (text, value) => new RegExp(`(?<![\\p{L}\\p{N}])${RegExp.escape?.(String(value)) ?? String(value).replace(/[$()*+.?[\\\]^{|}]/gu, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(text);

// В отказе не должно быть чужих данных: ни id, которого человек не называл сам, ни полей, закрытых описанием продукта.
export function refusalForm(product, ctx, actor, request, response, at) {
  const said = JSON.stringify(request);
  for (const item of ctx.items.values()) {
    if (item === actor) continue;
    const closed = (product.kinds[item.kind].private ?? []).map((field) => item[field]);
    for (const value of [item.id, ...closed]) if (value && !named(said, value) && named(response.text, value)) red(`${at}: в отказе видны данные «${item.label}»`);
  }
  const broken = product.refusalShape?.(response);
  if (broken) red(`${at}: ${broken}`);
}
