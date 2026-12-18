# What the language got from the Vanessa tests

54 scenarios for a bot with a live model showed what the language was missing. Everything on the list is done.

| What got in the way | What there is now |
| --- | --- |
| A model's answer is random: one run proves nothing | the threshold `need: 2 of 3`, one verdict per test, no extra attempts |
| A test author's guess could not be told from the owner's rule. The author read "In private messages she answers everything" literally and took a correct silence for a bug | the `from` field on a requirement; without it, the requirement is marked |
| A Hermes restart affected neighbouring tests | `alone: true` on an action |
| There was no place to write a rule that is true for any answer | `always` in the product description |
| A check right after a step did not count | it counts |
| "Stays silent" passed on a dead bot too | `against` on an expectation |
| 31 of 31 requirements had a test, but half of the reasons to stay silent were never met | `cover`: a list of what is not checked, including the product's own outcomes |
| "Passed 2 times out of 3" was green, but behind the one failure there was a bug: the bot lost questions | the verdict flaky («нестабильно») with the reason for the failure |
| "While he is answering" could not be said in the language, a separate action was needed | `meanwhile: true` on a step |
| The test "the deciding model broke" passed, though the failure did not happen | `happened` on an action: no condition means not verified («не проверено») |
| The stand started the bot with other settings than the real installer | `differs`: `cover` prints the list of differences |
| A broken product response during preparation counted as not prepared («не подготовлено») | it is failed («упало») |
| You could not trust red until you read the bot log | next to a failure: the calls and the log lines during the test |
| The model returned an error, the bot stayed silent, the test failed | `outage`: no answer came and the stand had a failure, so the verdict is stand («стенд»), and the attempt does not count towards the threshold |
| Three attempts ran one after another, and a run took long | attempts run at once, long tests start first, `--failed` repeats only what did not pass |
| Starting Hermes, a temporary home and signs in text took a hundred lines of the description | ready-made `startProcess`, `tempHome`, `signs`, `flag`, `ctx.still` |

The stand itself gave six more false results, and the language cannot prevent them. Check these first:

- a 64x64 picture: in long text, the model recognised the colour in 22 cases of 32; at 800x600, in 32 of 32;
- a lost connection to the model looked like "the turn did not finish". Now it is the verdict stand («стенд»);
- "the person changed for the better" was shown by 28 identical compliments, and the bot fairly wrote down: "sucking up". Behaviour in a test must look like real behaviour;
- two runs with one bot token: the new Hermes shut down the old one. Everything a run owns must be its own;
- a test forbade a number that belongs in the answer;
- two attempts of one test fought over one queue: the bot studies chats one by one, and the test makes studying slow on purpose. The wait margin must take the neighbours into account.
