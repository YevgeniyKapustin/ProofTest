// Исполнитель: один на все тесты. Здесь живут ожидания, проверка «раньше видел», сравнение до и после отказа,
// поиск утечек и уборка, поэтому автор теста не может о них забыть.
// Итоги: «прошло», «упало» и четыре, которые о продукте ничего не говорят: «не проверено» (до проверяемого не дошли),
// «не подготовлено» (не создались данные), «стенд» (не дал проверить), «лимит». Отдельно «отклонён»: тест слабый.
import { check } from "./check.mjs";
import { createContext, red, refusalForm, stop, together, Verdict } from "./context.mjs";
import { baseType, isVisible } from "./product.mjs";
import { follow, mark } from "./trail.mjs";

// skip - номера шагов, которые не выполнять (см. prove.mjs).
export async function run(source, product, { world, skip = new Set() } = {}) {
  const { errors, notes, test } = check(source, product);
  if (errors.length) return { verdict: "отклонён", reason: `${errors[0].at}: ${errors[0].problem}`, errors, notes, left: [], evidence: [] };
  const ctx = createContext(product, world);
  const env = { product, test, ctx, skip, ever: new Set(), refused: [], done: [], gaps: [], phase: "given" };
  let result;
  try {
    await mark(env);
    await prepare(env);
    env.phase = "when";
    for (const group of groups(test.when)) {
      await mark(env);
      await (group.length > 1 ? race(env, group) : act(env, group[0]));
      const { step, i } = group.at(-1);
      await always(env, title(step, i));
      // После последнего шага всё то же читает judge.
      if (i < test.when.length - 1) await observe(env);
    }
    await judge(env);
    await happened(env);
    result = env.gaps.length ? { verdict: "не проверено", reason: env.gaps.join("; ") } : { verdict: "прошло" };
  } catch (error) {
    result = await failure(env, error);
  }
  const left = await cleanup(env);
  if (left.length && result.verdict === "прошло") result = { verdict: "упало", reason: `уборка: ${left[0]}` };
  return masked(ctx, { row: test.row, ...result, notes, left, evidence: ctx.evidence });
}

async function failure(env, error) {
  const { outage, ...trail } = await follow(env);
  // Так падает и продукт, который ответил не тем, и ошибка в его описании: место в коде их различит.
  if (!(error instanceof Verdict)) return { verdict: "упало", reason: `сбой: ${error.message}${place(error)}`, ...trail };
  // Не дождались, а у стенда в это время был сбой: о продукте это ничего не говорит.
  if (outage && error.absent) return { verdict: "стенд", reason: `${error.message}; в это время: ${outage}`, ...trail };
  return { verdict: env.phase === "given" && error.verdict === "упало" && !error.certain ? "не подготовлено" : error.verdict, reason: error.message, ...trail };
}

const place = ({ stack = "" }) => { const [, file] = /\n\s+at .*?([^\s()/\\]+\.[cm]?[jt]s:\d+):\d+/u.exec(stack) ?? []; return file ? ` (${file})` : ""; };

async function cleanup(env) {
  const left = [];
  for (const undo of env.ctx.undo.reverse()) await undo().catch((error) => left.push(error.message));
  return left;
}

// Значение секрета не печатаем, даже если тест упал именно из-за него.
function masked(ctx, result) {
  let text = JSON.stringify(result);
  for (const item of ctx.items.values()) if (item.kind === "secret") text = text.replaceAll(item.value, `<секрет ${item.label}>`);
  return JSON.parse(text);
}

// ---------- given ----------
async function prepare(env) {
  const given = Object.entries(env.test.given);
  const isActor = ([, spec]) => env.product.kinds[spec.is].actor;
  // Участники друг от друга не зависят, поэтому готовятся разом.
  await together(given.filter(isActor), ([name, spec]) => create(env, name, spec));
  for (const [name, spec] of given.filter((one) => !isActor(one))) {
    await create(env, name, spec);
    await observe(env);
  }
}

