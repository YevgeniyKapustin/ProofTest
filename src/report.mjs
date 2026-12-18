// Как показать итоги: человеку в терминале и CI в формате JUnit.
export const RED = ["упало", "отклонён"];
export const GREEN = ["прошло", "нестабильно"];

// Сначала округляем до секунд, иначе 299,6 с дают «4 мин 60 с».
const seconds = (ms) => { if (ms < 60_000) return `${(ms / 1000).toFixed(1)} с`; const whole = Math.round(ms / 1000); return `${Math.floor(whole / 60)} мин ${whole % 60} с`; };
const mark = (verdict) => (verdict === "прошло" ? "✓" : verdict === "нестабильно" ? "~" : RED.includes(verdict) ? "✗" : "?");
const flat = (value) => (value && typeof value === "object" ? Object.entries(value).map(([key, one]) => `${key}: ${Array.isArray(one) ? one.join(" | ") || "-" : flat(one)}`).join(", ") : String(value));

export const explain = ({ errors = [], notes = [] }) => [...errors.map((one) => `    ${one.at}: ${one.problem}\n      → ${one.fix}`), ...notes.map((note) => `    заметка: ${note}`)];

// С чем разбираться: что было в тесте и что в это время писал продукт.
export function trail({ evidence = [], calls = [], journal = [] }) {
  const part = (title, lines) => (lines.length ? [`    ${title}`, ...lines.map((line) => `      ${line}`)] : []);
  return [...part("что было в тесте:", evidence.slice(-4).map((one) => flat(one).replace(/\s+/gu, " ").slice(0, 400))), ...part("обращения к продукту:", calls), ...part("журнал продукта за это время:", journal)];
}

export function lines(result) {
  const score = result.score && !result.reason ? `  ${result.score}` : "";
  const head = `${mark(result.verdict)} ${result.verdict.padEnd(15)} ${result.test}  ${seconds(result.ms)}${score}`;
  return [head, ...(result.reason ? [`    ${result.reason}`] : []), ...explain(result), ...(result.verdict === "прошло" ? [] : trail(result))];
}

// Порядок слов в итоге всегда один: сначала хорошее, потом то, с чем разбираться.
const ORDER = ["прошло", "нестабильно", "упало", "отклонён", "не проверено", "не подготовлено", "стенд", "лимит"];
const place = (verdict) => (ORDER.includes(verdict) ? ORDER.indexOf(verdict) : ORDER.length);

export function total(results, ms) {
  const counts = Object.entries(Object.groupBy(results, (one) => one.verdict)).toSorted(([a], [b]) => place(a) - place(b)).map(([verdict, list]) => `${verdict} ${list.length}`).join(", ");
  return `\nитого: ${counts}; ${seconds(ms)}, по одной попытке было бы ${seconds(results.reduce((sum, one) => sum + one.ms, 0))}`;
}

const BAD = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;
const xml = (text) => String(text).replace(BAD, "").replace(/[<>&"]/gu, (one) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[one]);

// «Упало» и «отклонён» для CI - failure, остальное незелёное - error: продукт проверить не удалось. «Нестабильно» зелёное, но причина видна.
export function junit(results, product) {
  const cases = results.map((one) => {
    const tag = GREEN.includes(one.verdict) ? (one.verdict === "прошло" ? null : "system-out") : RED.includes(one.verdict) ? "failure" : "error";
    const what = one.reason ?? one.errors?.[0]?.problem ?? "";
    const about = tag === "system-out" || !tag ? "" : ` type="${xml(one.verdict)}" message="${xml(what)}"`;
    const body = tag ? `<${tag}${about}>${xml([`${one.verdict}: ${what}`, ...explain(one), ...trail(one)].join("\n"))}</${tag}>` : "";
    return `  <testcase classname="prooftest" name="${xml([one.test, product.rows[one.row ?? one.test]?.then].filter(Boolean).join(": "))}" time="${(one.ms / 1000).toFixed(3)}">${body}</testcase>`;
  });
  const number = (list) => results.filter((one) => list(one.verdict)).length;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="prooftest" tests="${results.length}" failures="${number((one) => RED.includes(one))}" errors="${number((one) => ![...RED, ...GREEN].includes(one))}">\n${cases.join("\n")}\n</testsuite>\n`;
}
