# Задача 2 — подключение Instagram-аккаунтов компании к сбору статистики

**Цель.** Каждый день автоматически забирать статистику всех Instagram-аккаунтов компании (подписчики, просмотры, охват, метрики публикаций) и складывать её в одну таблицу отчётности. Сборщик — n8n по расписанию.

> Всё сверено с документацией Meta for Developers на 12.12.2026, актуальная версия Graph API — **v27.0**. Ссылки стоят в тексте, полный список — в конце.

---

## 0. Выбор способа подключения

| Критерий | Instagram API with **Instagram Login** | Instagram API with **Facebook Login** (Page + Business Portfolio + System User) |
|---|---|---|
| Как подключается аккаунт | Владелец входит под логином Instagram ([Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login)) | IG-аккаунт привязан к Facebook-странице, оба — ассеты Business Portfolio ([Facebook Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login)) |
| Нужна Facebook-страница | Нет | Да |
| Хост API | `graph.instagram.com` | `graph.facebook.com` |
| Разрешения для статистики | `instagram_business_basic`, `instagram_business_manage_insights` | `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement` (+ `pages_show_list`, `business_management`) ([Insights](https://developers.facebook.com/documentation/instagram-platform/insights)) |
| Токен | Instagram User token: 1 час → 60 дней, продлевать для каждого аккаунта ([Refresh](https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token)) | **Один токен System User на все аккаунты портфолио**: бессрочный или 60-дневный с продлением через API ([System Users](https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens)) |
| Зависимость от сотрудника | Токен привязан к логину аккаунта | Токен принадлежит портфолио компании |
| Добавить новый аккаунт | Каждый раз OAuth и новый токен | Назначить ассет System User, токен тот же |
| Статистика сторис через webhook `story_insights` | Нет | Да (только Facebook Login) ([Insights](https://developers.facebook.com/documentation/instagram-platform/insights)) |
| `total_likes` / `total_comments` / `total_views` (с учётом рекламы и Facebook) | Нет | Да (только Facebook Login) ([Media Insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights)) |
| Доступ без App Review | Standard Access, если аккаунты свои | То же: Standard Access достаточно для своих аккаунтов ([Overview](https://developers.facebook.com/documentation/instagram-platform/overview)) |
| Для нового Meta App | **Недоступно**: «Newly created apps can't set up the Instagram API with Instagram Login» ([Migration guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide)) | Доступно. Meta относит этот вариант к «existing Page-linked integrations» ([Overview](https://developers.facebook.com/documentation/instagram-platform/overview)) |

**Выбор: Facebook Login + Business Portfolio + токен System User.**

| Почему | |
|---|---|
| 1 | Instagram Login нельзя настроить в новом приложении, а приложения у компании, скорее всего, ещё нет |
| 2 | Один токен на все аккаунты, принадлежит компании, не зависит от сотрудников |
| 3 | Аккаунты свои, значит хватает Standard Access: не нужны App Review и Business Verification |
| 4 | Больше данных для отчётности: `total_*` метрики и webhook сторис есть только в Facebook Login |
| 5 | Дешёвая миграция: рекомендованный Meta для новых интеграций [Unified Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login) использует тот же хост `graph.facebook.com`, те же `instagram_*` разрешения и токен системного пользователя портфолио. Код сборщика не изменится, поменяется только способ выдачи токена |

Риск и запасной вариант: если у какого-то аккаунта нельзя завести или привязать Facebook-страницу, подключаем его через **Unified Login** (страница не нужна, портфолио нужно). Для этого в приложении создаётся конфигурация с `instagram_manage_insights`, и выдаётся Business Integration System User token ([Get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started)). ID аккаунтов тогда берутся из `GET /me/assigned_instagram_accounts`.

---

## 1. Схема

![Схема реализации](scheme.png)

Та же схема в формате Mermaid (отображается на GitHub):

```mermaid
flowchart LR
    subgraph BP["Business Portfolio компании"]
        IG1["IG Business / Creator аккаунт 1"]
        IG2["IG аккаунт N"]
        PG["Facebook-страницы<br/>(привязаны к IG)"]
        SU["System User<br/>(Admin)"]
    end
    IG1 --- PG
    IG2 --- PG
    APP["Meta App (тип Business)<br/>Instagram API<br/>with Facebook Login"]
    SU -- "назначены ассеты:<br/>App, Pages, IG" --> APP
    APP -- "Generate token<br/>instagram_manage_insights и др." --> TOK["Токен System User"]
    TOK --> CRED["n8n Credentials<br/>(зашифровано)"]
    subgraph N8N["n8n, ежедневно 06:00"]
        CRON["Schedule Trigger"] --> LIST["Список активных<br/>аккаунтов из БД"]
        LIST --> LOOP["Loop по аккаунтам"]
        LOOP --> REQ["HTTP Request<br/>graph.facebook.com/v27.0<br/>fields + insights + media"]
        REQ --> NORM["Code: нормализация"]
        NORM --> UPS["Postgres / Supabase<br/>UPSERT (дата, аккаунт)"]
        REQ -. ошибка .-> ALERT["Алерт в Telegram"]
    end
    CRED --> REQ
    UPS --> DB[("БД: ig_daily_account_stats<br/>ig_media_daily")]
    DB --> REP["Отчётность:<br/>Looker Studio / Google Sheets"]
```

---

## 2. Пошаговый план по ролям

| # | Кто | Шаг |
|---|---|---|
| 1 | Владелец аккаунта | Перевести аккаунт в **Business** или **Creator** |
| 2 | Владелец аккаунта | Привязать аккаунт к Facebook-странице компании ([справка](https://help.instagram.com/570895513091465)) |
| 3 | Админ портфолио | В [Business Settings](https://business.facebook.com/settings) добавить страницу и IG-аккаунт как ассеты компании |
| 4 | Админ портфолио | Дать техспециалисту роль в портфолио и доступ к ассетам |
| 5 | Техспециалист | Создать Meta App типа **Business**, принадлежащее портфолио, и добавить *Instagram → API setup with Facebook login* |
| 6 | Админ портфолио | Создать **System User** (Admin), назначить ему App, страницы и IG-аккаунты; на странице задача *Insights* или *Full control* ([задачи страниц](https://developers.facebook.com/documentation/instagram-platform/overview#tasks)) |
| 7 | Техспециалист | System User → Generate token → App → scopes `instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`, `business_management`. Срок — см. раздел 4 |
| 8 | Техспециалист | `debug_token`, затем ID аккаунтов: `GET /me/accounts?fields=name,instagram_business_account{id,username}` |
| 9 | Техспециалист | Создать таблицы (раздел 5), заполнить `ig_accounts` |
| 10 | Техспециалист | Импортировать workflow в n8n, создать credential, прогнать вручную |
| 11 | Техспециалист | Подключить отчётность, настроить алерты |
| 12 | Автоматически | Каждый день в 06:00: статистика аккаунтов за «вчера» и перезапись 2 предыдущих дней, upsert |
| 13 | Автоматически | Каждый день: публикации за последние 30 дней → снимок их метрик |
| 14 | Автоматически | Каждый час: активные сторис (их статистика живёт 24 часа) |
| 15 | Автоматически | Еженедельно: `debug_token` → алерт; при 60-дневном токене — продление |
| 16 | Владелец + техспециалист | Новый аккаунт: шаги 1–3, назначить ассет System User, добавить строку в `ig_accounts`. Токен не меняется |

---

## 3. Метрики

Базовый URL `https://graph.facebook.com/v27.0/` (версию держим в одной переменной n8n). Для всех `/insights` нужны `instagram_basic`, `instagram_manage_insights` и `pages_read_engagement`.

### 3.1 Аккаунт — [Account Insights](https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights)

| Показатель | Эндпоинт / параметры | Период | Ограничения |
|---|---|---|---|
| Подписчики (всего) | `GET /{ig-user-id}?fields=followers_count,follows_count,media_count` ([IG User](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user)) | Снимок «сейчас» | Истории нет, поэтому снимок сохраняем каждый день сами |
| Подписки и отписки | `/insights?metric=follows_and_unfollows&period=day&metric_type=total_value&breakdown=follow_type` | `day` | Нужно ≥100 подписчиков. `follower_count` в списке метрик v27 отсутствует, поэтому не используем |
| Просмотры | `metric=views&period=day&metric_type=total_value` | `day` | Заменяет `impressions`, удалённые для всех версий с 21.04.2025. Разбивки `follower_type`, `media_product_type`. Метрика «in development» |
| Охват | `metric=reach&period=day&metric_type=total_value` | `day` | Уникальные аккаунты, суммировать по дням нельзя. Разбивки `media_product_type`, `follow_type`. Оценочная метрика |
| Вовлечённость | `metric=accounts_engaged,total_interactions,likes,comments,shares,saves,replies,reposts&period=day&metric_type=total_value` | `day` | Только `total_value`. `likes`/`comments` — органика |
| Клики по контактам | `metric=profile_links_taps&period=day&metric_type=total_value` | `day` | `profile_views`, `website_clicks`, `email_contacts` и подобные удалены с 08.01.2025 ([Changelog](https://developers.facebook.com/documentation/instagram-platform/changelog)) |
| Демография (опц.) | `metric=follower_demographics&period=lifetime&metric_type=total_value&timeframe=this_month&breakdown=country` | `lifetime` | ≥100 подписчиков, топ-45 значений, `since`/`until` не поддерживаются |

### 3.2 Публикации — [Media Insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights)

| Показатель | Эндпоинт / параметры | Период | Ограничения |
|---|---|---|---|
| Список публикаций | `GET /{ig-user-id}/media?fields=id,media_type,media_product_type,timestamp,permalink,like_count,comments_count,saved_count,shares_count` | — | Пагинация по `paging.next`. `saved_count`/`shares_count` добавлены 22.04.2026 |
| Посты, карусели | `GET /{media-id}/insights?metric=views,reach,likes,comments,saved,shares,reposts,total_interactions,total_views,total_likes,total_comments` | `lifetime` | `impressions` недоступна для медиа после 02.07.2024. `plays`, `clips_replays_count` удалены 21.04.2025, `video_views` — 08.01.2025. Для элементов внутри карусели данных нет |
| Reels | то же + `ig_reels_avg_watch_time,ig_reels_video_view_total_time,reels_skip_rate` (`crossposted_views`, `facebook_views` — только если ролик опубликован и в Facebook) | `lifetime` | Метрики «in development» и оценочные. Дневной прирост = разница снимков |
| Stories | `metric=views,reach,replies,shares,total_interactions,navigation,link_clicks,follows,profile_visits` | `lifetime` | **Только 24 часа**. Если значение меньше 5, возвращается ошибка `10` («Not enough viewers»). `replies` = 0 для Европы и Японии |

### 3.3 Общие ограничения

| Тема | Правило (источник) |
|---|---|
| Глубина истории | Метрики аккаунта хранятся до **90 дней**, метрики публикаций — до **2 лет** ([Insights](https://developers.facebook.com/documentation/instagram-platform/insights), [Media Insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights)). Поэтому историю аккаунта загружаем сразу при подключении |
| Окно дат | `since`/`until` — Unix time, включительно; без них API отдаёт последние 24 часа. Запрашиваем по одному дню |
| Задержка | Данные могут запаздывать до 48 часов, поэтому перезаписываем 3 последних дня (upsert) |
| Время | Ответы в UTC. Суточный `end_time` вида `T07:00:00+0000` / `T08:00:00+0000` соответствует полуночи по Pacific Time. Дату в БД берём из `end_time` минус 1 день |
| Пустые данные | Если данных нет, приходит пустой `data`, а не `0`. Пишем `NULL` |
| Разбивки | Если в одном запросе метрика не поддерживает `breakdown`, API отвечает «An unknown error has occurred». Метрики с разбивками запрашиваем отдельно |
| Лимит запросов | Instagram BUC, отдельно для каждой пары «приложение + аккаунт» за скользящие 24 часа: **4800 × число показов** контента аккаунта за 24 часа ([Rate Limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting)). При превышении код `80002`. Нагрузка видна в заголовке `X-Business-Use-Case-Usage` |
| Экономия | Несколько метрик в одном `metric=`, вложенные поля `media{insights.metric(...)}`, Batch API. Пауза 1–2 с между аккаунтами |

---

## 4. Токены

| Вопрос | Выбранный вариант: System User ([docs](https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens)) | Для справки: Instagram Login |
|---|---|---|
| Получение | Business Settings → Users → System users → **Generate new token** → App + scopes. Либо `POST /{system-user-id}/access_tokens` (с `appsecret_proof`) | OAuth → code → short-lived (1 час) → `GET /access_token?grant_type=ig_exchange_token` → long-lived |
| Срок жизни | Два типа: **бессрочный** или **60 дней** (`set_token_expires_in_60_days=true`). Meta рекомендует 60-дневный, а для части бизнесов он обязателен | 60 дней |
| Продление | Для 60-дневного: `GET /oauth/access_token?grant_type=fb_exchange_token&client_id&client_secret&set_token_expires_in_60_days=true&fb_exchange_token={token}` → новый токен на 60 дней, старый работает до своей даты. Затем `GET /oauth/revoke` для старого | `GET /refresh_access_token?grant_type=ig_refresh_token`: токену ≥24 часов, срок не истёк |
| Наш выбор | **60-дневный + автоматическое продление** в n8n раз в неделю. Если в портфолио это не требуется и нужна простота — бессрочный с ручной ротацией раз в квартал | — |
| Хранение | 60-дневный токен перезаписывается автоматически, поэтому храним его в БД в зашифрованном виде (Supabase Vault / pgcrypto), а n8n читает его перед запуском. App Secret — только в n8n Credentials (шифруются `N8N_ENCRYPTION_KEY`). Не хранить в workflow JSON, git, логах и таблице отчётности | Отдельный токен на аккаунт + `expires_at` |
| Когда слетает | Отозван, ассет снят с System User, приложение удалено из портфолио, 60-дневный не продлили | Не продлили, сменили пароль, отозвали доступ |
| Контроль | Еженедельно `debug_token`: `is_valid`, `expires_at`, `scopes`, `granular_scopes`. Алерт за 7 дней до истечения | То же |

---

## 5. Несколько аккаунтов и ежедневное сохранение

```sql
create table ig_accounts (
  ig_user_id text primary key,
  username   text not null,
  page_id    text,
  is_active  boolean not null default true,
  added_at   timestamptz not null default now()
);

-- одна строка на (дата, аккаунт)
create table ig_daily_account_stats (
  stat_date          date not null,          -- end_time − 1 день (сутки по Pacific Time)
  ig_user_id         text not null references ig_accounts,
  followers_count    int,                     -- снимок fields, только за дату сбора
  follows_count      int,
  media_count        int,
  new_follows        int,                     -- follows_and_unfollows, разбивка follow_type (значения сверить на этапе 6)
  unfollows          int,                     -- то же, вторая часть разбивки
  views              int,
  reach              int,
  accounts_engaged   int,
  total_interactions int,
  likes int, comments int, shares int, saves int, reposts int,
  profile_links_taps int,
  raw                jsonb,                   -- исходный ответ API
  collected_at       timestamptz not null default now(),
  primary key (stat_date, ig_user_id)
);

-- снимок метрик публикации на дату
create table ig_media_daily (
  snapshot_date date not null,
  media_id      text not null,
  ig_user_id    text not null references ig_accounts,
  media_product_type text, published_at timestamptz, permalink text,
  views int, reach int, likes int, comments int, saved int, shares int, reposts int,
  total_interactions int, total_views int, avg_watch_time_ms int,
  raw jsonb, collected_at timestamptz not null default now(),
  primary key (snapshot_date, media_id)
);

-- upsert: повторный запуск обновляет строку, а не создаёт дубль
insert into ig_daily_account_stats as t (stat_date, ig_user_id, followers_count, views, reach, raw)
values ($1, $2, $3, $4, $5, $6)
on conflict (stat_date, ig_user_id) do update set
  followers_count = coalesce(excluded.followers_count, t.followers_count),
  views = excluded.views, reach = excluded.reach,
  raw = excluded.raw, collected_at = now();
```

| Правило | Зачем |
|---|---|
| Цикл по `ig_accounts where is_active` | Новый аккаунт = одна строка |
| *Continue On Fail* на HTTP-нодах, ошибки — в `ig_collect_log` | Сбой одного аккаунта не останавливает остальные |
| `coalesce` для `followers_count` | Перезапись прошлых дней не затирает снимок |
| Перезапись 3 последних дней | Задержка данных до 48 часов |
| `raw jsonb` | Пересчёт без новых запросов, если Meta переименует метрику |
| Google Sheets вместо БД: ключ `date\|ig_user_id`, нода *Append or Update* | Тот же upsert |

---

## 6. План проверки по этапам

| Этап | Чем | Критерий «ок» |
|---|---|---|
| 1. Аккаунт | Instagram | Business/Creator, привязан к странице портфолио |
| 2. Портфолио | Business Settings | System User назначен на App, Page, IG |
| 3. Токен | [Access Token Debugger](https://developers.facebook.com/tools/debug/accesstoken/) / `GET /debug_token?input_token={t}&access_token={app_id}\|{app_secret}` | `is_valid=true`, тип System User, нужные `scopes`, ID страниц в `granular_scopes`, ожидаемый `expires_at` |
| 4. ID аккаунтов | [Graph API Explorer](https://developers.facebook.com/tools/explorer/): `me/accounts?fields=instagram_business_account{id,username}` | Найдены все аккаунты |
| 5. Профиль | Explorer: `{ig-user-id}?fields=followers_count,media_count` | Совпадает с приложением Instagram |
| 6. Аккаунт, insights | Explorer: `{ig-user-id}/insights?metric=views,reach&period=day&metric_type=total_value&since=…&until=…` | Цифры близки к Insights в приложении (с поправкой на задержку до 48 часов) |
| 7. Публикации | Explorer: `{media-id}/insights?metric=views,reach,saved,shares` для поста, reels и сторис | Данные есть, нет ошибок 100 |
| 8. n8n, 1 аккаунт | Ручной запуск дважды | Одна строка в БД, второй запуск её обновил |
| 9. n8n, все аккаунты | Запуск + заголовок `X-Business-Use-Case-Usage` | Нет 4/17/32/80002, использование < 50 % |
| 10. Ошибки | Подставить неверный токен | Алерт пришёл, остальное не сломалось |
| 11. Продление | Вручную выполнить refresh-workflow | Новый `expires_at` через ~60 дней в `debug_token` |
| 12. Эксплуатация | 7 дней по расписанию | 7 × N строк без пропусков |

---

## 7. Типичные ошибки и диагностика ([Error Handling](https://developers.facebook.com/docs/graph-api/guides/error-handling), [Rate Limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting))

| Код | Значение | Типичная причина | Что делать |
|---|---|---|---|
| **190** | Токен недействителен; подкоды 463 — истёк, 460 — сменён пароль, 467 — невалиден, 458 — приложение не установлено | 60-дневный токен не продлили, токен отозван, ассет снят с System User | `debug_token` → перевыпустить/продлить → обновить в хранилище. Без повторов |
| **10** | Permission denied | Нет `instagram_manage_insights`, ассет не назначен, у System User нет задачи *Insights* на странице. У сторис: «Not enough viewers» (<5) | Сверить `scopes`/`granular_scopes`. Для сторис это норма: пишем `NULL` |
| **200–299** | Нет конкретного разрешения | То же, что 10 | То же |
| **100** | Неверный параметр | Удалённая метрика (`impressions`, `plays`, `profile_views`, `video_views`), нет `metric_type=total_value`, неподходящий `period`, ID страницы вместо `ig-user-id`, порог 100 подписчиков | Повторить запрос в Explorer на v27.0, сверить с reference |
| **4** | Лимит приложения | Много запросов от приложения | Остановиться, backoff, объединять запросы |
| **17** | Лимит пользователя / токена | Много запросов одним токеном | `estimated_time_to_regain_access` в `X-Business-Use-Case-Usage`, повтор позже |
| **32** / **80001** | Лимит запросов к странице (32 — с User token, 80001 — с Page / System User token) | Много вызовов Pages API | Растянуть запросы по времени |
| **80002** | Instagram BUC-лимит | Превышено 4800 × показы за 24 часа (у маленьких аккаунтов лимит низкий) | Ждать, не перезапрашивать историю каждый день |
| **613** | Собственный (custom) лимит | Резкий всплеск числа запросов | Сгладить нагрузку |
| «An unknown error has occurred» | — | В одном запросе смешаны метрики с разбивкой и без неё | Разделить запрос |
| Пустой `data` | Не ошибка | Нет данных, меньше 100 подписчиков, сторис старше 24 часов, период глубже 90 дней | `NULL` |

Диагностика: в HTTP Request включить *Full Response*. В `ig_collect_log` писать `code`, `error_subcode`, `fbtrace_id` и заголовки лимитов. Для 4/17/32/80001/80002/613 — Retry с паузой; для 190/10 — сразу алерт.

---

## 8. Вопросы к компании

| # | Вопрос | Зачем |
|---|---|---|
| 1 | Сколько аккаунтов (ссылки), тип Business или Creator? | Объём, лимиты |
| 2 | У каждого ли аккаунта есть связанная Facebook-страница, можно ли её завести? | Facebook Login или Unified Login |
| 3 | Есть ли Business Portfolio, кто админ, оформлены ли аккаунты и страницы на компанию (а не на агентство или личный профиль)? | System User и назначение ассетов |
| 4 | Есть ли Meta App, кто будет его админом? | Владение приложением |
| 5 | Требует ли политика безопасности 60-дневные токены или допустим бессрочный? | Раздел 4 |
| 6 | Куда складывать отчётность: Supabase/Postgres, Google Sheets, BI? | Целевой узел n8n |
| 7 | Какие метрики обязательны: сторис, reels, демография, учёт рекламы (`total_*`)? | Объём запросов, почасовой сбор сторис |
| 8 | Нужна ли история до запуска? | Метрики аккаунта доступны только за 90 дней, историю подписчиков API не отдаёт |
| 9 | В каком часовом поясе отчёт? | Meta считает сутки по Pacific Time |
| 10 | Где работает n8n (cloud или self-hosted), кто имеет доступ? | Хранение токена |
| 11 | Кому слать алерты? | Канал уведомлений |
| 12 | Кто подключает новые аккаунты в будущем? | Регламент шага 16 |

---

## Источники (Meta for Developers)

- [Instagram Platform — Overview](https://developers.facebook.com/documentation/instagram-platform/overview) — сравнение вариантов, access levels, лимит 4800 × показы
- [Instagram API with Facebook Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login)
- [Instagram API with Instagram Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login), [Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login), [Migration guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide) — недоступно для новых приложений
- [Instagram API with Unified Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login), [Authentication](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication), [Get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started)
- [Insights (guide)](https://developers.facebook.com/documentation/instagram-platform/insights), [Account Insights](https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights), [Media Insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights)
- [Changelog Instagram Platform](https://developers.facebook.com/documentation/instagram-platform/changelog) — устаревшие и новые метрики 2024–2026
- [System Users: install apps, generate, refresh, revoke tokens](https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens)
- [Refresh Access Token (Instagram Login)](https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token)
- [Graph API Rate Limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting), [Graph API Error Handling](https://developers.facebook.com/docs/graph-api/guides/error-handling)
