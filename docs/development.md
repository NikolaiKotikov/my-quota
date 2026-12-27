# Разработка Quota

Интерфейс написан на React и TypeScript. Tauri запускает его в WebKitGTK и передаёт команды в Rust. Нативная часть читает аккаунты, запрашивает лимиты у провайдеров и управляет окном и треем.

## Запуск

Выполните [подготовку окружения](../LOCAL_INSTALL.md#подготовка), включая установку зависимостей npm. Из корня репозитория запустите приложение.

```bash
npm run tauri dev
```

Команда сама запускает Vite. В [конфигурации Vite](../vite.config.ts) и [настройках Tauri](../src-tauri/tauri.conf.json) задан адрес `127.0.0.1:5173`. Если Vite не запускается, проверьте, свободен ли порт. Команда `npm run dev` запускает только Vite. Для работы с аккаунтами и треем нужен Tauri.

Сборка для разработки использует те же [файлы аккаунтов](../LOCAL_INSTALL.md#сохранённые-данные), что и установленное приложение. Для тестов с изменением или удалением аккаунтов используйте фиктивные данные.

## Карта кода

| Задача | С чего начать |
| --- | --- |
| Изменить экран или карточку | [App.tsx](../src/App.tsx) выбирает [страницу](../src/views/). Разметка и карточки лежат в [components](../src/components/), общие стили в [global.css](../src/styles/global.css). |
| Изменить отображение лимитов | [UsageMetric](../src/components/UsageMetric.tsx) показывает значение и полосу на карточке. Карточки и [строки трея](../src/data/trayRows.ts) используют общую логику для [периодов Codex](../src/data/codexQuota.ts) и [расходов On-Demand в Cursor](../src/data/cursorQuota.ts). |
| Найти обработчик команды | Имена и настройки провайдеров заданы в [providers.ts](../src/data/providers.ts). Вызовы из [codex.ts](../src/data/codex.ts) и [cursor.ts](../src/data/cursor.ts) зарегистрированы в [lib.rs](../src-tauri/src/lib.rs). |
| Проверить подключение и хранение | [useConnection](../src/data/useConnection.ts) управляет входом и импортом. [codex.rs](../src-tauri/src/codex.rs) и [cursor.rs](../src-tauri/src/cursor.rs) формируют сводки для интерфейса. [accounts.rs](../src-tauri/src/accounts.rs) читает индексы и считает ошибки чтения. |
| Разобрать обновление лимитов | [useProviderAccounts](../src/data/useProviderAccounts.ts) хранит данные аккаунтов и предотвращает одновременные запросы к одному аккаунту. [useRefreshSchedule](../src/data/useRefreshSchedule.ts) выбирает ближайшее время обновления и ставит [таймер в Rust](../src-tauri/src/refresh_alarm.rs). |
| Изменить системный трей | [useTray](../src/data/useTray.ts) передаёт строки меню в [tray.rs](../src-tauri/src/tray.rs). Обратное событие `tray-refresh-requested` запускает общее обновление. |
| Настроить запуск и окно | Элементы управления находятся в [SettingsView](../src/views/SettingsView.tsx). В Rust за них отвечают [автозапуск](../src-tauri/src/autostart.rs), [размер и показ окна](../src-tauri/src/startup_window.rs) и [прозрачность](../src-tauri/src/window_opacity.rs). |
| Разобрать переключение сборок | [BuildsView](../src/views/BuildsView.tsx) и [builds.css](../src/styles/builds.css) отвечают за экран **Builds**. [builds.ts](../src/data/builds.ts) вызывает [команды Rust](../src-tauri/src/builds/mod.rs). [catalog.rs](../src-tauri/src/builds/catalog.rs) хранит и проверяет пакеты, [supervisor.rs](../src-tauri/src/builds/supervisor.rs) управляет установкой, перезапуском и восстановлением. |

## Проверки

| Команда из корня проекта | Что проверяет |
| --- | --- |
| `npm run docs:check` | Локальные ссылки в документации |
| `npm test` | Сначала ссылки, затем [тесты Node.js](../tests/), включая интерфейс и саму проверку ссылок |
| `npm run test:tray` | Формирование строк трея в TypeScript |
| `npm run typecheck` | Типы TypeScript |
| `npm run build` | Типы и сборку интерфейса Vite в `dist/` |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Модульные тесты Rust и [интеграционные тесты](../src-tauri/tests/) |

[Тестовое окружение интерфейса](../tests/mountApp.mjs) использует happy-dom и подменяет команды Tauri. При изменениях окна или трея проверьте нужный сценарий из [руководства пользователя](usage.md) в приложении. В графическом сеансе GTK отдельно запустите тест **Click-through**, который обычный прогон Rust пропускает.

```bash
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib tray::tests::click_through -- --ignored
```

Для [сборки и проверки пакета](../LOCAL_INSTALL.md#сборка) используйте `npm run build:release`. [Скрипт сборки](../scripts/build-release.mjs) сверяет версии в [package.json](../package.json), [Cargo.toml](../src-tauri/Cargo.toml) и [tauri.conf.json](../src-tauri/tauri.conf.json), передаёт данные сборки в Rust через `QUOTA_BUILD_INFO` и регистрирует проверенный пакет в локальном каталоге. При обычном запуске `npm run tauri dev` экран **Builds** скрыт. Для ручной проверки откройте установленное приложение.

При [переключении между сборками](../LOCAL_INSTALL.md#как-проверить-сборки-из-разных-веток) Quota различает пакеты по уникальному ID. Имя ветки не меняет версию пакета Debian. Если после изменения формата аккаунтов или настроек прежняя сборка больше не сможет прочитать данные, увеличьте `dataFormat` в [build-info.mjs](../scripts/build-info.mjs). Quota блокирует переключение между сборками с разными значениями `dataFormat`.

## Документация

Сверьте изменения с [таблицей затронутых документов](agents/maintenance.md). Для предметных терминов используйте [глоссарий](../GLOSSARY.md). После правок запустите `npm run docs:check`.

[Скрипт](../scripts/check-docs.mjs) обходит файлы `.md` в корне и всё дерево `docs/`. Он проверяет локальные ссылки и изображения в Markdown, а также якоря заголовков в Markdown-файлах. Пути считаются от текущего документа, начальный `/` указывает на корень проекта. Проверка работает без сети и пропускает внешние адреса и примеры кода.

При ошибке скрипт печатает файл, номер строки и ссылку. Проверьте путь и регистр букв. Если меняли заголовок, обновите якоря во всех ссылках на него. Соответствие текста поведению приложения сверяйте по коду и тестам.
