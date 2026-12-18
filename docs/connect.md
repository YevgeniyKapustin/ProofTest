# How to connect your product

You need three things side by side:

```
prooftest.config.mjs    product description
rows.yaml               requirements
tests/SHOP-01.yaml      tests; the file name is ROW.yaml or ROW.<variant>.yaml
```

A file name in `tests/` is the requirement number plus the extension: `SHOP-01.yaml`. Several tests for one requirement are `SHOP-01.<variant>.yaml`, for example `SHOP-01.double.yaml`. `check` rejects other names.

If a value in `rows.yaml` has a colon in it (`from: contract: clause 4`), YAML cannot read it. Put the value in quotes: `from: "contract: clause 4"`. The error names the file and the line.

Install the package from the repository: `npm install github:YevgeniyKapustin/ProofTest`. The commands are `npx prooftest ...`.

> ProofTest prints its reports in Russian. Verdicts below are given in English with the exact Russian text next to them.

## Order of work

1. Write two or three requirements with a source (`from`) into `rows.yaml`.
2. Describe the participant and the one thing that these requirements cannot be checked without. Do not describe the whole product at once.
3. `npx prooftest words`: look at the words you got. If the description is incomplete, this command also says what is missing.
4. `npx prooftest new SHOP-01 > tests/SHOP-01.yaml`: a blank test. Fill it in and check it: `npx prooftest check`.
5. `npx prooftest run`, then `npx prooftest prove`: it skips each action in turn, and the test must turn red. This is expensive: the product starts again for every step, see "What `prove` costs" in the README. One test: `npx prooftest prove SHOP-01`.
6. `npx prooftest cover`: what is still not checked.

## The smallest description

A notes service over HTTP: a note is visible to its author and to the people the author shared it with.

```js
import { defineProduct, httpRequest, loadRows, startProcess, tempHome } from "prooftest";

export default defineProduct({
  rows: loadRows(new URL("./rows.yaml", import.meta.url)),

  // The product starts once per run. Its own port and folder, so that runs do not get in each other's way.
  async open() {
    const home = tempHome("notes");
    const base = "http://127.0.0.1:4100";
    const server = await startProcess("notes-server", ["--port", "4100", "--data", home.path], {
      ready: async () => (await fetch(`${base}/health`)).ok,   // or a sign in the log: /listening/
    });
    return { home, base, server };
  },
  async close({ home, server }) { await server.close(); home.remove(); },

  request: httpRequest({ base: (world) => world.base, headers: (actor) => ({ authorization: `Bearer ${actor.token}` }) }),
  refusal: (response) => response.body?.code,       // the refusal code from the response; no code - return String(response.status)
  journal: { read: ({ server }) => server.log() },  // goes into the failure report

  kinds: {
    user: {
      actor: true,
      async create(user, ctx) { Object.assign(user, await ctx.must(user, ["POST", "/users", { name: ctx.unique("user") }])); },
    },
    note: {
      params: { by: "user" },
      audience: ["by"],                              // who sees it right away
      draft: (note, ctx) => { note.text = ctx.unique("note "); },
      create: async (note, ctx) => { note.id = (await ctx.must(note.by, ["POST", "/notes", { text: note.text }])).id; },
      places: {                                      // every place where it can be seen
        "list": async (note, user, ctx) => (await ctx.read(user, "/notes")).some(({ id }) => id === note.id),
        "the note itself": async (note, user, ctx) => (await ctx.read(user, `/notes/${note.id}`, "not_found")) !== null,
      },
      picture: async (note, user, ctx) => ({ "note": await ctx.read(user, `/notes/${note.id}`) }),
    },
  },
  actions: {
    share: { params: { what: "note", with: "user" }, gives: ["with", "what"], refusals: ["not_found"], request: ({ what, with: whom }) => ["POST", `/notes/${what.id}/share`, { user: whom.id }] },
    hide:  { params: { what: "note", from: "user" }, takes: ["from", "what"], request: ({ what, from }) => ["DELETE", `/notes/${what.id}/share/${from.id}`] },
  },
});
```

```yaml
row: NOTE-01                # «The person the note is shared with sees it; others do not see it»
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
  "The person the note is shared with sees it": boris.sees
  "others do not see it": vera.never
```

## Description fields

