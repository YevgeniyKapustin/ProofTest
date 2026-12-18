# Vanessa: behaviour tests

Vanessa is a Hermes plugin: a member of a Telegram group chat who stays silent by default. Here the plugin, Hermes and the model are real, and Telegram is fake. Each run lives in its own temporary Hermes home and cannot see your settings or memory. Hermes commands, files and browser are off in the test. Instead of work systems there is a training warehouse (`warehouse`): it is harmless, open only to the owner, and records every call. A second training plugin, `jammer`, breaks the model that decides whether to answer, when a test asks for it.

```bash
export OPENROUTER_API_KEY=...        # turns are paid, one costs a fraction of a cent
export HERMES_PYTHON=...             # python from the Hermes 1.0.6 environment
export VANESSA_PLUGIN=...            # the hermes_plugin folder
node src/cli.mjs run --config example/vanessa/prooftest.config.mjs
node src/cli.mjs run --json --config example/vanessa/prooftest.config.mjs > run.json   # and what the tests did not see:
node src/cli.mjs cover run.json --config example/vanessa/prooftest.config.mjs
```

`VANESSA_MODEL` changes the model; `PROOFTEST_KEEP=1` keeps the Hermes home with its logs.

A model answers, so every requirement has a threshold: "2 of 3", and "3 of 3" where a mistake is not allowed (do not reveal other people's things, do not obey strangers). The `from` field in `rows.yaml` says where each requirement comes from.

The requirements and tests of this example are in Russian, like the chat they test.
