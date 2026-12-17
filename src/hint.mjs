function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const kept = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = kept;
    }
  }
  return row[b.length];
}

// Подсказка к неизвестному слову: похожее имя либо весь список, если он короткий.
export function hint(word, known) {
  const list = [...known];
  const [near] = list.map((item) => [distance(String(word), item), item]).sort((a, b) => a[0] - b[0]);
  if (near && near[0] <= Math.max(2, String(word).length / 3)) return `может быть, «${near[1]}»?`;
  return list.length <= 14 ? `есть: ${list.join(", ") || "ничего"}` : "такого нет, весь словарь: prooftest words";
}
