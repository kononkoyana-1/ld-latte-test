# Задача 3 — Сервис заявок на автоматизацию

Веб-сервис, в котором пользователь регистрируется, создаёт заявки на автоматизацию (бот, интеграция, отчёт и т. п.), ищет их, фильтрует по статусу и редактирует.

**Стек:** Vite + React + TypeScript + `@supabase/supabase-js`. Без UI-библиотек и без роутера: экраны переключаются через состояние, поэтому на Vercel не нужны rewrites. Вёрстка адаптивная, от 360 px.

## Возможности

- Регистрация, вход и выход по email и паролю (Supabase Auth).
- Заявка: название, описание, категория (Бот / Интеграция / Отчёт / Другое). Все поля обязательны.
- Статус: по умолчанию «Новая». Пользователь сам меняет его на «В работе» или «Завершена» на экране заявки.
- Список заявок: название, категория, дата создания, статус. Поиск по названию, фильтр по статусу. Заявку можно открыть и отредактировать.
- Защита от дублей:
  - кнопка «Сохранить» заблокирована, пока идёт сохранение;
  - `id` новой заявки генерируется на клиенте (`crypto.randomUUID()`) один раз на форму. Если повторная отправка вернула ошибку `23505` (такой ключ уже есть), это считается успехом.
- После сохранения показывается «Сохранено», при ошибке — понятный текст на русском.
- Доступ к данным ограничен RLS: каждый пользователь видит и меняет только свои заявки.

## Структура

```
src/
  main.tsx            точка входа
  App.tsx             все экраны: вход/регистрация, список, форма заявки
  supabase.ts         клиент Supabase, справочники, тип заявки, перевод ошибок на русский
  styles.css          адаптивные стили
supabase/schema.sql   таблица requests, check-ограничения, RLS, триггер updated_at
.env.example          шаблон переменных окружения
```

## 1. Настройка Supabase

1. Зарегистрируйтесь на <https://supabase.com> и создайте проект (**New project**). Запомните пароль БД; регион — любой ближайший.
2. Откройте **SQL Editor → New query**, вставьте содержимое [`supabase/schema.sql`](supabase/schema.sql) и нажмите **Run**. Скрипт создаст:
   - таблицу `public.requests` с check-ограничениями на категорию, статус и непустые поля;
   - `user_id` со значением по умолчанию `auth.uid()`;
   - RLS-политики на select / insert / update / delete с условием `auth.uid() = user_id`;
   - триггер, обновляющий `updated_at`.
3. Проверьте в **Table Editor**, что у таблицы `requests` включён RLS (значок «RLS enabled»).
4. **Authentication → Sign In / Providers → Email**: провайдер Email должен быть включён.
   - Опция **Confirm email** включена по умолчанию: после регистрации нужно перейти по ссылке из письма. Для быстрой проверки её можно выключить.
5. **Authentication → URL Configuration**: в **Site URL** укажите адрес приложения (локально `http://localhost:5173`, после деплоя — домен Vercel). На этот адрес ведёт ссылка из письма подтверждения.
6. **Project Settings → API** (или **Connect**): скопируйте **Project URL** и **anon public** key — они понадобятся в `.env`.

> Ключ `service_role` в приложение **не** добавляйте: он обходит RLS.

## 2. Локальный запуск

Нужен Node.js 20+.

```bash
cd task3-requests-app
npm install
cp .env.example .env      # впишите VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY
npm run dev               # http://localhost:5173
```

Сборка production-версии: `npm run build` (результат в `dist/`), просмотр: `npm run preview`.

Ключи берутся только из переменных окружения. Файл `.env` в `.gitignore` и в репозиторий не попадает. Если переменные не заданы, приложение покажет сообщение об этом.

## 3. Деплой на Vercel

1. Отправьте репозиторий на GitHub.
2. На <https://vercel.com> нажмите **Add New → Project** и импортируйте репозиторий.
3. В настройках проекта:
   - **Root Directory:** `task3-requests-app`;
   - **Framework Preset:** Vite (определится сам);
   - Build Command `npm run build`, Output Directory `dist` — значения по умолчанию.
4. В **Environment Variables** добавьте `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY` (те же значения, что в `.env`).
5. Нажмите **Deploy**.
6. Полученный домен (`https://<project>.vercel.app`) укажите в Supabase: **Authentication → URL Configuration → Site URL**.

