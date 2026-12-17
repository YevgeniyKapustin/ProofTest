// Описание продукта: словарь языка и то, как каждое слово выполняется. Сам язык о продукте ничего не знает.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

export const BASIC_TYPES = ["text", "raw", "count", "flag"];
// Чем действие даёт себя проверить. Без этого его можно написать в тесте и ничего не доказать.
const EFFECTS = ["makes", "takes", "gives", "ends", "shows", "checks"];

const SECRET = {
  about: "случайное значение; если оно появится хоть в одном ответе, тест упадёт",
  params: {},
  draft: (secret) => { secret.value = randomBytes(18).toString("hex"); },
};

export const loadRows = (url) => parse(readFileSync(url, "utf8"));
export const baseType = (type) => type.replace(/[[\]?]/gu, "");
export const isVisible = (kind) => Object.keys(kind?.places ?? {}).length > 0;
export const familyOf = (product, kind) => [kind, product.kinds[kind]?.family].filter(Boolean);

export function defineProduct(product) {
  const problems = [];
  const kinds = { ...product.kinds, secret: SECRET };
  const actions = product.actions ?? {};
  const known = new Set([...BASIC_TYPES, ...Object.keys(product.types ?? {}), ...Object.keys(kinds), ...Object.values(kinds).map((kind) => kind.family).filter(Boolean)]);
  const params = (at, spec) => {
    for (const [name, type] of Object.entries(spec ?? {})) if (!baseType(type).split("|").every((one) => known.has(one))) problems.push(`${at}.${name}: неизвестный тип «${type}»`);
  };
  const need = (ok, problem) => { if (!ok) problems.push(problem); };

  need(product.rows && Object.keys(product.rows).length, "rows: нет ни одной строки поведения");
  need(typeof product.request === "function", "request: нет функции, которая обращается к продукту");
  need(Object.values(kinds).some((kind) => kind.actor), "kinds: нет участника (actor: true)");
  for (const [name, kind] of Object.entries(kinds)) {
    params(`kinds.${name}.params`, kind.params);
    need(kind.create || kind.madeBy || kind === SECRET || actionMaking(actions, name), `kinds.${name}: не сказано, как его создать (create или madeBy)`);
    if (kind.madeBy) need(actions[kind.madeBy]?.makes?.kind === name, `kinds.${name}.madeBy: действие «${kind.madeBy}» его не создаёт`);
    if (isVisible(kind)) need(kind.audience || kind.params?.in, `kinds.${name}: не сказано, кто его видит (audience или параметр in)`);
    if (kind.arrives) need(kind.places?.[kind.arrives], `kinds.${name}.arrives: места «${kind.arrives}» нет в places`);
    for (const [key, want] of Object.entries(kind.expects ?? {})) {
      need(typeof want.judge === "function", `kinds.${name}.expects.${key}: нет judge`);
      need(!want.against || kind.expects[want.against], `kinds.${name}.expects.${key}.against: ожидания «${want.against}» нет`);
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
  return { ...product, kinds, actions, timing: { pollMs: 200, seenMs: 15_000, ...product.timing } };
}

const actionMaking = (actions, kind) => Object.values(actions).some((action) => action.makes?.kind === kind);
