// След падения: последние обращения к продукту и его журнал за это время. Без следа красный итог не отнести ни к продукту,
// ни к стенду, и каждое падение приходится расследовать заново.
const LINES = 12;
const WIDTH = 260;

const journal = async ({ product, ctx }) => String((await product.journal?.read(ctx.world)) ?? "");

// Где журнал кончался к началу теста (from) и к началу текущего шага (since).
export async function mark(env) {
  if (!env.product.journal && !env.product.outage) return;
  env.since = (await journal(env)).length;
  env.from ??= env.since;
}

export async function follow(env) {
  const { product, ctx } = env;
  const trail = { calls: ctx.log.slice(-LINES).map((one) => hidden(one.said)) };
  try {
    const text = await journal(env);
    const about = product.journal?.about ?? (() => true);
    const lines = text.slice(env.since).split(/\r?\n/u).filter((line) => line.trim() && about(line, ctx)).slice(-LINES);
    return { ...trail, journal: lines.map((line) => hidden(line).slice(0, WIDTH)), outage: await product.outage?.(ctx.world, text.slice(env.from)) };
  } catch (error) {
    // След не должен прятать саму причину падения.
    return { ...trail, journal: [`журнал не прочитан: ${error.message}`] };
  }
}

// Журнал попадает в отчёт CI, поэтому ключи из окружения из него убираем.
function hidden(text) {
  for (const [name, value] of Object.entries(process.env)) if (value.length >= 8 && /KEY|TOKEN|SECRET|PASSWORD/iu.test(name)) text = text.replaceAll(value, `<${name}>`);
  return text;
}
