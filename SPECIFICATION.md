# Huyentry.io — Спецификация продукта

## 1. Обзор продукта

**Название:** Huyentry.io  
**Тип:** Self-hosted internal tool для продуктов компании  
**Лицензия:** Проприетарная (внутренний инструмент, на лицензию забиваем)

**Аналог:** [Sentry.io](https://sentry.io) — error tracking & performance monitoring platform.

**Суть:** SDK встраивается в приложение, автоматически отлавливает необработанные ошибки (и хендленные — через ручной вызов), отправляет их на сервер, где они группируются в Issues, отображаются с полным контекстом (stack trace, breadcrumbs, теги, user context, версия релиза) и позволяют вести аналитику в разрезе проектов и команд.

**Позиционирование:** Помимо классического error tracking, система изначально проектируется с AI-first подходом: анализ ошибок агентом, автоматическое определение критичности, поиск root cause, генерация фиксов и деплой через AI-агентов.

---

## 2. Функциональные требования

### 2.1. Core — Error Ingestion Pipeline

| # | Требование | Приоритет |
|---|-----------|-----------|
| 1 | SDK для Vue/Nuxt, Bun/Node, Spring Boot (Java), Python | P0 |
| 2 | Автоматический захват unhandled exceptions / promise rejections | P0 |
| 3 | Ручной captureException / captureMessage API в SDK | P0 |
| 4 | Прием ошибок по HTTP (JSON) с DSN-аутентификацией | P0 |
| 5 | Нормализация входящих ошибок (stack trace parsing, deduplication fingerprint) | P0 |
| 6 | Группировка одинаковых ошибок в Issues (fingerprint-based) | P0 |
| 7 | Сохранение контекста: теги, user info, breadcrumbs, release version, environment | P0 |
| 8 | Rate limiting на ingestion | P0 |
| 9 | Поддержка source maps для JS/Vue/Nuxt | P1 |

### 2.2. Issues Management

| # | Требование | Приоритет |
|---|-----------|-----------|
| 1 | Список Issues с фильтрацией (статус, приоритет, дата, assignee, проект, окружение) | P0 |
| 2 | Детальная страница Issue: stack trace с подсветкой, breadcrumbs, теги, контекст, события | P0 |
| 3 | Статусная модель: unresolved → resolved → ignored → escalating | P0 |
| 4 | Assign Issue на пользователя | P0 |
| 5 | Статистика по Issue: частота, first seen, last seen, affected users | P0 |
| 6 | Graph trend по Issue (частота во времени) | P0 |
| 7 | Bulk actions (resolve/ignore несколько issues) | P1 |
| 8 | Поиск по issues (full-text по title, culprit, stack trace) | P1 |

### 2.3. Projects & Organizations

| # | Требование | Приоритет |
|---|-----------|-----------|
| 1 | Organization → Projects иерархия (multi-project) | P0 |
| 2 | Создание/удаление проектов, генерация DSN | P0 |
| 3 | Настройки проекта: rate limits, environment filter, alert rules | P0 |
| 4 | Team management внутри organization (members + роли: admin/guest) | P0 |
| 5 | Приглашение пользователей: прямое добавление суперадмином ИЛИ инвайт-ссылка | P0 |
| 6 | Dashboard с обзором по всем проектам | P0 |

### 2.4. Analytics & Dashboards

| # | Требование | Приоритет |
|---|-----------|-----------|
| 1 | Общий дашборд: total errors, errors over time, top issues, affected users | P0 |
| 2 | Графики: volume over time, errors by environment, by release | P0 |
| 3 | Статистика "health" проекта (crash-free rate, session stability) | P1 |
| 4 | Сравнение между релизами | P2 |
| 5 | Custom dashboards (drag-and-drop widgets) | P2 |

### 2.5. Alerting System (P0)

| # | Требование | Приоритет |
|---|-----------|-----------|
| 1 | **Per-project alert rules**: настройка правил алертов для каждого проекта отдельно | P0 |
| 2 | **Telegram-алерты в беседу**: отправка уведомлений в Telegram-чат/топик через бота | P0 |
| 3 | **Telegram-алерты в ЛС**: индивидуальная настройка пользователем отправки алертов себе в личку | P0 |
| 4 | **Поддержка Telegram-топиков**: если беседа с топиками — алерт идет в конкретный топик | P0 |
| 5 | **Критические алерты (Critical Alerts)**: отдельный тип высокоприоритетных уведомлений | P0 |
| 6 | Условия срабатывания: new issue, issue re-opened, issue escalated, error spike (порог) | P0 |
| 7 | Настройка на уровне проекта: выбор каналов, условий, throttling | P0 |
| 8 | Webhook-алерты как универсальный fallback (Slack, Discord, etc.) | P1 |

### 2.6. Authentication & Security (P0)

| # | Требование | Приоритет |
|---|-----------|-----------|
| 1 | **Email + Password** аутентификация (email = логин) | P0 |
| 2 | **OpenID Connect провайдер** — возможность подключения внешнего OpenID провайдера | P0 |
| 3 | **Суперадмин при первом деплое**: логин задается в конфиге, пароль генерируется рандомно и выводится в логи/файл при первом запуске | P0 |
| 4 | **2FA через email**: опциональное включение every user (код на почту) | P1 |
| 5 | Ролевая модель: superadmin → admin → member/guest | P0 |
| 6 | API Keys для SDK/программного доступа (на уровне проекта) | P0 |
| 7 | JWT-сессии с refresh token | P0 |

### 2.7. AI Agent Features (будущая фаза, дизайн закладываем сейчас)

| # | Требование | Приоритет |
|---|-----------|-----------|
| 1 | Экран "AI Analysis" на странице Issue: чат-интерфейс с AI-агентом | P0 (дизайн), P2 (реализация) |
| 2 | AI определяет критичность ошибки (severity scoring) | P2 |
| 3 | AI определяет юзкейс, вызывающий ошибку (по breadcrumbs и контексту) | P2 |
| 4 | AI находит boilerplate/паттерны в логах и предлагает fix | P2 |
| 5 | Кнопка "Fix with AI" → вызывает coding agent (через MCP/webhook) | P2 |
| 6 | Кнопка "Deploy fix" → вызывает devops agent (через MCP/webhook) | P2 |
| 7 | Пайплайн: AI Analysis → Human Approve → AI Fix → Human Approve → Deploy | P2 |
| 8 | История AI-взаимодействий по каждому Issue | P2 |
| 9 | Выбор AI-провайдера: OpenAI-compatible API ИЛИ Anthropic-compatible API | P2 |

### 2.8. Integrations (MCP / Webhook / API)

| # | Требование | Приоритет |
|---|-----------|-----------|
| 1 | REST API с авторизацией (API keys / JWT) | P0 |
| 2 | Webhook-уведомления о событиях (issue.created, issue.resolved, etc.) | P1 |
| 3 | MCP-сервер для AI-агентов (получение issues, контекста ошибок) | P2 |
| 4 | GitHub/GitLab интеграция (link issues to commits) | P1 |
| 5 | OpenID Connect провайдер (мы сами — как OIDC provider для других сервисов) | P2 |

---

## 3. Стек технологий

### 3.1. Backend

| Слой | Технология | Обоснование |
|------|-----------|-------------|
| **API Server** | Bun (TypeScript) + Elysia | Высокая производительность, единый язык с фронтендом, нативная работа с JSON/streaming |
| **База данных (метаданные)** | PostgreSQL 16+ | Надежная реляционная БД для orgs, projects, issues, users, alerts |
| **База данных (события)** | ClickHouse | Time-series оптимизация, колоночное хранение, миллионы событий без деградации |
| **Очередь сообщений** | **RabbitMQ** | Надежная очередь для ingestion pipeline, event processing, alert dispatching. Никаких Redis для очередей. |
| **Кэширование** | Redis | Только для кэша: сессии, rate limiting, горячие данные. Не для очередей. |
| **File Storage** | MinIO (S3-compatible) | Source maps, attachments |
| **Real-time** | WebSocket (нативный в Bun) | Live обновления дашбордов, стриминг новых ошибок |

### 3.2. Frontend

| Слой | Технология | Обоснование |
|------|-----------|-------------|
| **Framework** | Vue 3 (Composition API) + TypeScript | Основной фреймворк по требованию |
| **Meta-framework** | Nuxt 3 | SSR/SSG где нужно, file-based routing, auto-imports |
| **UI Kit** | Tailwind CSS + кастомные компоненты | Полный контроль над дизайном, Sentry-style |
| **Стейт-менеджмент** | Pinia | Стандарт для Vue 3 |
| **Роутинг** | Vue Router 4 (через Nuxt) | — |
| **Графики** | ECharts (через vue-echarts) | Мощная визуализация, хорошая поддержка Vue |
| **Сборка** | Vite (через Nuxt) | Быстрая сборка |
| **3D-элементы** | Three.js / CSS 3D transforms | Квадратный игрушечный стиль как у Sentry |

### 3.3. SDK

| SDK | Пакет | Язык | Приоритет |
|-----|-------|------|-----------|
| `@huyentry/vue` | Vue 3 + Nuxt plugin | TypeScript | P0 |
| `@huyentry/js` | Vanilla JS/TS | TypeScript | P0 |
| `@huyentry/node` | Bun / Node.js | TypeScript | P0 |
| `@huyentry/spring-boot` | Spring Boot Starter | Java 17+ | P0 |
| `@huyentry/python` | pip package | Python 3.10+ | P0 |

### 3.4. DevOps / Deploy

| Инструмент | Назначение |
|------------|-----------|
| **Docker Compose** | Локальная разработка и простой деплой (все сервисы в одном compose) |
| **Docker + Traefik** | Production деплой с авто-SSL |
| **GitHub Actions** | CI/CD |

---

## 4. Архитектура (высокоуровневая)

```
┌──────────────────────────────────────────────────────────────┐
│                     Client Apps                              │
│  ┌──────────┐  ┌────────┐  ┌──────────┐  ┌──────────┐      │
│  │ Vue/Nuxt │  │ Python │  │ Bun/Node │  │ Spring   │      │
│  │ + SDK    │  │ + SDK  │  │ + SDK    │  │ + SDK   │      │
│  └────┬─────┘  └───┬────┘  └────┬─────┘  └────┬─────┘      │
└───────┼─────────────┼────────────┼─────────────┼────────────┘
        │             │            │             │
        ▼             ▼            ▼             ▼
┌──────────────────────────────────────────────────────────────┐
│                 Ingestion API (Bun + Elysia)                 │
│  POST /api/ingest/{dsn_key}/  (DSN auth)                    │
│  → Validate → Enrich (geoip, user-agent) → Publish to RMQ   │
└──────────────────────────┬───────────────────────────────────┘
                           │
                           ▼
┌──────────────────────────────────────────────────────────────┐
│                    RabbitMQ Exchange                          │
│  Exchange: events.ingested                                    │
│  Queue: events.normalize → events.store → alerts.check       │
└──────────────────────────┬───────────────────────────────────┘
                           │
                           ▼
┌──────────────────────────────────────────────────────────────┐
│              Event Processor (Bun Worker)                     │
│  Consume from RMQ → Parse stack trace → Generate fingerprint │
│  → Group into Issue (or update existing)                     │
│  → Write PG (issue metadata) + ClickHouse (event data)       │
│  → Check alert rules → Publish alert to RMQ alert queue      │
└──────────────────────────┬───────────────────────────────────┘
                           │
          ┌────────────────┼────────────────┬─────────────────┐
          ▼                ▼                ▼                 ▼
┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│  PostgreSQL  │  │  ClickHouse  │  │  MinIO       │  │    Redis     │
│  metadata    │  │  events      │  │  files       │  │  cache only  │
└──────┬───────┘  └──────┬───────┘  └──────────────┘  └──────────────┘
       │                 │
       └────────┬────────┘
                │
                ▼
┌──────────────────────────────────────────────────────────────┐
│                 Query API (Bun + Elysia)                      │
│  REST API + WebSocket                                         │
│  Issues CRUD, Dashboards, Analytics, Alerts config           │
│  Auth: JWT + API Keys                                         │
└──────────────────────────┬───────────────────────────────────┘
                           │
                           ▼
┌──────────────────────────────────────────────────────────────┐
│              Frontend (Nuxt 3 + Vue 3 + Tailwind)            │
│  Dashboard · Issues · Projects · Alerts · AI Panel          │
└──────────────────────────────────────────────────────────────┘

                         ┌─────────────────┐
                         │  Alert Dispatcher│
                         │  (Bun Worker)    │
                         ┤ Consume RMQ      │
                         │ → Telegram Bot   │
                         │ → Webhook        │
                         │ → Email          │
                         └─────────────────┘
```

---

## 5. Alert System — Детально

### 5.1. Модель алертов

```
Project
  └── AlertRule
        ├── id, name
        ├── conditions (new_issue, re_opened, escalating, error_spike > N per minute)
        ├── severity (info, warning, critical)
        ├── enabled (bool)
        │
        └── AlertChannel[]  (multiple per rule)
              ├── type: telegram_chat | telegram_dm | webhook
              ├── config: { chat_id, topic_id?, bot_token } — для telegram
              └── throttle_seconds (не слать чаще чем раз в N сек)
```

### 5.2. Telegram-интеграция

- На глобальном уровне задается Telegram Bot Token
- На проекте добавляются Alert Channels:
  - **telegram_chat**: chat_id + опционально topic_id (если чат с топиками)
  - **telegram_dm**: user_id (пользователь привязывает свой Telegram к аккаунту — получает алерты в ЛС)
- Throttling: минимальный интервал между алертами одного типа по одному issue

### 5.3. Critical Alerts

- Отдельный флаг critical в AlertRule
- Идут с пометкой 🚨 CRITICAL в сообщении
- Обходят throttling (доставляются всегда)
- Могут быть настроены на отдельный канал (например, специальный «дежурный» чат)

---

## 6. Auth System — Детально

### 6.1. Способы входа

1. **Email + Password** — основной способ
2. **OpenID Connect** — подключение внешнего провайдера (параметры в конфиге)

### 6.2. Первый суперадмин (bootstrap)

При первом деплое (если в БД нет ни одного пользователя):
- `SUPERADMIN_EMAIL` — задается в `.env` / `docker-compose.yml` (обязательный параметр)
- Пароль генерируется рандомно (32 символа, crypto.randomBytes)
- Пароль выводится **один раз** в stdout контейнера при старте
- Дополнительно сохраняется в `/data/initial_admin_password.txt` (внутри контейнера/volume)
- После первого входа система **требует** сменить пароль

### 6.3. 2FA через Email

- Опционально включается каждым пользователем в профиле
- При входе отправляется 6-значный код на email
- Код действителен 5 минут
- TOTP (Google Authenticator) — фаза 2

### 6.4. Роли

| Роль | Права |
|------|-------|
| **superadmin** | Всё: управление org, пользователями, всеми проектами, системными настройками |
| **admin** | Управление проектами (своими), алертами, приглашение пользователей |
| **member** | Просмотр ошибок, дашбордов, assign, resolve/ignore |
| **guest** | Только просмотр (read-only) |

---

## 7. Data Model (ключевые сущности)

```
Organization
  ├── id, name, slug, created_at
  │
  ├── Users[]
  │     ├── id, email, password_hash, role, telegram_user_id?, 2fa_enabled
  │     └── sessions[]
  │
  └── Projects[]
        ├── id, name, slug, platform, dsn_public, dsn_secret
        ├── environments[] (production, staging, development)
        │
        ├── AlertRules[]
        │     ├── id, name, conditions_json, severity
        │     └── AlertChannels[]
        │           ├── type, config_json, throttle_seconds
        │
        └── Issues[]
              ├── id, fingerprint, title, culprit, level
              ├── status (unresolved/resolved/ignored/escalating)
              ├── priority (manual или AI-calculated)
              ├── first_seen, last_seen, event_count, user_count
              ├── assigned_to (user_id?)
              │
              └── Events[]
                    ├── event_id, timestamp
                    ├── exception { type, value, mechanism, stack_trace }
                    ├── breadcrumbs[] { timestamp, category, message, level, data }
                    ├── tags { env, release, ... }
                    ├── user { id, email, ip_address }
                    ├── contexts { os, browser, runtime, device }
                    ├── request { url, method, headers, query_string, data }
                    └── sdk { name, version }
```

---

## 8. AI Integration — Детально

### 8.1. Поддержка провайдеров

Конфигурация в настройках:
```yaml
ai:
  provider: openai | anthropic
  openai:
    api_key: sk-...
    model: gpt-4o
    base_url: https://api.openai.com/v1  # для совместимых (DeepSeek, etc.)
  anthropic:
    api_key: sk-ant-...
    model: claude-sonnet-4-20250514
```

### 8.2. Возможности AI на странице Issue

1. **Анализ ошибки** — отправляет stack trace + breadcrumbs + контекст → получает разбор причины
2. **Оценка критичности** — AI оценивает severity по шкале 1-10 с обоснованием
3. **Определение юзкейса** — AI восстанавливает пользовательский сценарий по breadcrumbs
4. **Поиск паттернов** — AI находит похожие ошибки в других issues и выделяет общие паттерны
5. **Генерация фикса** → кнопка "Fix with AI" (вызов внешнего coding agent через MCP/webhook)
6. **Деплой фикса** → кнопка "Deploy" (вызов devops agent через MCP/webhook)

---

## 9. Дизайн (UI/UX)

### 9.1. Стиль — Toy-like 3D Sentry Style

- **3D-игрушечные элементы**: квадратные персонажи/маскоты, кубические иконки, изометрические иллюстрации
- **Цветовая палитра**: тёмная тема как основная
  - Background: `#1A112A` (глубокий фиолетово-тёмный)
  - Surface: `#2D1F42`
  - Primary: `#6C5FC7` (фиолетовый акцент)
  - Success: `#44B78B` / Warning: `#E8B347` / Error: `#E35B5B`
  - Text: `#E5DDEF` (светлый фиолетовый оттенок)
- **Типографика**: JetBrains Mono для кода, Inter для UI
- **Фирменный стиль**: квадратные 3D-игрушки (как у Sentry) — робот-маскот, кубические иконки ошибок

### 9.2. Layout

```
┌─────────────────────────────────────────────────────────────┐
│  [Sidebar - 240px]          │  [Main Content Area]           │
│                              │                                │
│  🏠 Home                    │  ┌─────────────────────────┐   │
│  📊 Dashboard               │  │ Breadcrumb / Navigation │   │
│  🐛 Issues                  │  ├─────────────────────────┤   │
│  📈 Analytics               │  │                         │   │
│  ──────────────────         │  │     Content Area        │   │
│  📁 Projects                │  │     (List / Detail /    │   │
│    ├ Project A              │  │      Dashboard)         │   │
│    ├ Project B              │  │                         │   │
│    └ + Add Project          │  │                         │   │
│  ──────────────────         │  │                         │   │
│  🔔 Alerts                  │  │                         │   │
│  🤖 AI Agent                │  │                         │   │
│  ⚙️  Settings                │  │                         │   │
│  🔌 Integrations            │  └─────────────────────────┘   │
│                              │                                │
│  [User Menu / Logout]       │                                │
└─────────────────────────────────────────────────────────────┘
```

### 9.3. Ключевые экраны

1. **Dashboard** — обзор: график ошибок, топ issues, health score, affected users
2. **Issues List** — таблица/список с фильтрацией (статус, проект, окружение, поиск)
3. **Issue Detail** — полная инфа: stack trace, breadcrumbs, tags, user context + AI Panel
4. **Projects** — список проектов + создание, DSN-ключи
5. **Project Settings** → вкладки: General, Alerts, Environment, Rate Limits
6. **Alerts** — глобальный список алерт-правил + настройка каналов (Telegram бот/ЛС/webhook)
7. **AI Agent** (будущее) — выделенный чат с AI по проекту/issue
8. **Integrations** — API Keys, Webhooks, MCP, OpenID Provider
9. **User Settings** — профиль, 2FA, Telegram-привязка

---

## 10. План реализации (обновлённый роадмап)

### Фаза 1 — MVP (текущая)
- [x] Backend: монолит на Bun + Elysia + PostgreSQL + RabbitMQ
- [x] Ingestion API (DSN auth, validation, direct DB write)
- [x] Event Processor (fingerprint-based issue grouping)
- [x] Auth: email+password, bootstrap суперадмина, JWT-сессии
- [x] Invite links, 2FA через email
- [x] Issues CRUD (list, detail, status update, assign, bulk)
- [x] Frontend: Nuxt 3 scaffold + Layout + Tailwind + тёмная тема
- [x] Dashboard (статистика)
- [x] Issues List + Issue Detail
- [x] Projects (CRUD, DSN-ключи, API keys)
- [x] Alert System: Telegram-алерты (чат + ЛС + webhook)
- [x] SDK: JS/Vue/Node/Python/Spring Boot
- [x] Docker Compose (инфраструктура)
- [x] Demo Python app (random errors every 60s)
- [ ] **Advanced Dashboards** (ECharts, графики по времени, срезы)
- [ ] **OpenID Provider** (мы как провайдер для внешних сервисов)
- [ ] **Git/GitLab/GitHub интеграция** (link issues → commits, release tracking)
- [ ] **SSO/OAuth2 Consumer** (вход через внешние OIDC-провайдеры)
- [ ] **Source maps support** (загрузка + парсинг .map файлов)
- [ ] **Full-text search** (по issues через PostgreSQL tsvector)
- [ ] **Real-time WebSocket** (стриминг новых ошибок на дашборд)

### Фаза 2 — Production-ready (2-3 недели)
- [ ] E2E тесты (Vitest + Playwright)
- [ ] Performance testing (load test ingestion)
- [ ] Docker multi-arch builds
- [ ] CI/CD (GitHub Actions)
- [ ] Rate limiting/throttling improvements

### Фаза 3 — AI Integration (3-4 недели)
- [ ] AI Provider конфигурация (OpenAI / Anthropic compatible)
- [ ] AI Agent chat UI на странице Issue
- [ ] AI Analysis Pipeline (severity, use-case, patterns)
- [ ] MCP Server для внешних AI-агентов
- [ ] Fix & Deploy pipeline (webhook-based)
- [ ] История AI-взаимодействий

---

## 11. Docker Compose (состав сервисов)

```yaml
services:
  postgres:      # PostgreSQL 16 — метаданные
  clickhouse:    # ClickHouse — events storage
  rabbitmq:      # RabbitMQ 4.x — очередь сообщений
  redis:         # Redis 7 — только кэш
  minio:         # MinIO — S3-compatible storage
  api:           # Bun app — Query API + Ingestion API
  worker:        # Bun app — Event Processor (consumer)
  alerter:       # Bun app — Alert Dispatcher (consumer)
  web:           # Nuxt 3 — Frontend (SSR)
  traefik:       # Reverse proxy + auto-SSL
```

---

## Готов к реализации. Жду аппрув.
