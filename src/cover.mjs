// Покрытие: чего тесты не проверяют. Процентов нет намеренно, их легко набрать слабыми тестами. Есть список, и каждый его
// пункт становится тестом, удалённым кодом или записью в accepted с причиной.
import { check } from "./check.mjs";

// sources - тексты тестов; results - то, что напечатал run --json: по ним видно, какие исходы продукта тесты встретили.
export function cover(product, sources, results = null) {
  const tests = sources.map((source) => check(source, product)).filter((one) => !one.errors.length).map((one) => one.test); // Отклонённый тест ничего не покрывает.
  const parts = [...vocabulary(product, tests), ...(results ? outcomes(product, results) : [])];
  const accepted = product.accepted ?? {};
  const open = parts.flatMap((part) => part.missing);
  return {
    parts: parts.map(({ title, all, missing }) => ({ title, all, missing: missing.filter((one) => !accepted[one]), accepted: missing.filter((one) => accepted[one]) })),
    // Причина пережила своё молчание: это уже проверяют, или такого больше нет.
    stale: Object.keys(accepted).filter((one) => !open.includes(one) && (results || !isOutcome(product, one))),
    gaps: tests.flatMap((test) => Object.entries(test.gap ?? {}).map(([text, why]) => `${test.row}: «${text}» - ${why}`)),
    differs: Object.entries(product.differs ?? {}).map(([what, why]) => `${what} - ${why}`),
    unlisted: results ? unlisted(product, results) : [],
  };
}

function vocabulary(product, tests) {
  const { rows, actions, kinds } = product;
  const live = Object.entries(rows).filter(([, row]) => !row.retired);
  const done = new Set(tests.flatMap((test) => [test.row, `${test.row}.${test.variant}`]));
  const used = { action: new Set(), refusal: new Set(), kind: new Set(), expects: new Set() };
  for (const test of tests) walk(product, test, used);
  const part = (title, all, seen) => ({ title, all: all.length, missing: all.filter((one) => !seen.has(one)) });
  return [
    part("требования", live.flatMap(([id, row]) => row.variants?.map((variant) => `${id}.${variant}`) ?? [id]), done),
    part("действия", Object.keys(actions), used.action),
    part("отказы", Object.entries(actions).flatMap(([name, action]) => (action.refusals ?? []).map((code) => `${name}: ${code}`)), used.refusal),
    part("участники и вещи", Object.keys(kinds).filter((name) => name !== "secret"), used.kind),
    part("ожидания", Object.entries(kinds).flatMap(([name, kind]) => Object.keys(kind.expects ?? {}).map((key) => `${name}.${key}`)), used.expects),
  ].filter((one) => one.all);
}

function walk({ actions, kinds }, test, used) {
  const kindOf = new Map(Object.entries(test.given).map(([name, spec]) => [name, spec.is]));
  for (const kind of kindOf.values()) if (kinds[kind].madeBy) used.action.add(kinds[kind].madeBy);
  for (const step of test.when) {
    if (step.refused) used.refusal.add(`${step.do}: ${step.refused}`);
    else used.action.add(step.do);
    if (step.as) kindOf.set(step.as, actions[step.do].makes.kind);
  }
  for (const kind of kindOf.values()) used.kind.add(kind);
  for (const then of [test.then, ...test.when.map((step) => step.then ?? {})])
    for (const [name, want] of Object.entries(then)) for (const key of Object.keys(want)) used.expects.add(`${kindOf.get(name)}.${key}`);
}

// Исходы продукта: описание перечисляет все возможные (all) и говорит, как узнать их в записях прогона (of).
const listed = ({ all }) => (typeof all === "function" ? all() : all);
const isOutcome = (product, name) => Object.values(product.outcomes ?? {}).some((group) => listed(group).includes(name));
function met(group, results) {
  const records = results.flatMap((one) => (one.tries ?? [one]).flatMap((attempt) => attempt.evidence ?? []));
  return new Set(records.flatMap((record) => group.of(record) ?? []));
}
function outcomes(product, results) {
  return Object.entries(product.outcomes ?? {}).map(([title, group]) => {
    const seen = met(group, results);
    const all = listed(group);
    return { title, all: all.length, missing: all.filter((one) => !seen.has(one)) };
  });
}
// Продукт сделал то, чего нет в списке: список отстал от кода.
const unlisted = (product, results) => Object.entries(product.outcomes ?? {}).flatMap(([title, group]) => [...met(group, results)].filter((one) => !listed(group).includes(one)).map((one) => `${title}: ${one}`));
