// Проверяющий: читает тест до запуска и отклоняет его, если имя выдумано или тест ничего не доказывает.
// Каждый отказ говорит, где ошибка, что не так и как исправить.
import { parseDocument } from "yaml";
import { claims } from "./check-claims.mjs";
import { shape } from "./check-shape.mjs";
import { strength } from "./check-strength.mjs";

export function check(source, product) {
  const errors = [];
  const notes = [];
  const doc = parseDocument(source, { uniqueKeys: true });
  if (doc.errors.length) return { errors: [{ at: "файл", problem: doc.errors[0].message.split("\n")[0], fix: "исправь YAML" }], notes };
  const names = new Map();
  const c = {
    source, test: doc.toJS(), product, names, notes,
    fail: (at, problem, fix) => { errors.push({ at, problem, fix }); return null; },
    kindOf: (name) => names.get(name)?.kind,
  };
  // Каждый проход опирается на предыдущий: силу теста не судят, пока имена в нём не верны.
  for (const pass of [shape, strength, product.check, claims]) if (pass && !errors.length) pass(c);
  return { errors, notes, test: c.test };
}
