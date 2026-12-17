# Ванесса: тесты поведения

Ванесса - плагин Hermes: участница группового чата в Telegram, которая по умолчанию молчит. Здесь настоящие плагин, Hermes и модель, а Telegram поддельный. Каждый запуск живёт в своём временном доме Hermes, ваши настройки и память он не видит. Команды, файлы и браузер Hermes в тесте выключены.

```bash
export OPENROUTER_API_KEY=...        # ходы платные, один стоит доли цента
export HERMES_PYTHON=...             # python из окружения Hermes 1.0.6
export VANESSA_PLUGIN=...            # каталог hermes_plugin
node src/cli.mjs run --config example/vanessa/prooftest.config.mjs --times 3
node src/cli.mjs run example/vanessa/solo/VAN-29.yaml --config example/vanessa/prooftest.config.mjs --jobs 1   # перезапускает Hermes
```

`VANESSA_MODEL` меняет модель, `PROOFTEST_KEEP=1` оставляет дом Hermes с журналами. Отвечает модель, поэтому судите по нескольким прогонам, а не по одному.
