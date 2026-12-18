# ProofTest

A language for behavioral tests in integration checks. A test is a YAML form: who takes part, what they do, and what is true afterwards. The main rule: **for every phrase of a requirement, the test shows proof**. No proof, and the test is rejected before it runs.

```yaml
row: SHOP-03            # requirement: "Money is charged once; stock goes down by exactly one"
given:
  anna: { is: buyer, money: 100 }
  tea:  { is: goods, by: anna, price: 30, left: 5 }
  box:  { is: order, by: anna, of: tea }
when:
  - { by: anna, do: pay, what: box, then: { anna: { money: 70 } } }
  - { by: anna, do: repeat, what: box }
then:
  box:  { status: paid }
  anna: { money: 70 }
  tea:  { left: 4 }
proves:
  "Money is charged once": anna.money
  "stock goes down by exactly one": tea.left
```

The language knows nothing about your product. The words (`buyer`, `pay`, `money`) and access to the product come from a product description: one file.

> ProofTest prints its reports in Russian. Below, each verdict and message is given in English with the exact Russian text next to it.

## What it does on its own

- Rejects weak tests: an action whose effect is not checked, a refusal with no successful example next to it, "can't see" without someone who can, a requirement phrase without proof.
- Waits for an event, not for time, and cleans up after itself.
- Tells a broken product from a broken test stand. Verdicts: passed («прошло»), flaky («нестабильно»), failed («упало»), not verified («не проверено»), not prepared («не подготовлено»), stand («стенд»), limit («лимит»), rejected («отклонён»).
- `prove` tests the test itself: it skips each action in turn, and the test must turn red.

## Try it

You need Node 22 or newer.

```bash
npm install
npm run example                                              # a chat with five requirements
CHAT_BUGS=feed-open-removed npm run example                  # the same chat with a bug: the test finds it
node src/cli.mjs words --config example/shop/prooftest.config.mjs        # the product vocabulary
node src/cli.mjs new SHOP-02 --config example/shop/prooftest.config.mjs  # a blank test for a requirement
npm test
```

Commands: `words`, `new`, `check`, `run`, `cover`, `prove`. Details: `node src/cli.mjs`.

### What `prove` costs

`prove` costs more than `run`. For each test it makes one run with no changes, plus one run for every action that can be skipped. Each of these runs starts the product again. A test with 5 actions is up to 6 product starts. If the product starts in 5 seconds and the test takes 2, that is about 40 seconds per test.

- `prove` writes its progress to stderr: `… SHOP-01: без шага 2 из 3 (pay)` ("without step 2 of 3").
- `prove SHOP-01` checks one test and its variants (`SHOP-01.yaml`, `SHOP-01.<variant>.yaml`). Use it after you edit one test.
- `prove --jobs 4` runs four tests at once. By default tests run one at a time, because each check has its own product instance: `open()` must take a free port and its own directory (`tempHome`). Tests with `alone` run after all others, one at a time.
- `prove` does not check a test that does not pass: it prints «не проходит» ("does not pass") and the reason. Fix the test with `run` first.

## When a test fails

Next to the reason, `run` prints the calls to the product and the lines of its log during the test. This is usually enough to tell a product bug from a stand failure.

- Stand («стенд»): no answer came, and the stand had a failure at that time, for example the model returned an error. This says nothing about the product. If the product showed something extra, the test failed («упало»), even with a stand failure.
- `run --failed` repeats only what did not pass last time.
- `run --junit report.xml` writes a report for CI.
- A stand-failure attempt does not count towards the threshold: another attempt runs instead. After the second one, the test stops.

Tests, and the attempts of one test, run in parallel, four at a time (`--jobs`). Long ones start first.

## How to write a test

| Section | What it holds |
| --- | --- |
| `row` | the requirement number from `rows.yaml` |
| `given` | participants and things: `name: { is: kind, ... }` |
| `when` | actions in order: `{ by: who, do: what, ... }`; steps are numbered from 1: `when.1` is the first step, the report uses the same numbers ("шаг 1", step 1); `refused: code` expects a refusal; `then` is what is true right after the step; `meanwhile: true` runs the step at the same time as the previous one |
| `then` | for a participant: `sees`, `loses` (saw it, and no longer sees it), `never` (never saw it); for a thing: what is expected of it |
| `row`, file name | name the file `NUMBER.yaml` or `NUMBER.<variant>.yaml`: `SHOP-03.yaml`, `SHOP-03.double.yaml` |
| `proves` | `"words from the requirement": name.check`, `when.2`, or a list |
| `gap` | what the test does not check, and why |

