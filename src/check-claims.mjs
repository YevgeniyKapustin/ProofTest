// Третий проход: тест обязан доказать всё требование. Каждая его фраза привязана к проверке или названа пробелом.
import { SIGHT } from "./check-shape.mjs";

const NEGATIVE = /(^|[^\p{L}])(не|ни|нет|без|not|no|never|without|cannot)(?=[^\p{L}]|$)|отказ|недоступ|прежн|пропада|исчеза|теря|refus|denied/iu;
const ABOUT_SECRET = /значени|секрет|ключ|парол|токен|показ|утеч|раскры|secret|token|key|leak/iu;
const GLUE = new Set(["и", "а", "но", "или", "при", "этом", "что", "and", "but", "or"]);

export function claims(c) {
  const { test, product, notes, fail } = c;
  const row = product.rows[test.row];
  if (row.retired) fail("row", "строка снята", "возьми действующую");
  if (row.variants && !row.variants.includes(test.variant)) fail("variant", "у строки несколько вариантов, а какой проверяется - не сказано", row.variants.join(" | "));
  if (row.refused && !test.when.some((step) => step.refused === row.refused)) fail("when", `строка про отказ ${row.refused}, а такого шага нет`, `добавь шаг с refused: ${row.refused}`);
  if (!row.from) notes.push("у требования нет источника (from): возможно, это догадка автора теста. Спроси хозяина продукта");
  notes.push(...(row.notes ?? []));
  let rest = row.then;
  const quote = (at, text) => {
    if (!row.then.includes(text)) return fail(at, `в строке нет слов «${text}»`, `цитируй дословно: «${row.then}»`);
    if (!rest.includes(text)) return fail(at, `«${text}» пересекается с другой фразой`, "каждое слово строки бери один раз");
    rest = rest.replace(text, " ");
    return null;
  };
  for (const [text, targets] of Object.entries(test.proves)) {
    quote("proves", text);
    for (const target of [targets].flat()) bound(c, `proves «${text}»`, text, String(target));
  }
  for (const [text, why] of Object.entries(test.gap ?? {})) {
    quote("gap", text);
    if (String(why ?? "").length < 15) fail("gap", `нет причины, почему не проверено «${text}»`, "напиши, чего не хватает");
    else notes.push(`не проверено «${text}»: ${why}`);
  }
  const lost = (rest.match(/[\p{L}\d_]+/gu) ?? []).filter((word) => !GLUE.has(word.toLowerCase()));
  if (lost.length) fail("proves", `в строке осталось без проверки: «${rest.replace(/\s+/gu, " ").trim()}»`, "привяжи это к проверке или назови в gap с причиной");
}

// «Не видит» нельзя доказать тем, что кто-то видит.
function bound({ test, product, names, kindOf, fail }, at, text, target) {
  const [name, key] = target.split(".");
  const negative = NEGATIVE.test(text);
  const fix = "сошлись на loses, never, отказ или секрет, раздели фразу или назови пробел в gap";
  if (name === "when") {
    const step = test.when[Number(key) - 1];
    if (!step) return fail(at, `шага ${target} нет`, `шаги считаются с 1, всего их ${test.when.length}`);
    return negative && !step.refused && !product.actions[step.do].checks ? fail(at, `${target} не отказ, он отрицание не доказывает`, fix) : null;
  }
  if (kindOf(name) === "secret") return ABOUT_SECRET.test(text) ? null : fail(at, `секрет ${name} доказывает только, что значение не утекло`, "раздели фразу, сошлись на другую проверку или назови пробел в gap");
  if (test.then[name]?.[key] === undefined) return fail(at, `проверки «${target}» в тесте нет`, `бывает: ${[...options(test), ...secrets(names)].join(", ")}`);
  const denies = SIGHT.includes(key) ? key !== "sees" : product.kinds[kindOf(name)].expects[key].negative;
  return negative && !denies ? fail(at, `это отрицание, а ${target} доказывает, что что-то есть`, fix) : null;
}

const options = (test) => [...Object.entries(test.then).flatMap(([name, want]) => Object.keys(want).map((key) => `${name}.${key}`)), ...test.when.map((_, i) => `when.${i + 1}`)];
const secrets = (names) => [...names].filter(([, item]) => item.kind === "secret").map(([name]) => name);