| Field | What it holds |
| --- | --- |
| `rows` | requirements, usually `loadRows(url)` |
| `open`, `close` | start the product and stop it. What `open` returns is called `world` from then on |
| `request(actor, { method, path, body }, world)` | one call to the product, returns `{ status, body, text? }`. For HTTP there is `httpRequest`: the path is appended to `base`, so `base: (world) => world.base + "/api/v1"` and the path `/users` give `/api/v1/users`. Without HTTP, `path` is any name. If `run` does everything, you do not need this field |
| `refusal(response)` | the refusal code or `null` |
| `kinds`, `actions` | words for `given` and `when`, see below |
| `types` | your own types: a list of words or a function `(value, { at, fail })` |
| `timing` | `pollMs`: how often to look (200); `seenMs`: how long to wait for something to appear (15000) |
| `need` | a threshold for a product that answers differently each time: `"2 of 3"` |
| `jobs` | how many attempts run at once if `--jobs` is not given (4) |
| `journal` | `{ read(world), about(line, ctx)? }`: the product log for the failure report; `about` keeps the lines of this test |
| `outage(world, log)` | what did not work on the stand during the test, or `null`. No answer came and there is a failure here: the verdict is stand («стенд»), not failed («упало») |
| `always` | rules that are true after any step: `{ "rule": (ctx) => null or what is wrong }` |
| `shape`, `refusalShape`, `blame` | what is wrong with the shape of a response; what is wrong with the shape of a refusal; whose failure it is: stand («стенд») or limit («лимит») |
| `outcomes`, `accepted`, `differs` | for `cover`: the possible outcomes, what we do not check and why, how the stand differs from production |

### Kind: participant or thing

| Field | What it holds |
| --- | --- |
| `actor: true` | this is a participant: it acts (`by`) and sees |
| `params` | fields in `given`: `{ by: "user", with: "[user]?", left: "count" }` |
| `draft(item, ctx)` | make up values before creation; a refusal knows them too |
| `create(item, ctx)` or `madeBy: "action"` | how to create it. Store in `item` everything you will need: `id`, a token |
| `remove(item, ctx)` | clean up after it |
| `audience: ["by", "with"]` | the params that hold the people who see the thing. Not needed if the thing lies `in` another one |
| `places: { place: async (item, actor, ctx) => bool }` | where it is visible. List all places: a forgotten place is a leak nobody notices. `null`: this place does not apply to this thing |
| `arrives: "place"` | a new thing does not arrive at once: wait for it here until the next step |
| `expects` | expectations for `then`, see below |
| `picture(item, actor, ctx)` | what must stay the same after a refusal |
| `fields`, `private` | what can go into text as `{name.field}`; what must not be in a refusal |
| `family` | a shared name for several kinds, to use in `params` |

An expectation is `{ type, about, judge(want, item, ctx) }`, where `judge` returns `null` or what is wrong. It can also have: `negative: true` (checks that something is absent), `against: "other"` (a positive check must stand next to it), `once: true` (the value will not change any more, nothing to wait for). Common cases are ready:

- `flag("what is true", (item, ctx) => bool, "what to say if not")`;
- `...signs((item, ctx) => text)`: a pair `says` and `hides`: one of the signs is or is not in free text.

### Action

| Field | What it holds |
| --- | --- |
| `params` | step fields |
| `request(step, ctx)` | `[method, path, body]`. Or `run(step, ctx, at)` if one request is not enough |
| `ok`, `done(response, step, ctx, at)` | the right response code, if there is one; `done` runs after a successful response. Write what you take from the response into the created thing (`step.made`), or return it as an object: `done: ({ body }) => ({ number: body.number })` is the same as `done: ({ body }, step) => { step.made.number = body.number; }`. If the action creates nothing, the returned value goes into the step itself |
| an effect, at least one | `makes: { kind, in }`: creates a thing, it is in `step.made`; `gives: [who, what]` and `takes: [who, what]`: give and take away visibility; `ends: what`: deletes; `shows`: where to notice it: `{ then: ["what", "status"] }` or `{ step: ["action"] }`; `checks: true`: checks itself |
| `refusals` | the refusal codes this action can have |
| `alone: true` | touches the whole stand: the test runs after all others and alone |
| `happened(step, ctx)` | for an action that creates a condition: `null`, or why the condition did not come |

### What is in `ctx`

`world`; `unique(prefix)`: a random name; `must(actor, [method, path, body], code?)`: a call that must succeed, returns the body; `read(actor, path, "refusal code"?)`: a read, returns the body or `null` if this is an honest refusal; `until(ready, otherwise, ms)`: wait; `still(read, ms)`: wait until it stops changing; `fail`, `unsure`, `stand`: end with the verdict failed («упало»), not verified («не проверено»), stand («стенд»); `evidence.push({...})`: record something for the report and for `cover`; `cleanup(function)`: clean up at the end.

### Product as a separate process

`startProcess(command, args, { ready, env, cwd, logFile, name, timeoutMs })` waits until the process is ready and returns `log()`, `state()`, `alive()`, `stop()`, `restart()`, `close()`. It stops the process together with its children, even if the run was interrupted. If the product did not start, the error shows its last lines.

`tempHome(name)` returns `{ path, remove() }`. With `PROOFTEST_KEEP=1` the folder stays, so that you can look inside.

## Common mistakes

- **Step numbers.** `when[N]` in the report and `when.N` in `proves` count from 1.
- **Shared data.** Attempts and tests run at the same time. Everything a test creates must be its own: `ctx.unique`.
- **A pause instead of an event.** Wait for what the product itself reports: a log line, a state, a response. Use `ctx.until` for this.
- **A forgotten place.** Something removed from a list can still be visible in search, in a feed or by a direct link.
- **The condition did not come.** "The mail does not work" without `happened` passes even when the mail worked.
