# Как подключить свой продукт

Нужны три вещи рядом:

```
prooftest.config.mjs    описание продукта
rows.yaml               требования
tests/SHOP-01.yaml      тесты; имя файла - ROW.yaml или ROW.<вариант>.yaml
```

Имя файла в `tests/` - номер требования и расширение: `SHOP-01.yaml`. Несколько тестов одного требования - `SHOP-01.<вариант>.yaml`, например `SHOP-01.double.yaml`. Другие имена `check` отклоняет.

Если в `rows.yaml` в значении есть двоеточие (`from: договор: п. 4`), YAML его не прочтёт. Возьми значение в кавычки: `from: "договор: п. 4"`. Ошибка назовёт файл и строку.

Пакет ставится из репозитория: `npm install github:YevgeniyKapustin/ProofTest`. Команды - `npx prooftest ...`.

## Порядок работы

1. Запиши в `rows.yaml` два-три требования с источником (`from`).
2. Опиши участника и одну вещь, без которых эти требования не проверить. Не описывай весь продукт сразу.
3. `npx prooftest words` - посмотри, какие слова получились. Если описание неполное, здесь же будет сказано, чего не хватает.
4. `npx prooftest new SHOP-01 > tests/SHOP-01.yaml` - бланк теста. Заполни и проверь: `npx prooftest check`.
5. `npx prooftest run`, а потом `npx prooftest prove`: он по очереди пропускает каждое действие, и тест обязан покраснеть. Это дорого: продукт поднимается заново на каждый шаг, см. README, «Сколько стоит `prove`». Один тест: `npx prooftest prove SHOP-01`.
6. `npx prooftest cover` - что осталось непроверенным.

## Наименьшее описание

Сервис заметок по HTTP: заметку видит автор и те, кому он её открыл.

```js
import { defineProduct, httpRequest, loadRows, startProcess, tempHome } from "prooftest";

export default defineProduct({
  rows: loadRows(new URL("./rows.yaml", import.meta.url)),

  // Продукт поднимается один раз на прогон. Порт и каталог - свои, чтобы прогоны не мешали друг другу.
  async open() {
    const home = tempHome("notes");
    const base = "http://127.0.0.1:4100";
    const server = await startProcess("notes-server", ["--port", "4100", "--data", home.path], {
      ready: async () => (await fetch(`${base}/health`)).ok,   // или признак в журнале: /listening/
    });
    return { home, base, server };
  },
  async close({ home, server }) { await server.close(); home.remove(); },

  request: httpRequest({ base: (world) => world.base, headers: (actor) => ({ authorization: `Bearer ${actor.token}` }) }),
  refusal: (response) => response.body?.code,       // код отказа из ответа; нет кода - верни String(response.status)
  journal: { read: ({ server }) => server.log() },  // попадёт в отчёт о падении

  kinds: {
    user: {
      actor: true,
      async create(user, ctx) { Object.assign(user, await ctx.must(user, ["POST", "/users", { name: ctx.unique("user") }])); },
    },
    note: {
      params: { by: "user" },
      audience: ["by"],                              // кто видит сразу
      draft: (note, ctx) => { note.text = ctx.unique("заметка "); },
      create: async (note, ctx) => { note.id = (await ctx.must(note.by, ["POST", "/notes", { text: note.text }])).id; },
      places: {                                      // все места, где её можно увидеть
        "список": async (note, user, ctx) => (await ctx.read(user, "/notes")).some(({ id }) => id === note.id),
        "сама заметка": async (note, user, ctx) => (await ctx.read(user, `/notes/${note.id}`, "not_found")) !== null,
      },
      picture: async (note, user, ctx) => ({ "заметка": await ctx.read(user, `/notes/${note.id}`) }),
    },
  },
  actions: {
    share: { params: { what: "note", with: "user" }, gives: ["with", "what"], refusals: ["not_found"], request: ({ what, with: whom }) => ["POST", `/notes/${what.id}/share`, { user: whom.id }] },
    hide:  { params: { what: "note", from: "user" }, takes: ["from", "what"], request: ({ what, from }) => ["DELETE", `/notes/${what.id}/share/${from.id}`] },
  },
});
```

```yaml
row: NOTE-01                # «Заметку видит тот, кому её открыли; остальные её не видят»
given:
  anna:  { is: user }
  boris: { is: user }
  vera:  { is: user }
  plan:  { is: note, by: anna }
when:
  - { by: anna, do: share, what: plan, with: boris }
then:
  anna:  { sees: [plan] }
  boris: { sees: [plan] }
  vera:  { never: [plan] }
proves:
  "Заметку видит тот, кому её открыли": boris.sees
  "остальные её не видят": vera.never
```

## Поля описания

| Поле | Что в нём |
| --- | --- |
| `rows` | требования, обычно `loadRows(url)` |
| `open`, `close` | поднять продукт и погасить. То, что вернул `open`, дальше зовётся `world` |
| `request(actor, { method, path, body }, world)` | одно обращение к продукту, отдаёт `{ status, body, text? }`. Для HTTP есть `httpRequest`: путь дописывается к `base`, так что `base: (world) => world.base + "/api/v1"` и путь `/users` дают `/api/v1/users`. Без HTTP `path` - любое имя. Если всё делает `run`, поле не нужно |
| `refusal(response)` | код отказа или `null` |
| `kinds`, `actions` | слова для `given` и `when`, ниже |
| `types` | свои типы: список слов или функция `(value, { at, fail })` |
| `timing` | `pollMs` - как часто смотреть (200), `seenMs` - сколько ждать появления (15000) |
| `need` | порог для продукта, который отвечает по-разному: `"2 из 3"` |
| `jobs` | сколько попыток идёт разом, если не сказано `--jobs` (4) |
| `journal` | `{ read(world), about(строка, ctx)? }`: журнал продукта для отчёта о падении; `about` оставляет строки этого теста |
| `outage(world, журнал)` | что не работало у стенда за время теста, или `null`. Не дождались ответа, а тут сбой - итог «стенд», а не «упало» |
| `always` | правила, верные после любого шага: `{ "правило": (ctx) => null или что не так }` |
| `shape`, `refusalShape`, `blame` | что не так с формой ответа; что не так с формой отказа; чей это сбой: «стенд» или «лимит» |
| `outcomes`, `accepted`, `differs` | для `cover`: возможные исходы, что не проверяем и почему, чем стенд отличается от настоящего |