async function create(env, name, spec) {
  const { product, ctx } = env;
  const kind = product.kinds[spec.is];
  const item = draft(env, spec.is, name, resolve(env, kind.params, spec));
  // Уборку записываем до создания: если оно сорвётся на полпути, убирать всё равно есть что.
  ctx.cleanup(async () => { if (kind.remove && item.id !== undefined && !item.ended && !item.in?.ended) await kind.remove(item, ctx); });
  const action = product.actions[kind.madeBy];
  if (action) await perform(env, action, { do: kind.madeBy, by: item.by, [action.makes.in]: item.in, made: item }, `подготовка «${name}»`);
  else await kind.create?.(item, ctx);
  ctx.items.set(name, item);
  await arrive(env, item);
}

function draft(env, kindName, label, fields) {
  const kind = env.product.kinds[kindName];
  const item = { ...fields, kind: kindName, label };
  item.people = new Set(kind.actor ? [item] : (kind.audience ?? []).flatMap((key) => item[key] ?? []));
  kind.draft?.(item, env.ctx);
  return item;
}

// Имена в параметрах заменяем на сами вещи, {вещь.поле} в тексте - на значение.
function resolve({ product, ctx }, spec = {}, given) {
  const one = (type, value) => {
    if (Array.isArray(value) && type.startsWith("[")) return value.map((item) => one(baseType(type), item));
    if (product.types?.[baseType(type)] || ["count", "flag", "raw"].includes(baseType(type))) return value;
    return baseType(type) === "text" ? ctx.fill(value) : ctx.items.get(value);
  };
  return Object.fromEntries(Object.entries(spec).filter(([key]) => given[key] !== undefined).map(([key, type]) => [key, one(type, given[key])]));
}

const audience = (item) => (item.in ?? item).people;
const gone = (item) => item.ended || item.in?.ended;

// Следующий шаг - только когда новое дошло до всех: иначе его приход спутают с последствием шага.
async function arrive({ product, ctx }, item) {
  const { arrives, places } = product.kinds[item.kind];
  if (arrives) await together(audience(item), (actor) => ctx.until(() => places[arrives](item, actor, ctx.moment()), () => red(`«${item.label}» не появилось у ${actor.label}: ${arrives}`, { absent: true })));
}

// ---------- when ----------
const title = (step, i) => `шаг ${i + 1} (${step.by}: ${step.do})`;

// Шаг с meanwhile идёт одновременно с предыдущим.
export function groups(when) {
  const list = [];
  for (const [i, step] of when.entries()) if (step.meanwhile) list.at(-1).push({ step, i }); else list.push([{ step, i }]);
  return list;
}

// Следующий шаг начинаем, когда предыдущий уже идёт. Успел закончиться - одновременности не было, и тест о ней ничего не говорит.
async function race(env, group) {
  const running = [];
  for (const { step, i } of group) {
    const before = running.at(-1);
    if (before?.over && !env.skip.size) {
      await together(running, (one) => one.work);
      stop("не проверено", `${title(step, i)}: ${before.at} закончился раньше, одновременно не вышло`);
    }
    const one = { at: title(step, i), over: false };
    const going = new Promise((go) => { one.work = act(env, { step, i, go }).finally(() => { one.over = true; go(); }); });
    one.work.catch(() => {}); // Ошибку покажет общее ожидание ниже.
    running.push(one);
    await going;
  }
  await together(running, (one) => one.work);
}

async function act(env, { step, i, go = null }) {
  const { product, ctx } = env;
  const action = product.actions[step.do];
  const at = title(step, i);
  const live = { ...resolve(env, action.params, step), do: step.do, by: ctx.items.get(step.by), going: go ?? (() => {}), meanwhile: go !== null };
  if (action.makes) live.made = draft(env, action.makes.kind, step.as ?? "отклонённое", { by: live.by, in: live[action.makes.in] });
  if (step.refused) return refuse(env, action, live, step, at);
  // Проверка самого теста: продукт «ответил готово», но ничего не сделал (см. prove.mjs).
  if (!env.skip.has(i)) await perform(env, action, live, at);
  if (live.made) {
    ctx.items.set(step.as, live.made);
    await arrive(env, live.made);
  }
  remember(action, live);
  if (!env.skip.has(i)) env.done.push({ at, action, live });
  if (step.then) await confirm(env, step.then, `${at}, `);
}

