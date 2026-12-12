# Задача 2 — подключение Instagram-аккаунтов компании к сбору статистики

**Цель.** Каждый день автоматически забирать статистику всех Instagram-аккаунтов компании (подписчики, просмотры, охват, метрики публикаций) и складывать её в одну таблицу отчётности. Сборщик — n8n по расписанию.

> Источники — документация Meta for Developers (ссылки в тексте, полный список в конце). Сведения, которые подтверждаются только сторонними источниками, помечены **[сторонний источник]**: их нужно перепроверить в документации Meta перед запуском.

---

## 0. Выбор способа подключения

| Критерий | Instagram API with **Instagram Login** | Instagram API with **Facebook Login** (Page + Business Portfolio + System User) |
|---|---|---|
| Как подключается аккаунт | Владелец входит под логином Instagram ([Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login)) | Аккаунт привязан к Facebook-странице, страница и аккаунт добавлены в Business Portfolio ([Facebook Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login)) |
| Нужна Facebook-страница | Нет | Да |
| Хост API | `graph.instagram.com` | `graph.facebook.com` |
| Разрешения для статистики | `instagram_business_basic`, `instagram_business_manage_insights` | `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement`, `pages_show_list`, `business_management` ([Insights](https://developers.facebook.com/documentation/instagram-platform/insights)) |
| Токен | Свой для каждого аккаунта: 1 час → 60 дней, затем продлевать ([Refresh](https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token)) | **Один токен системного пользователя на все аккаунты**, по умолчанию бессрочный ([System Users](https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens)) |
| Зависимость от сотрудника | Токен выдан от имени аккаунта; если вовремя не продлить, сбор остановится | Токен принадлежит компании (портфолио), а не сотруднику |
| Добавить новый аккаунт | Владелец каждый раз проходит OAuth, токен нужно сохранить | Назначить ассет системному пользователю, токен тот же |
| Webhook-и статистики | Не поддерживаются ([Insights](https://developers.facebook.com/documentation/instagram-platform/insights)) | Поддерживаются (например, `story_insights`) |
| Доступность для новых приложений | По данным разработчиков, с конца октября 2026 у **новых** Meta App нет варианта «API setup with Instagram login»; Meta предлагает Unified Login **[сторонний источник]** ([Blotato](https://www.blotato.com/blog/instagram-api-pricing), [обсуждение](https://github.com/megaapp977/stack/issues/836)) | Доступно |

**Выбор: Facebook Login + Business Portfolio + токен System User.**
Обоснование:
1. Аккаунты принадлежат компании, приложение тоже её; сторонним пользователям OAuth не нужен. Поэтому App Review не обязателен: достаточно Standard Access для приложения типа Business, если админы приложения — сотрудники того же портфолио ([App Review](https://developers.facebook.com/docs/instagram-platform/app-review)).
2. Один бессрочный токен вместо N токенов, которые нужно продлевать каждые 60 дней: меньше точек отказа для расписания n8n.
3. Нет привязки к личному аккаунту сотрудника: если человек уволится, сбор продолжит работать.
4. Этот путь совпадает с направлением Meta: в рекомендованном для новых интеграций [Unified Login](https://developers.facebook.com/documentation/instagram-platform) тоже используются портфолио, токен системного пользователя и `graph.facebook.com` **[сторонний источник]** ([tryadeli](https://www.tryadeli.com/blog/instagram-api-unified-login)).

Минус выбранного варианта: у каждого аккаунта должна быть Facebook-страница. Если у компании её нет и заводить не хотят, остаются Unified Login (страница не нужна, портфолио нужно) или Instagram Login (только если приложение уже создано с этой опцией).

---

## 1. Схема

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
    APP["Meta App (тип Business)<br/>продукт Instagram API<br/>with Facebook Login"]
    SU -- "назначены ассеты:<br/>App, Pages, IG" --> APP
    APP -- "Generate token<br/>instagram_manage_insights и др." --> TOK["Токен System User<br/>(Expires: Never)"]
    TOK --> CRED["n8n Credentials<br/>(зашифровано)"]
    subgraph N8N["n8n, ежедневно 06:00"]
        CRON["Schedule Trigger"] --> LIST["Список активных<br/>аккаунтов из БД"]
        LIST --> LOOP["Loop по аккаунтам"]
        LOOP --> REQ["HTTP Request<br/>graph.facebook.com/vXX<br/>fields + insights + media"]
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
| 1 | Владелец аккаунта | Перевести аккаунт в **Business** или **Creator** (Профессиональная панель → Тип аккаунта) |
| 2 | Владелец аккаунта | Привязать аккаунт к Facebook-странице компании (Instagram → Настройки → Центр аккаунтов, либо страница → Связанные аккаунты) |
| 3 | Владелец / админ портфолио | В [Business Portfolio](https://business.facebook.com/settings) добавить страницу и Instagram-аккаунт как ассеты компании |
| 4 | Админ портфолио | Выдать техспециалисту роль в портфолио (минимум Employee + доступ к ассетам) или сделать его админом приложения |
| 5 | Техспециалист | Создать Meta App типа **Business**, привязать к портфолио, добавить продукт *Instagram API with Facebook Login* |
| 6 | Админ портфолио | Создать **System User** с ролью Admin, назначить ему App, страницы и IG-аккаунты (Full control) |
| 7 | Техспециалист | System User → Generate token → выбрать App → scopes: `instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`, `business_management`. Срок — «Never» |
| 8 | Техспециалист | Проверить токен в `debug_token`, затем получить `ig_user_id`: `GET /me/accounts?fields=name,instagram_business_account{id,username}` |
| 9 | Техспециалист | Создать таблицы в БД (раздел 5), занести аккаунты в `ig_accounts` |
| 10 | Техспециалист | Импортировать workflow в n8n, создать credential (Header Auth `Authorization: Bearer …` или Query Auth), прогнать вручную |
| 11 | Техспециалист | Подключить отчётность (Looker Studio / Sheets) к таблице, настроить алерты |
| 12 | Автоматически | Ежедневно в 06:00: сбор данных за «вчера» и повторный сбор за 3 предыдущих дня (данные Meta дозревают), upsert |
| 13 | Автоматически | Еженедельно: `debug_token` → алерт, если `is_valid=false` или изменились scopes |
| 14 | Автоматически | Ежедневно: новые публикации за 30 дней → обновить метрики публикаций |
| 15 | Владелец аккаунта | При добавлении нового аккаунта повторить шаги 1–3. Техспециалист назначает ассет System User (шаг 6) и добавляет строку в `ig_accounts`; токен перевыпускать не нужно |

---

## 3. Метрики

Базовый URL: `https://graph.facebook.com/v{latest}/`. Версию фиксировать в одной переменной n8n. Доступ к статистике: разрешение `instagram_manage_insights`, плюс `instagram_basic` и `pages_read_engagement` ([Account Insights](https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights), [Media Insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights)).

### 3.1 Аккаунт

| Показатель | Эндпоинт / параметры | Разрешение | Период | Ограничения |
|---|---|---|---|---|
| Подписчики (всего) | `GET /{ig-user-id}?fields=followers_count,follows_count,media_count` | `instagram_basic` | Снимок на момент запроса | Истории нет: только текущее значение, поэтому снимок нужно сохранять каждый день |
| Прирост подписчиков | `/{ig-user-id}/insights?metric=follower_count&period=day&since&until` | `instagram_manage_insights` | `day` (time series) | Нужно ≥100 подписчиков; данные только за последние 30 дней ([docs](https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights)) |
| Просмотры | `…/insights?metric=views&metric_type=total_value&period=day&since&until` | то же | `day` | Заменили `impressions` (удалены для всех версий с 21.04.2025). Разбивки `follower_type`, `media_product_type`. Учитываются повторные просмотры, поэтому с историей impressions не сравнивать |
| Охват | `…/insights?metric=reach&metric_type=total_value&period=day` | то же | `day` | Уникальные аккаунты, суммировать по дням нельзя. Разбивки `follow_type`, `media_product_type` |
| Вовлечённость | `metric=accounts_engaged,total_interactions,likes,comments,shares,saves,replies&metric_type=total_value&period=day` | то же | `day` | Только `total_value`. Только органика, реклама не учитывается |
| Клики по ссылке | `metric=profile_links_taps&metric_type=total_value` | то же | `day` | `profile_views`, `website_clicks`, `email_contacts` и подобные удалены с 08.01.2025 **[сторонний источник]** ([Emplifi](https://docs.emplifi.io/platform/latest/home/instagram-media-and-profile-insights-metrics-depre)) |
| Демография (опц.) | `metric=follower_demographics&period=lifetime&metric_type=total_value&timeframe=this_month&breakdown=age,gender,country,city` | то же | `lifetime` | ≥100 подписчиков, топ-45 значений. Таймфреймы `last_N_days` больше не поддерживаются |

### 3.2 Публикации

| Показатель | Эндпоинт / параметры | Разрешение | Период | Ограничения |
|---|---|---|---|---|
| Список публикаций | `GET /{ig-user-id}/media?fields=id,media_type,media_product_type,timestamp,permalink,caption,like_count,comments_count&limit=50` | `instagram_basic` | — | Пагинация по `paging.next`. Ежедневно обновляем публикации за последние 30 дней |
| Посты / карусели | `GET /{media-id}/insights?metric=views,reach,likes,comments,shares,saved,total_interactions` | `instagram_manage_insights` | `lifetime` (накопительно) | `impressions`, `plays`, `video_views` устарели (v22, январь–апрель 2025). Для альбомов статистика по дочерним элементам недоступна |
| Reels | то же + `ig_reels_avg_watch_time,ig_reels_video_view_total_time` | то же | `lifetime` | Метрики времени просмотра помечены как «in development». Ежедневный прирост считаем разницей снимков |
| Stories | `GET /{media-id}/insights?metric=views,reach,replies,shares,total_interactions,navigation` | то же | `lifetime` | **Доступны только 24 часа**, поэтому сторис собираем отдельным запуском каждый час, либо через webhook `story_insights` |

### 3.3 Общие ограничения

| Тема | Правило |
|---|---|
| Окно дат | `since`/`until` в Unix time, не больше 30 дней в одном запросе. Историю загружаем кусками по 30 дней |
| Границы суток | `end_time` по тихоокеанскому времени (в UTC это `T07:00` или `T08:00`). В БД храним дату в PT и отдельно `collected_at` в UTC |
| Пустые данные | Если данных нет, API возвращает пустой `data`, а не `0`. Это нужно обрабатывать в Code-ноде |
| Дозревание | Цифры за последние 1–2 дня меняются, поэтому перезаписываем 3 последних дня (upsert) |
| Лимиты (Instagram, BUC) | Расчёт на пару «приложение + IG-аккаунт» за скользящие 24 часа: `4800 × число показов аккаунта`. При превышении код `80002` **[сторонний источник]** ([bundle.social](https://bundle.social/blog/facebook-api-rate-limits)). Состояние видно в заголовке `X-Business-Use-Case-Usage` ([Rate Limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/)) |
| Экономия запросов | Несколько метрик в одном `metric=a,b,c`, вложенные поля (`media{insights.metric(...)}`), Batch API до 50 запросов. Между аккаунтами пауза 1–2 с |

---

## 4. Токены

| Вопрос | Выбранный вариант (System User) | Для справки: Instagram Login |
|---|---|---|
| Получение | Business Settings → Users → System users → **Generate new token** → выбрать App и scopes ([docs](https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens)) | OAuth `instagram.com/oauth/authorize` → code → short-lived (1 час) → `GET graph.instagram.com/access_token?grant_type=ig_exchange_token` → long-lived |
| Срок жизни | Бессрочный по умолчанию (опция `set_token_expires_in_60_days` делает его 60-дневным) | 60 дней |
| Продление | Не нужно. Перевыпуск, если токен отозван, изменили scopes или ассеты, сбросили App Secret | `GET /refresh_access_token?grant_type=ig_refresh_token`: токену должно быть ≥24 часов и он не должен истечь ([docs](https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token)). В n8n — еженедельный workflow с перезаписью токена |
| Когда может слететь | Удалён ассет у System User, приложение отвязано от портфолио, сброшен App Secret, система Meta запросила повторную проверку | Смена пароля Instagram, токен не продлили 60 дней, пользователь отозвал доступ |
| Хранение | Только в **n8n Credentials** (шифруются ключом `N8N_ENCRYPTION_KEY`) или в Supabase Vault. Нигде больше: не в workflow JSON, не в git, не в таблице отчётности | Таблица `ig_tokens` с шифрованием (pgcrypto / Vault), поле `expires_at` |
| Защита | Включить «Require App Secret» и передавать `appsecret_proof`; права System User — только на нужные ассеты | то же |
| Контроль | Еженедельно `debug_token`: `is_valid`, `expires_at=0`, `scopes`, `granular_scopes` (содержат ID ассетов) | Алерт за 7 дней до `expires_at` |

---

## 5. Несколько аккаунтов и ежедневное сохранение

```sql
-- справочник аккаунтов
create table ig_accounts (
  ig_user_id   text primary key,
  username     text not null,
  page_id      text,
  is_active    boolean not null default true,
  added_at     timestamptz not null default now()
);

-- ежедневная статистика аккаунта: одна строка на (дата, аккаунт)
create table ig_daily_account_stats (
  stat_date          date  not null,                 -- день по Pacific Time, как отдаёт Meta
  ig_user_id         text  not null references ig_accounts,
  followers_count    int,                            -- снимок fields
  follows_count      int,
  media_count        int,
  follower_delta     int,                            -- insights follower_count
  views              int,
  reach              int,
  accounts_engaged   int,
  total_interactions int,
  likes int, comments int, shares int, saves int,
  profile_links_taps int,
  raw                jsonb,                          -- исходный ответ API, для пересчёта
  collected_at       timestamptz not null default now(),
  primary key (stat_date, ig_user_id)
);

-- снимки метрик публикаций: одна строка на (дата снимка, публикация)
create table ig_media_daily (
  snapshot_date  date not null,
  media_id       text not null,
  ig_user_id     text not null references ig_accounts,
  media_product_type text, published_at timestamptz, permalink text,
  views int, reach int, likes int, comments int, shares int, saved int,
  total_interactions int, avg_watch_time_ms int,
  raw jsonb, collected_at timestamptz not null default now(),
  primary key (snapshot_date, media_id)
);
```

```sql
-- upsert: повторный запуск за ту же дату не создаёт дубли, а обновляет значения
insert into ig_daily_account_stats (stat_date, ig_user_id, followers_count, views, reach, raw)
values ($1, $2, $3, $4, $5, $6)
on conflict (stat_date, ig_user_id) do update set
  followers_count = coalesce(excluded.followers_count, ig_daily_account_stats.followers_count),
  views = excluded.views, reach = excluded.reach,
  raw = excluded.raw, collected_at = now();
```

| Правило | Зачем |
|---|---|
| Цикл по `ig_accounts where is_active`, а не захардкоженный список | Новый аккаунт = одна строка в БД |
| Ошибка одного аккаунта не останавливает остальные (n8n: *Continue On Fail* + сбор ошибок) | Частичные данные лучше, чем их отсутствие |
| `followers_count` пишем только за сегодняшнюю дату (за прошлые дни истории нет), поэтому `coalesce` | Перезапуск за прошлые дни не затирает снимок |
| Перезаливка последних 3 дней | Дозревание данных Meta |
| `raw jsonb` | Можно пересчитать метрики без повторных запросов, если Meta переименует поле |
| Для Google Sheets вместо БД: ключ `date\|ig_user_id`, нода *Append or Update* по этому столбцу | Тот же upsert |

---

## 6. План проверки по этапам

| Этап | Чем проверяем | Критерий «ок» |
|---|---|---|
| 1. Аккаунт | Instagram: тип аккаунта, связанная страница | Business/Creator, привязан к странице из портфолио |
| 2. Портфолио | Business Settings → Ассеты | Страница и IG принадлежат компании, System User назначен на App, Page, IG |
| 3. Токен | [Access Token Debugger](https://developers.facebook.com/tools/debug/accesstoken/) или `GET /debug_token?input_token={t}&access_token={app_id}\|{app_secret}` | `is_valid=true`, `type=SYSTEM_USER`, `expires_at=0` (Never), нужные scopes, в `granular_scopes` есть ID страниц |
| 4. Поиск аккаунтов | [Graph API Explorer](https://developers.facebook.com/tools/explorer/): `me/accounts?fields=instagram_business_account{id,username}` | Найдены все IG-аккаунты компании |
| 5. Профиль | Explorer: `{ig-user-id}?fields=followers_count,media_count` | Числа совпадают с приложением Instagram |
| 6. Insights аккаунта | Explorer: `{ig-user-id}/insights?metric=views,reach&metric_type=total_value&period=day&since=…&until=…` | Данные есть; отклонение от Insights в приложении не больше нескольких процентов |
| 7. Insights публикаций | Explorer: `{media-id}/insights?metric=views,reach,saved,shares` | Для поста, reels и сторис (в течение 24 часов) |
| 8. n8n вручную | Execute Workflow на одном аккаунте | Строка появилась в БД; повторный запуск обновил её, а не задублировал |
| 9. n8n на всех аккаунтах | Запуск по всем, просмотр `X-Business-Use-Case-Usage` | Нет 4/17/32/80002, использование < 50 % |
| 10. Ошибки | Временно подставить неверный токен | Пришёл алерт, остальные аккаунты не пострадали |
| 11. Эксплуатация | 7 дней работы по расписанию | 7 × N строк без пропусков, отчёт строится |

---

## 7. Типичные ошибки и диагностика

| Код | Значение | Типичная причина | Что делать |
|---|---|---|---|
| **190** | Токен недействителен (подкоды: 463 — истёк, 460 — сменён пароль, 467 — невалиден) | Токен отозван, ассет снят с System User, сброшен App Secret; для Instagram Login — не продлили за 60 дней | `debug_token` → перевыпустить токен → обновить credential в n8n |
| **10** | Нет разрешения | Не выдан scope `instagram_manage_insights`, ассет не назначен System User, приложение не в Live / нет доступа к фиче, нет App Review для чужих аккаунтов | Сверить `scopes` и `granular_scopes` в `debug_token`, назначения в Business Settings |
| **100** | Неверный параметр или объект | Устаревшая метрика (`impressions`, `plays`, `profile_views`), нет `metric_type=total_value`, `since`/`until` больше 30 дней, неверный `ig-user-id` (подставили ID страницы), у метрики требование ≥100 подписчиков | Проверить запрос в Graph API Explorer с той же версией API, сверить с reference |
| **4** | Лимит приложения | Слишком много запросов от всего приложения | Смотреть `X-App-Usage`, добавить паузы, объединять запросы (batch, nested fields), сдвинуть расписание |
| **17** | Лимит пользователя / токена | Много запросов одним токеном | Смотреть `X-Business-Use-Case-Usage` → `estimated_time_to_regain_access`, повтор с backoff |
| **32** | Лимит страницы | Много запросов в контексте одной страницы | То же, распределить запросы по времени |
| **80002** | Лимит Instagram BUC **[сторонний источник]** | Много запросов insights по одному аккаунту | Ждать `estimated_time_to_regain_access`, не перезапрашивать всю историю каждый день |
| Пустой `data` | Не ошибка | Нет данных за период, <100 подписчиков, сторис старше 24 часов | Писать `NULL`, а не `0`, и помечать в отчёте |

Диагностика в n8n: в HTTP Request включить *Full Response*, логировать `error.code`, `error_subcode`, `fbtrace_id` и заголовки лимитов в таблицу `ig_collect_log`. Для 4/17/32/80002 настроить Retry On Fail с паузой, для 190/10 — сразу алерт без повторов.

---

## 8. Вопросы к компании

| # | Вопрос | Зачем |
|---|---|---|
| 1 | Сколько аккаунтов и какие (ссылки)? Тип: Business или Creator? | Объём, лимиты, шаг 1 |
| 2 | Есть ли у каждого аккаунта связанная Facebook-страница? Готовы ли её завести? | От этого зависит, подходит ли выбранный вариант или нужен Unified Login |
| 3 | Есть ли Business Portfolio? Кто в нём админ? Аккаунты и страницы оформлены на компанию или на личные профили / агентство? | Нужен админ для System User и назначения ассетов |
| 4 | Есть ли у компании Meta App? Кто будет его админом? Пройдена ли верификация бизнеса? | Владение приложением, при необходимости App Review |
| 5 | Где должна лежать отчётность: Supabase/Postgres, Google Sheets, BI? | Целевой узел n8n |
| 6 | Какие метрики обязательны? Нужны ли сторис, reels-метрики, демография, реклама (Ads API)? | Объём запросов, почасовой сбор сторис |
| 7 | Нужна ли история «до запуска»? За какой срок? | API отдаёт ограниченное окно, а историю подписчиков не отдаёт вообще |
| 8 | В каком часовом поясе строить отчёт? | Meta считает сутки по Pacific Time |
| 9 | Где работает n8n (cloud или self-hosted), кто имеет к нему доступ? | Хранение токена, ключ шифрования |
| 10 | Кому и куда слать алерты об ошибках? | Канал уведомлений |
| 11 | Кто отвечает за подключение новых аккаунтов в будущем? | Регламент шага 15 |

---

## Источники

Meta for Developers:
- [Instagram Platform — overview](https://developers.facebook.com/documentation/instagram-platform/overview), [Instagram Platform (Unified Login)](https://developers.facebook.com/documentation/instagram-platform)
- [Instagram API with Facebook Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login)
- [Instagram API with Instagram Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login), [Business Login for Instagram](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login), [Migration guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide)
- [Insights](https://developers.facebook.com/documentation/instagram-platform/insights), [Account Insights](https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights), [Media Insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights)
- [Changelog Instagram Platform](https://developers.facebook.com/docs/instagram-platform/changelog), [Блог: insights для Instagram Login (03.2025)](https://developers.facebook.com/blog/post/2025/03/24/user-and-media-insights-on-instagram-api-with-instagram-login/)
- [App Review for Instagram API](https://developers.facebook.com/docs/instagram-platform/app-review)
- [System Users: tokens](https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens), [Access Tokens](https://developers.facebook.com/docs/facebook-login/guides/access-tokens)
- [Refresh Access Token (Instagram)](https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token)
- [Graph API Rate Limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/)

Сторонние источники (перепроверить):
- [Emplifi — устаревание метрик 2025](https://docs.emplifi.io/platform/latest/home/instagram-media-and-profile-insights-metrics-depre)
- [Blotato — Instagram API в 2026 (Unified Login)](https://www.blotato.com/blog/instagram-api-pricing), [tryadeli — Unified Login](https://www.tryadeli.com/blog/instagram-api-unified-login)
- [bundle.social — лимиты и 80002](https://bundle.social/blog/facebook-api-rate-limits)