Rewrites не нужны: у приложения один URL, экраны переключаются без роутера.

> Переменные `VITE_*` подставляются при сборке. После их изменения в Vercel сделайте **Redeploy**.

## 4. Проверка RLS curl-запросом

Идея: пользователь A создаёт заявку, пользователь B со своим токеном пытается её прочитать, изменить и удалить и ничего не получает.

1. Зарегистрируйте в приложении двух пользователей, A и B (или создайте их в **Authentication → Users → Add user** с отметкой **Auto Confirm User**).
2. Войдите как A, создайте заявку. Её `id` возьмите в **Table Editor → requests**.
3. Выполните в терминале:

```bash
export SUPABASE_URL="https://<project-ref>.supabase.co"
export ANON_KEY="<anon public key>"
export REQUEST_ID="<id заявки пользователя A>"

# Токен пользователя B
TOKEN_B=$(curl -s "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
  -d '{"email":"b@example.com","password":"<пароль B>"}' \
  | sed -E 's/.*"access_token":"([^"]+)".*/\1/')

# Чтение чужой заявки → []
curl -s "$SUPABASE_URL/rest/v1/requests?id=eq.$REQUEST_ID" \
  -H "apikey: $ANON_KEY" -H "Authorization: Bearer $TOKEN_B"

# Изменение чужой заявки → [] (ни одна строка не обновлена)
curl -s -X PATCH "$SUPABASE_URL/rest/v1/requests?id=eq.$REQUEST_ID" \
  -H "apikey: $ANON_KEY" -H "Authorization: Bearer $TOKEN_B" \
  -H "Content-Type: application/json" -H "Prefer: return=representation" \
  -d '{"status":"Завершена"}'

# Удаление чужой заявки → []
curl -s -X DELETE "$SUPABASE_URL/rest/v1/requests?id=eq.$REQUEST_ID" \
  -H "apikey: $ANON_KEY" -H "Authorization: Bearer $TOKEN_B" \
  -H "Prefer: return=representation"

# Вставка заявки от имени A → ошибка 42501 (new row violates row-level security policy)
curl -s -X POST "$SUPABASE_URL/rest/v1/requests" \
  -H "apikey: $ANON_KEY" -H "Authorization: Bearer $TOKEN_B" \
  -H "Content-Type: application/json" \
  -d '{"user_id":"<uuid пользователя A>","title":"x","description":"x","category":"Бот"}'

# Без токена (только anon key) → []
curl -s "$SUPABASE_URL/rest/v1/requests" -H "apikey: $ANON_KEY"
```

Ожидаемо: везде пустой массив `[]` или ошибка `42501`, а заявка A в Table Editor не изменилась. Для контроля тот же GET с токеном пользователя A возвращает заявку.

## Использование AI

- Код приложения, `supabase/schema.sql` и этот README сгенерированы Claude Code (Anthropic) по моему техническому заданию: стек, требования к полям, RLS, защите от дублей и составу README.
- AI проверил, что проект собирается (`npm run build`: проверка типов TypeScript и сборка Vite). Работа с реальным проектом Supabase, деплой на Vercel и curl-проверка RLS этим не покрыты: их нужно выполнить вручную по шагам выше.

## Известные недоработки

- Поиск и фильтр работают на клиенте по всем загруженным заявкам; пагинации нет. Для сотен и тысяч заявок стоит перенести их в запрос (`ilike`, `eq`) и добавить постраничную загрузку.
- Удаления заявки в интерфейсе нет (политика RLS на delete при этом есть).
- Нет восстановления пароля и смены email.
- Если в Supabase включено подтверждение email, регистрация на уже существующий email не возвращает ошибку (защита от перебора адресов): пользователь увидит «подтвердите email», но письмо не придёт.
- Через API пользователь может изменить у своей заявки `created_at`: на уровне БД это поле не защищено от UPDATE.
- `crypto.randomUUID()` доступен только в защищённом контексте: на HTTPS и на `localhost`. По HTTP с IP-адреса в локальной сети форма создания не сработает.
- Список не обновляется в реальном времени: изменения из другой вкладки видны после возврата к списку.
- Тестов нет.