async function perform({ ctx }, action, live, at) {
  if (action.run) return action.run(live, ctx, at);
  const sent = ctx.call(live.by, action.request(live, ctx));
  live.going?.();
  const response = await sent;
  const right = action.ok ? response.status === action.ok : response.status >= 200 && response.status < 300;
  if (!right) red(`${at}: ответ ${response.status} ${ctx.code(response) ?? ""}, ожидался ${action.ok ?? "успех"}`, { absent: true });
  // done может вернуть объект: он дописывается к созданному (step.made) или к самому шагу.
  const kept = await action.done?.(response, live, ctx, at);
  if (kept && Object.getPrototypeOf(kept) === Object.prototype) Object.assign(live.made ?? live, kept);
  return kept;
}

// Кто теперь что видит: по этому решаем, чьё «раньше видел» пора проверить.
function remember(action, live) {
  if (action.takes) live[action.takes[1]].people.delete(live[action.takes[0]]);
  if (action.gives) live[action.gives[1]].people.add(live[action.gives[0]]);
  if (action.ends) live[action.ends].ended = true;
}

// Отказ: верный код, в ответе нет чужих данных, ни у кого ничего не изменилось.
async function refuse(env, action, live, step, at) {
  const { ctx } = env;
  const before = await pictures(env);
  const request = action.request(live, ctx);
  ctx.expected = step.refused;
  const response = await ctx.call(live.by, request);
  ctx.expected = null;
  if (ctx.code(response) !== step.refused) red(`${at}: ответ ${response.status} ${ctx.code(response) ?? ""}, ожидался отказ ${step.refused}`);
  refusalForm(env.product, ctx, live.by, request, response, at);
  for (const text of step.hides ?? []) if (response.text.toLowerCase().includes(text.toLowerCase())) red(`${at}: в отказе есть «${text}»`);
  const after = await pictures(env);
  for (const [whose, was] of before)
    for (const [what, value] of Object.entries(was))
      if (JSON.stringify(after.get(whose)[what]) !== JSON.stringify(value)) red(`${at}: отказано, но изменилось: ${whose}, ${what}`);
  if (live.made) env.refused.push({ at, item: live.made });
}

async function pictures({ product, ctx }) {
  const moment = ctx.moment();
  const pairs = [...ctx.items.values()].filter((item) => product.kinds[item.kind].picture && !gone(item)).flatMap((item) => [...audience(item)].map((actor) => [item, actor]));
  return new Map(await together(pairs, async ([item, actor]) => [`«${item.label}» у ${actor.label}`, await product.kinds[item.kind].picture(item, actor, moment)]));
}

// ---------- кто что видит ----------
async function views({ product }, actor, item, moment) {
  const seen = await together(Object.entries(product.kinds[item.kind].places), async ([where, read]) => [where, await read(item, actor, moment)]);
  return seen.filter(([, yes]) => yes !== null);
}

// Пары «участник - вещь» из then. Вещи, которые тест ещё не создал, пропускаем.
function pairs({ test, ctx, product }, key, then = test.then) {
  return Object.entries(then)
    .filter(([name]) => product.kinds[ctx.items.get(name)?.kind]?.actor)
    .flatMap(([name, want]) => (want[key] ?? []).map((item) => [ctx.items.get(name), ctx.items.get(item)]))
    .filter(([, item]) => item);
}

// После каждого шага: запоминаем, что человек видел раньше, и ловим то, чего он видеть не должен.
async function observe(env) {
  const moment = env.ctx.moment();
  if (env.phase === "when") await together(pairs(env, "never"), ([actor, item]) => hidden(env, actor, item, moment, "видит, хотя не должен,"));
  const key = ([actor, item]) => `${actor.label}/${item.label}`;
  const fresh = pairs(env, "loses").filter((pair) => !env.ever.has(key(pair)) && audience(pair[1]).has(pair[0]) && !gone(pair[1]));
  await shown(env, fresh, (actor, item) => `подготовка: ${actor.label} не увидел «${item.label}» до действия, терять нечего`);
  for (const pair of fresh) env.ever.add(key(pair));
}

