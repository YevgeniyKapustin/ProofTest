// Бланк теста: всё, что известно из строки поведения, уже вписано, остальное - пропуски ???.
import { BLANK } from "./check-shape.mjs";

export function blank(id, product) {
  const row = product.rows[id];
  if (!row) throw new Error(`строки ${id} нет`);
  const claims = row.then.split(/[;:,](?![^(]*\))\s+|\.\s*$/u).map((one) => one.trim()).filter(Boolean);
  return `# Когда: ${row.when}
# Тогда: ${row.then}
# Откуда: ${row.from ?? "не указано, спроси хозяина продукта"}
row: ${id}${row.variants ? `\nvariant: ${BLANK}   # ${row.variants.join(" | ")}` : ""}
given:        # кто участвует и что уже создано
  ${BLANK}: { is: ${BLANK} }
when:         # что делают, по порядку
  - { by: ${BLANK}, do: ${BLANK}${row.refused ? `, refused: ${row.refused}` : ""} }
then:         # участник: что видит (sees), что потерял (loses), чего не видел никогда (never); вещь: её ожидания
  ${BLANK}: { ${BLANK}: ${BLANK} }
proves:       # чем доказана каждая фраза строки; соседние можно объединить или разделить
${claims.map((one) => `  ${JSON.stringify(one)}: ${BLANK}`).join("\n")}
# gap:        # что тест не проверяет и почему
#   "слова из строки": причина
`;
}