### Вид: участник или вещь

| Поле | Что в нём |
| --- | --- |
| `actor: true` | это участник: он действует (`by`) и видит |
| `params` | поля в `given`: `{ by: "user", with: "[user]?", left: "count" }` |
| `draft(item, ctx)` | придумать значения до создания; их знает и отказ |
| `create(item, ctx)` или `madeBy: "действие"` | как создать. Запомни в `item` всё, что понадобится: `id`, токен |
| `remove(item, ctx)` | убрать за собой |
| `audience: ["by", "with"]` | параметры, в которых стоят те, кто видит вещь. Не нужно, если вещь лежит `in` другой |
| `places: { место: async (item, actor, ctx) => bool }` | где её видно. Перечисли все места: забытое место - незамеченная утечка. `null` - к этой вещи место не относится |
| `arrives: "место"` | новая вещь приходит не сразу: ждать её здесь до следующего шага |
| `expects` | ожидания для `then`, ниже |
| `picture(item, actor, ctx)` | то, что после отказа обязано остаться прежним |
| `fields`, `private` | что можно вставить в текст как `{имя.поле}`; чего не должно быть в отказе |
| `family` | общее имя для нескольких видов, чтобы ставить его в `params` |

Ожидание - `{ type, about, judge(want, item, ctx) }`, где `judge` отдаёт `null` или что не так. Ещё у него бывает: `negative: true` (проверяет, что чего-то нет), `against: "другое"` (рядом обязана стоять положительная проверка), `once: true` (значение уже не изменится, ждать нечего). Частые случаи готовы:

- `flag("что верно", (item, ctx) => bool, "что сказать, если нет")`;
- `...signs((item, ctx) => текст)` - пара `says` и `hides`: в свободном тексте есть или нет одного из признаков.

### Действие

| Поле | Что в нём |
| --- | --- |
| `params` | поля шага |
| `request(step, ctx)` | `[метод, путь, тело]`. Или `run(step, ctx, at)`, если одного запроса мало |
| `ok`, `done(response, step, ctx, at)` | верный код ответа, если он один; `done` вызывается после успешного ответа. Что взять из ответа, запиши в созданное (`step.made`) или верни объектом: `done: ({ body }) => ({ number: body.number })` то же, что `done: ({ body }, step) => { step.made.number = body.number; }`. Если действие ничего не создаёт, возвращённое попадает в сам шаг |
| последствие, хотя бы одно | `makes: { kind, in }` - создаёт вещь, она в `step.made`; `gives: [кто, что]` и `takes: [кто, что]` - даёт и отнимает видимость; `ends: что` - удаляет; `shows` - где заметить: `{ then: ["what", "status"] }` или `{ step: ["действие"] }`; `checks: true` - проверяет себя само |
| `refusals` | коды отказов, которые бывают у этого действия |
| `alone: true` | трогает весь стенд: тест идёт после всех и один |
| `happened(step, ctx)` | для действия, которое создаёт условие: `null` или почему условия не было |

### Что есть в `ctx`

`world`, `unique(начало)` - случайное имя; `must(actor, [метод, путь, тело], код?)` - обращение, которое обязано удаться, отдаёт тело; `read(actor, путь, "код отказа"?)` - чтение: тело или `null`, если это честный отказ; `until(готово, иначе, мс)` - ждать; `still(читать, мс)` - ждать, пока перестанет меняться; `fail`, `unsure`, `stand` - закончить с итогом «упало», «не проверено», «стенд»; `evidence.push({...})` - записать для отчёта и `cover`; `cleanup(функция)` - убрать в конце.

### Продукт отдельным процессом

`startProcess(команда, аргументы, { ready, env, cwd, logFile, name, timeoutMs })` ждёт готовности и отдаёт `log()`, `state()`, `alive()`, `stop()`, `restart()`, `close()`. Гасит процесс вместе с детьми, даже если прогон прервали. Если продукт не поднялся, ошибка покажет его последние строки.

`tempHome(имя)` отдаёт `{ path, remove() }`. С `PROOFTEST_KEEP=1` каталог остаётся, чтобы посмотреть, что внутри.

## Где ошибаются

- **Номера шагов.** `when[N]` в отчёте и `when.N` в `proves` считаются с 1.
- **Общие данные.** Попытки и тесты идут одновременно. Всё, что тест создаёт, должно быть у него своё: `ctx.unique`.
- **Пауза вместо события.** Жди то, что продукт сам сообщает: запись в журнале, состояние, ответ. Для этого `ctx.until`.
- **Забытое место.** Удалённое из списка бывает видно в поиске, в ленте или по прямой ссылке.
- **Условие не создалось.** «Почта не работает» без `happened` пройдёт и тогда, когда почта работала.