async function hidden(env, actor, item, moment, how) {
  const where = (await views(env, actor, item, moment)).filter(([, yes]) => yes).map(([place]) => place);
  if (where.length) red(`${actor.label} ${how} «${item.label}»: ${where.join(", ")}`);
}

// Ждём, пока всё ожидаемое станет видно во всех местах. Увиденное повторно не читаем.
async function shown(env, wanted, message) {
  let left = wanted;
  let dark = [];
  await env.ctx.until(async () => {
    const moment = env.ctx.moment();
    const seen = await together(left, async ([actor, item]) => [actor, item, (await views(env, actor, item, moment)).filter(([, yes]) => !yes).map(([place]) => place)]);
    dark = seen.filter(([, , places]) => places.length);
    left = dark.map(([actor, item]) => [actor, item]);
    return !left.length;
  }, () => red(message(...dark[0]), { absent: true }));
}

// ---------- then ----------
async function judge(env) {
  const { product, test, ctx } = env;
  for (const [actor, item] of pairs(env, "loses")) if (!env.ever.has(`${actor.label}/${item.label}`)) red(`подготовка: ${actor.label} ни разу не видел «${item.label}», потеря не доказана`);
  const moment = ctx.moment();
  await together([...pairs(env, "loses"), ...pairs(env, "never")], ([actor, item]) => hidden(env, actor, item, moment, "всё ещё видит"));
  for (const { at, item } of env.refused)
    if (isVisible(product.kinds[item.kind]) && !gone(item)) await together(audience(item) ?? [], (actor) => hidden(env, actor, item, moment, `${at}: отказано, но`));
  await confirm(env, test.then);
  leaks(ctx);
}

// Что есть: видимое участникам и ожидания вещей.
async function confirm(env, then, at = "") {
  const { product, ctx } = env;
  const sees = pairs(env, "sees", then);
  await shown(env, sees, (actor, item, places) => `${at}${actor.label} не видит «${item.label}»: ${places.join(", ")}`);
  // Увидел - значит видел раньше: после последнего шага observe уже не идёт, и без этого потеря «не доказана», хотя видно было.
  for (const [actor, item] of sees) env.ever.add(`${actor.label}/${item.label}`);
  for (const [name, want] of Object.entries(then)) {
    const item = ctx.items.get(name);
    const { expects = {} } = product.kinds[item.kind];
    for (const key of Object.keys(want)) if (expects[key]) await expectation(env, item, expects[key], want[key], `${at}${name}.${key}`);
  }
}

// judge из описания продукта отвечает, что не так, или null. Значение могло ещё не обновиться, поэтому ждём.
async function expectation(env, item, rule, raw, at) {
  const want = rule.type ? resolve(env, { want: rule.type }, { want: raw }).want : raw;
  let wrong = null;
  const right = async () => { wrong = await rule.judge(want, item, env.ctx.moment()); return !wrong; };
  try {
    await env.ctx.until(right, () => red(`${at}: ${wrong}`, { absent: !rule.negative }), rule.once ? 0 : undefined);
  } catch (error) {
    // «Не проверено» не мешает заметить настоящее падение в остальных проверках.
    if (error.verdict !== "не проверено") throw error;
    env.gaps.push(`${at}: ${error.message}`);
  }
}

// Действие, которое создаёт условие, само говорит, создалось ли оно. Без условия зелёный тест ничего не доказывает.
async function happened({ ctx, done, gaps }) {
  for (const { at, action, live } of done) {
    const wrong = await action.happened?.(live, ctx);
    if (wrong) gaps.push(`${at}: ${wrong}`);
  }
}

// Правила продукта, верные после любого шага любого теста.
async function always({ product, ctx }, at) {
  for (const [rule, broken] of Object.entries(product.always ?? {})) {
    const wrong = await broken(ctx);
    if (wrong) red(`${at}: нарушено правило «${rule}»: ${wrong}`);
  }
}

// Секрет не должен появиться ни в одном ответе, который пришёл за тест.
function leaks({ items, log }) {
  for (const item of items.values())
    if (item.kind === "secret") for (const entry of log) if (entry.text.includes(item.value)) stop("упало", `секрет «${item.label}» виден в ответе: ${entry.what}`);
}
