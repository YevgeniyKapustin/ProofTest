// Описание продукта: словарь языка и то, как каждое слово выполняется. Сам язык о продукте ничего не знает.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { signsType } from "./kit.mjs";

export const BASIC_TYPES = ["text", "raw", "count", "flag"];
// Чем действие даёт себя проверить. Без этого его можно написать в тесте и ничего не доказать.
const EFFECTS = ["makes", "takes", "gives", "ends", "shows", "checks"];

const SECRET = {
  about: "случайное значение; если оно появится хоть в одном ответе, тест упадёт",
  params: {},
  draft: (secret) => { secret.value = randomBytes(18).toString("hex"); },
};

// Ошибка в YAML называет файл и строку: из текста самой ошибки не видно, какой из файлов продукта сломан.
export function loadRows(url) {
  const file = url instanceof URL ? fileURLToPath(url) : String(url);
  try { return parse(readFileSync(file, "utf8")); } catch (error) {
    if (error.name !== "YAMLParseError") throw error;
    const [line, col] = error.linePos?.[0] ? [error.linePos[0].line, error.linePos[0].col] : [];
    throw new Error(`${file}${line ? `, строка ${line}, столбец ${col}` : ""}: ${error.message.split("\n")[0].replace(/ at line \d+, column \d+:?$/u, "")}. Если в значении есть двоеточие, возьми значение в кавычки`, { cause: error });
  }
}
export const baseType = (type) => type.replace(/[[\]?]/gu, "");
export const isVisible = (kind) => Object.keys(kind?.places ?? {}).length > 0;
export const familyOf = (product, kind) => [kind, product.kinds[kind]?.family].filter(Boolean);

// Порог «2 из 3» у требования или у всего продукта; без него хватает одного прогона.
export function needOf(row, product) {
  const said = String(row?.need ?? product.need ?? "1 из 1");
  const [, need, of] = /^(\d+)\s*(?:из|of|\/)\s*(\d+)$/u.exec(said) ?? [];
  return Number(need) >= 1 && Number(need) <= Number(of) ? { need: Number(need), of: Number(of) } : null;
}

export function defineProduct(product) {
  const problems = [];
  const kinds = { ...product.kinds, secret: SECRET };
  const actions = product.actions ?? {};
  const types = { signs: signsType, ...product.types };
  const known = new Set([...BASIC_TYPES, ...Object.keys(types), ...Object.keys(kinds), ...Object.values(kinds).map((kind) => kind.family).filter(Boolean)]);
  const params = (at, spec) => {
    for (const [name, type] of Object.entries(spec ?? {})) if (!baseType(type).split("|").every((one) => known.has(one))) problems.push(`${at}.${name}: неизвестный тип «${type}»`);
  };
  const need = (ok, problem) => { if (!ok) problems.push(problem); };

  need(product.rows && Object.keys(product.rows).length, "rows: нет ни одной строки поведения");
  for (const [id, row] of Object.entries(product.rows ?? {})) need(needOf(row, product), `rows.${id}: порог need «${row.need ?? product.need}» непонятен, пиши «2 из 3»`);
  for (const [rule, broken] of Object.entries(product.always ?? {})) need(typeof broken === "function", `always.«${rule}»: нужна функция (ctx) => null или что не так`);
  for (const [title, group] of Object.entries(product.outcomes ?? {})) need((Array.isArray(group.all) || typeof group.all === "function") && typeof group.of === "function", `outcomes.«${title}»: нужны all (все исходы) и of (исход из записи прогона)`);
  for (const [name, why] of Object.entries(product.accepted ?? {})) need(String(why ?? "").length >= 15, `accepted.«${name}»: напиши причину, почему это не проверяют`);
  for (const [what, why] of Object.entries(product.differs ?? {})) need(String(why ?? "").length >= 15, `differs.«${what}»: напиши, чего из-за этого отличия тесты не заметят`);
  for (const [name, action] of Object.entries(actions)) need(!action.happened || typeof action.happened === "function", `actions.${name}.happened: нужна функция (шаг, ctx) => null или почему условия не было`);
  const asks = Object.values(actions).some((action) => action.request) || Object.values(kinds).some((kind) => kind.places);
  need(typeof product.request === "function" || !asks, "request: нет функции, которая обращается к продукту");
  need(!product.journal || typeof product.journal.read === "function", "journal.read: нужна функция (world) => журнал продукта");
  need(!product.outage || typeof product.outage === "function", "outage: нужна функция (world, журнал) => null или что не работало");
  need(Object.values(kinds).some((kind) => kind.actor), "kinds: нет участника (actor: true)");
  for (const [name, kind] of Object.entries(kinds)) {
    params(`kinds.${name}.params`, kind.params);
    need(kind.create || kind.madeBy || kind === SECRET || actionMaking(actions, name), `kinds.${name}: не сказано, как его создать (create или madeBy)`);
    if (kind.madeBy) need(actions[kind.madeBy]?.makes?.kind === name, `kinds.${name}.madeBy: действие «${kind.madeBy}» его не создаёт`);
    if (isVisible(kind)) need(kind.audience || kind.params?.in, `kinds.${name}: не сказано, кто его видит (audience или параметр in)`);
    if (kind.arrives) need(kind.places?.[kind.arrives], `kinds.${name}.arrives: места «${kind.arrives}» нет в places`);
    for (const [key, want] of Object.entries(kind.expects ?? {})) {
      need(typeof want.judge === "function", `kinds.${name}.expects.${key}: нет judge`);
      for (const good of [want.against ?? []].flat()) need(kind.expects[good], `kinds.${name}.expects.${key}.against: ожидания «${good}» нет`);
    }
  }
  for (const [name, action] of Object.entries(actions)) {
    params(`actions.${name}.params`, action.params);
    need(typeof action.request === "function" || typeof action.run === "function", `actions.${name}: нет request`);
    need(EFFECTS.some((key) => action[key]), `actions.${name}: не сказано, как заметить его последствия (${EFFECTS.join(", ")})`);
    if (action.makes) need(kinds[action.makes.kind], `actions.${name}.makes: вида «${action.makes.kind}» нет`);
    if (action.refusals?.length) {
      need(action.request, `actions.${name}: отказ проверяют по request, а его нет`);
      need(typeof product.refusal === "function", "refusal: нет функции, которая достаёт код отказа из ответа");
      need(Object.values(kinds).some((kind) => kind.picture), "kinds: ни у кого нет picture, нечем проверить, что после отказа ничего не изменилось");
    }
  }
  if (problems.length) throw new Error(`описание продукта неполное:\n${[...new Set(problems)].map((one) => `  - ${one}`).join("\n")}`);
  return { ...product, types, kinds, actions, timing: { pollMs: 200, seenMs: 15_000, ...product.timing } };
}

const actionMaking = (actions, kind) => Object.values(actions).some((action) => action.makes?.kind === kind);
