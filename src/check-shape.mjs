// Первый проход: разделы, имена и типы.
import { hint } from "./hint.mjs";
import { familyOf, isVisible } from "./product.mjs";

export const BLANK = "???";
export const SIGHT = ["sees", "loses", "never"];
const SECTIONS = ["row", "given", "when", "then", "proves"];
const OPTIONAL = ["variant", "gap"];
const STEP = ["by", "do", "as", "refused", "hides", "then", "meanwhile"];
const isMap = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
export const listOf = (value) => (Array.isArray(value) ? value : []);

export function shape(c) {
  const { test, product, fail } = c;
  if (!isMap(test)) return fail("файл", "пустой тест", `нужны разделы: ${SECTIONS.join(", ")}`);
  const known = [...SECTIONS, ...OPTIONAL];
  for (const key of Object.keys(test)) if (!known.includes(key)) fail(key, `неизвестный раздел «${key}»`, hint(key, known));
  for (const key of SECTIONS) if (test[key] === undefined) fail(key, `нет раздела «${key}»`, "добавь его");
  const blanks = c.source.split("\n").flatMap((line, i) => (line.replace(/#.*$/u, "").includes(BLANK) ? [[i + 1, line.trim()]] : []));
  for (const [line, text] of blanks) fail(`строка ${line} файла`, "пропуск в бланке не заполнен", text);
  if (blanks.length || !SECTIONS.every((key) => test[key] !== undefined)) return null;
  if (!product.rows[test.row]) fail("row", `строки поведения ${test.row} нет`, hint(test.row, Object.keys(product.rows)));
  if (!isMap(test.given) || !Array.isArray(test.when) || !isMap(test.then) || !isMap(test.proves))
    return fail("файл", "given, then и proves - словари, when - список шагов", "смотри пример в README");
  given(c);
  when(c);
  return then(c, "then", test.then);
}

function given(c) {
  for (const [name, item] of Object.entries(c.test.given)) {
    const at = `given.${name}`;
    const kind = Object.hasOwn(c.product.kinds, item?.is ?? "") && c.product.kinds[item.is];
    if (!kind || !(kind.create || kind.madeBy || item.is === "secret")) c.fail(at, `неизвестный вид «${item?.is}»`, hint(item?.is ?? "", Object.keys(c.product.kinds)));
    else fields(c, at, kind.params ?? {}, item, ["is"]);
    c.names.set(name, { ...item, kind: item?.is, step: -1 });
  }
}

function when(c) {
  const { test, product, names, fail } = c;
  if (!test.when.length) fail("when", "нет ни одного действия", "тест без действия ничего не проверяет");
  for (const [i, step] of test.when.entries()) {
    const at = `when[${i + 1}]`;
    const action = Object.hasOwn(product.actions, step?.do ?? "") && product.actions[step.do];
    if (!action) { fail(at, `неизвестное действие «${step?.do}»`, hint(step?.do ?? "", Object.keys(product.actions))); continue; }
    fields(c, at, action.params ?? {}, step, STEP);
    param(c, `${at}.by`, actorType(product), step.by);
    refusal(c, at, step, action);
    if (step.meanwhile !== undefined) meanwhile(c, `${at}.meanwhile`, step, i);
    if (step.as) {
      if (names.has(step.as)) fail(`${at}.as`, `имя «${step.as}» уже занято`, "возьми другое");
      if (!action.makes) fail(`${at}.as`, `действие ${step.do} ничего не создаёт`, "убери as");
      names.set(step.as, { ...step, kind: action.makes?.kind, in: step[action.makes?.in], step: i });
    } else if (action.makes && !step.refused) fail(at, `результат действия ${step.do} никто не проверяет`, "дай имя через as и укажи его в then");
    if (step.then !== undefined) midway(c, `${at}.then`, step);
  }
}

// Одновременные шаги: meanwhile стоит у каждого, кроме первого.
function meanwhile(c, at, step, i) {
  const before = c.test.when[i - 1];
  param(c, at, "flag", step.meanwhile);
  if (!before) return c.fail(at, "первому шагу не с чем идти одновременно", "поставь meanwhile у следующего шага");
  if (before.then) c.fail(`when[${i}].then`, "следующий шаг идёт одновременно с этим, проверять посередине нечего", "перенеси then в последний из одновременных шагов или в общий then");
  if (step.refused || before.refused) c.fail(at, "отказ среди одновременных шагов: кому откажут, заранее неизвестно", "убери refused и проверь в then, чем всё кончилось");
  // Имя, которое ещё создаётся, соседу не передать.
  const fresh = [];
  for (let k = i - 1; k >= 0; k -= 1) { if (c.test.when[k].as) fresh.push(c.test.when[k].as); if (!c.test.when[k].meanwhile) break; }
  const params = Object.keys(c.product.actions[step.do].params ?? {});
  for (const name of fresh) if (params.some((key) => [step[key]].flat().some((value) => value === name || (typeof value === "string" && value.includes(`{${name}.`))))) c.fail(at, `«${name}» ещё создаётся одновременно с этим шагом`, "возьми то, что создано раньше, или убери meanwhile");
  return null;
}

// then у шага: что обязано быть верно сразу после него, пока следующие шаги этого не изменили.
function midway(c, at, step) {
  if (!isMap(step.then)) return c.fail(at, "нужен словарь ожиданий", "например { order: { status: paid } }");
  if (step.refused) return c.fail(at, "после отказа проверять нечего", "что ничего не изменилось, исполнитель проверит сам");
  for (const [name, want] of Object.entries(step.then)) for (const key of ["loses", "never"]) if (want?.[key]) c.fail(`${at}.${name}.${key}`, `${key} пишут только в общем then`, "исполнитель проверяет его после каждого шага сам");
  return then(c, at, step.then);
}

function refusal({ fail }, at, step, action) {
  if (step.refused === undefined) {
    if (step.hides) fail(`${at}.hides`, "hides бывает только у отказа", "добавь refused или убери hides");
    return;
  }
  const codes = action.refusals ?? [];
  if (!codes.includes(step.refused)) fail(`${at}.refused`, `у действия ${step.do} нет отказа «${step.refused}»`, `${hint(step.refused, codes)} Все отказы действия: prooftest words ${step.do}`);
}

function then(c, where, wants) {
  const { product, names, fail, kindOf } = c;
  for (const [name, want] of Object.entries(wants)) {
    const at = `${where}.${name}`;
    const kind = product.kinds[kindOf(name)];
    if (!kind) { fail(at, `имя «${name}» не объявлено`, hint(name, names.keys())); continue; }
    const keys = [...(kind.actor ? SIGHT : []), ...Object.keys(kind.expects ?? {})];
    if (!isMap(want) || !Object.keys(want).length) { fail(at, "пустое ожидание", hint("", keys)); continue; }
    for (const key of Object.keys(want)) {
      if (!keys.includes(key)) fail(`${at}.${key}`, `у ${kindOf(name)} нет ожидания «${key}»`, hint(key, keys));
      else if (kind.actor && SIGHT.includes(key)) sight(c, at, want, key);
      else if (kind.expects[key].type) param({ ...c, name }, `${at}.${key}`, kind.expects[key].type, want[key]);
      kind.expects?.[key]?.check?.(want[key], { ...c, at: `${at}.${key}`, name });
    }
  }
}

function sight({ names, kindOf, product, fail }, at, want, key) {
  if (!Array.isArray(want[key])) fail(`${at}.${key}`, "нужен список имён", "например [room, hello]");
  const visible = Object.keys(product.kinds).filter((kind) => isVisible(product.kinds[kind]));
  for (const [i, item] of listOf(want[key]).entries()) {
    if (!kindOf(item)) fail(`${at}.${key}`, `имя «${item}» не объявлено`, hint(item, names.keys()));
    else if (!visible.includes(kindOf(item))) fail(`${at}.${key}`, `«${item}» - это ${kindOf(item)}, его нельзя увидеть`, hint("", visible));
    else if (names.get(item).refused) fail(`${at}.${key}`, `«${item}» отклонён продуктом`, "что ничего не записано, исполнитель проверит сам");
    if (want[key].indexOf(item) !== i) fail(`${at}.${key}`, `«${item}» повторяется`, "убери повтор");
    for (const other of SIGHT) if (other > key && listOf(want[other]).includes(item)) fail(at, `«${item}» сразу в ${key} и ${other}`, "оставь одно");
  }
}

// ---------- типы параметров ----------
const actorType = (product) => Object.keys(product.kinds).filter((kind) => product.kinds[kind].actor).join("|");

function fields(c, at, spec, given, extra) {
  for (const key of Object.keys(given)) if (!spec[key] && !extra.includes(key)) c.fail(`${at}.${key}`, `неизвестное поле «${key}»`, hint(key, [...Object.keys(spec), ...extra]));
  for (const [key, type] of Object.entries(spec)) param(c, `${at}.${key}`, type, given[key]);
}

export function param(c, at, type, value) {
  const { fail, kindOf, product, names } = c;
  const base = type.replace("?", "");
  if (value === undefined) return type.endsWith("?") ? null : fail(at, "параметр не указан", `нужен ${base}`);
  if (base.startsWith("[")) {
    if (!Array.isArray(value)) return fail(at, "нужен список", "например [anna, boris]");
    return value.forEach((item, i) => param(c, `${at}[${i}]`, base.slice(1, -1), item));
  }
  // Свой тип: список допустимых слов или функция.
  if (Array.isArray(product.types?.[base])) return product.types[base].includes(value) ? null : fail(at, `нет значения «${value}»`, hint(value, product.types[base]));
  if (product.types?.[base]) return product.types[base](value, { ...c, at, text: (where, one) => param(c, where, "text", one) });
  if (base === "count") return Number.isInteger(value) && value >= 0 ? null : fail(at, "нужно целое число", "например 3");
  if (base === "flag") return value === true ? null : fail(at, "допустимо только true", "убери поле или поставь true");
  if (base === "text" || base === "raw") {
    if (typeof value !== "string" || !value.trim()) return fail(at, "нужен текст", "напиши строку");
    return base === "text" ? template(c, at, value) : null;
  }
  const kind = kindOf(value);
  if (!kind) return fail(at, `имя «${value}» не объявлено выше`, hint(value, names.keys()));
  return familyOf(product, kind).some((one) => base.split("|").includes(one)) ? null : fail(at, `«${value}» - это ${kind}, а нужен ${base}`, "поставь подходящее имя");
}

function template({ kindOf, names, product, fail }, at, text) {
  for (const [whole, name, field] of text.matchAll(/\{(\w+)(?:\.(\w+))?\}/gu)) {
    const allowed = product.kinds[kindOf(name)]?.fields ?? [];
    if (!kindOf(name)) fail(at, `в тексте ${whole}: имени «${name}» нет`, hint(name, names.keys()));
    else if (kindOf(name) === "secret") fail(at, `в тексте стоит секрет ${whole}`, "секрет в текст не пишут: передай его параметром действия");
    else if (!allowed.includes(field)) fail(at, `у «${name}» нет поля «${field ?? ""}»`, hint(field ?? "", allowed));
  }
}