### Simultaneous steps

A double click, a follow-up message, a cancel halfway through: the next step starts while the previous one is still going.

```yaml
when:
  - { by: anna, do: pay, what: box }
  - { by: anna, do: pay, what: box, meanwhile: true }
then:
  anna: { money: 70 }     # charged once
```

If the first step finished too early, the verdict is not verified («не проверено»), not passed. You cannot expect a refusal among simultaneous steps: you cannot know in advance who will be refused.

### Hidden and nested

`loses` and `never` on a container (a room, a repository, a folder) need the same conclusion about what is inside it. Create a thing inside and add it to the same `loses` or `never`: the room itself can disappear while its messages stay visible. Without this, the test is rejected before it runs: «скрыта, а про то, что внутри, ничего не сказано» ("hidden, but nothing is said about what is inside").

## Requirements

They live in `rows.yaml`:

```yaml
SHOP-03:
  when: The buyer pays for the same order again
  then: Money is charged once, stock goes down by exactly one
  from: contract with the shop, clause 4   # where the requirement comes from; without a source it is marked as a guess
  need: 2 of 3                             # optional: a threshold for a product that answers differently each time
```

The threshold decides whether to stop a release, but it does not hide the failure. Passed 2 times out of 3: the verdict is flaky («нестабильно»), with the reason for the failure. A real bug often stands behind it.

## What the tests do not check

`prooftest cover` prints a list, not percentages: requirements without a test, and actions, refusals and expectations that no test uses. Weak tests easily make percentages high. Every item of the list must become a test, deleted code, or a note with a reason.

Such a list sees only what you remembered. To find what you forgot, list all possible outcomes of the product in its description, and say how to find them in a run record:

```js
outcomes: {
  "decision reasons": { all: ["addressing", "noise", "rate_limited"], of: (record) => record.reason },
},
accepted: { rate_limited: "the limit is per hour, and the stand clock cannot be moved" },
```

```bash
prooftest run --json > run.json
prooftest cover run.json        # names the outcomes that no test ever met
```

`all` can also be a function, if the list is easier to read from the product itself. `cover` also names an outcome that is not in the list, and a reason that is no longer needed. Run records are `ctx.evidence`; the product description adds to them.

## How to connect your product

Step by step, with the smallest example and a list of all fields: [docs/connect.md](docs/connect.md). Examples:

- [`example/chat`](example/chat/prooftest.config.mjs): a service over HTTP, who sees what;
- [`example/shop`](example/shop/prooftest.config.mjs): no HTTP, money and stock;
- [`example/vanessa`](example/vanessa/README.md): a bot with a live model inside a real Hermes: a separate process, a log, network failures.

Useful things that are easy to miss:

- `journal` and `outage`: where the product log is, and how to find a stand failure in it. Without them, you have to take a red result on trust;
- `need: "2 of 3"` on the product: a threshold for all requirements at once;
- `always`: rules that are true after any step of any test, for example "service tags do not go to the chat";
- `alone: true` on an action: a test with it runs after all others and with no neighbours (a restart, a change of shared settings);
- `happened` on an action that creates a condition ("break the mail"): it returns a reason if the condition never came. The verdict is then not verified («не проверено»), not passed;
- `going()` on an action with `run`: call it when the action is already going, and the `meanwhile` step starts after that. Actions with `request` do this on their own, right after sending;
- `differs`: how the stand differs from production, and what the tests will miss because of it. `cover` prints this next to what is not verified;
- `against` on an expectation: "stays silent" needs someone nearby who got an answer, or the test will pass on a dead product. You can name several; any one is enough.

## When you don't need it

For unit tests and for checking how screens look.

## Not done yet

- A race where one of the simultaneous steps is refused ("two people buy the last ticket").
- Hints in the editor: the product vocabulary is visible only through `words`.
