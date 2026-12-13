# ld-latte-test

Тестовое задание: три задачи. Ниже все ссылки для сдачи.

## Ссылки для сдачи

| Задача | Что сдаётся | Ссылка |
|---|---|---|
| 1. Telegram-бот | Workflow (JSON) | [task1-telegram-bot/workflow.json](task1-telegram-bot/workflow.json) |
| 1. Telegram-бот | Бот в Telegram | [@sertest_ai_bot](https://t.me/sertest_ai_bot) |
| 1. Telegram-бот | Описание | [task1-telegram-bot/README.md](task1-telegram-bot/README.md) |
| 1. Telegram-бот | Тестовая таблица | [Google Sheets](https://docs.google.com/spreadsheets/d/1-xIJNkwNDqDyc96HN1bO5NkwmpoPVJx0gkP0LvE6lx0/edit) |
| 1. Telegram-бот | Видео-демо | [YouTube](https://youtu.be/QqXYyIOiJ2k) |
| 2. Instagram | План со схемой | [task2-instagram/plan.md](task2-instagram/plan.md) |
| 2. Instagram | Схема (PNG) | [task2-instagram/scheme.png](task2-instagram/scheme.png) |
| 3. Приложение заявок | Код | [task3-requests-app/](task3-requests-app/) |
| 3. Приложение заявок | Схема БД (Supabase) | [task3-requests-app/supabase/schema.sql](task3-requests-app/supabase/schema.sql) |
| 3. Приложение заявок | Демо | <https://ld-latte-test.vercel.app> |
| 3. Приложение заявок | Описание | [task3-requests-app/README.md](task3-requests-app/README.md) |
| 3. Приложение заявок | Видео-демо | [YouTube](https://youtu.be/sp8EPX2KD5E) |

> **Регистрация в приложении задачи 3:** после регистрации на почту приходит письмо подтверждения, вход возможен после перехода по ссылке из него. Встроенная почта Supabase отправляет ограниченное число писем в час, поэтому при частых регистрациях письмо может прийти с задержкой.

## Структура репозитория

```
README.md                 ← все ссылки для сдачи
task1-telegram-bot/       workflow.json, README.md
task2-instagram/          plan.md (схема Mermaid внутри), scheme.png
task3-requests-app/       код, supabase/schema.sql, README.md
```

## Использование AI

- **Инструменты:** Claude Code (Anthropic) — во всех трёх задачах.
- **Что делал AI:** код узла Code в n8n, код приложения и SQL-схема для Supabase, черновик плана подключения Instagram со сверкой по документации Meta, тексты README.
- **Что делала я:** ставила задачу и требования, настраивала n8n, Google Таблицу, Supabase и Vercel, проверяла результат вручную (бот — по сценариям из задания в Telegram, приложение — в браузере и с телефона).
- **Проблемы и исправления** описаны в README каждой задачи: [задача 1](task1-telegram-bot/README.md#использование-ai), [задача 3](task3-requests-app/README.md#использование-ai).
