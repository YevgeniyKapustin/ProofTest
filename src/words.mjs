// Словарь продукта для автора теста. Печатается из описания, поэтому не расходится с тем, что проверяющий примет.
import { SIGHT } from "./check-shape.mjs";

export function words(product, part) {
  const params = (spec = {}) => Object.entries(spec).map(([name, type]) => `${name}: ${type}`).join(", ");
  const line = (name, about, details) => [`  ${name}${about ? ` - ${about}` : ""}`, ...details.filter(([, text]) => text).map(([title, text]) => `      ${title}: ${text}`)].join("\n");
  const action = ([name, one]) => line(name, one.about, [["поля", params(one.params)], ["один на стенде", one.alone && "тест с ним идёт после всех и без соседей"], ["создаёт", one.makes && `${one.makes.kind} (имя через as)`], ["отказы", (one.refusals ?? []).join(", ")]]);
  const kind = ([name, one]) => line(name, one.about, [
    ["поля", params(one.params)],
    ["в тексте", (one.fields ?? []).map((field) => `{имя.${field}}`).join(", ")],
    ["ожидания", [...(one.actor ? SIGHT : []), ...Object.entries(one.expects ?? {}).map(([key, want]) => `${key}${want.type && want.type !== "flag" ? `: ${want.type}` : ""}${want.about ? ` (${want.about})` : ""}`)].join(", ")],
    ["где видно", Object.keys(one.places ?? {}).join(", ")],
  ]);
  if (part && product.actions[part]) return action([part, product.actions[part]]);
  if (part && product.kinds[part]) return kind([part, product.kinds[part]]);
  if (part) throw new Error(`слова «${part}» нет ни в given, ни в when`);
  return `given (is: ...)\n${Object.entries(product.kinds).map(kind).join("\n")}\n\nwhen (do: ...)\n${Object.entries(product.actions).map(action).join("\n")}\n\n? - поле можно опустить, [...] - список, flag и ожидание без типа - true, signs - список признаков: ["391", "{fact.word}"]`;
}
