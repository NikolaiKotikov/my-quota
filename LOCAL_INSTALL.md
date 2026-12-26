# Сборка и установка Quota на Ubuntu

Сборка проверена на Ubuntu 26.04, amd64. Приложение называется **Quota**, пакет и исполняемый файл — `quota-desktop`. Системная утилита дисковых квот `/usr/bin/quota` остаётся на месте. Все команды сборки выполняйте из корня репозитория.

## Подготовка

Используйте Node.js 24 с npm и стабильную версию Rust с Cargo. Установите системные библиотеки GTK, WebKit и утилиты для сборки и запуска.

```bash
sudo apt-get update
sudo apt-get install -y \
  build-essential pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libgtk-3-bin \
  libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev \
  curl wget file dpkg
```

Если Rust ещё не установлен, установите стабильную версию через rustup.

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain stable
. "$HOME/.cargo/env"
```

Установите зависимости из `package-lock.json`. Повторите этот шаг после изменения файла зависимостей. Явное указание реестра позволяет использовать публичные пакеты даже при настроенном внутреннем реестре npm.

```bash
npm ci --registry https://registry.npmjs.org
```

Для [запуска в режиме разработки](docs/development.md#запуск) подготовки достаточно.

## Сборка

```bash
npm run build:release
```

Команда проверяет документацию, запускает тесты интерфейса и Rust, проверяет типы и собирает приложение. Готовый пакет появится в `src-tauri/target/release/bundle/deb/`. В конце сборки скрипт проверяет имя пакета, версию, архитектуру, исполняемый файл и ярлык.

Для повторной сборки без тестов и проверки документации используйте `npm run build:release -- --skip-tests`. Проверки типов и пакета сохраняются.

## Установка и обновление

Если Quota запущена, выберите **Quit Quota** в меню значка в трее. Закрытие окна оставляет приложение в фоне.

Выполните из корня репозитория следующие команды. Они выбирают пакет текущей версии для архитектуры системы. Флаг `--reinstall` позволяет повторно установить сборку той же версии.

```bash
version=$(node -p "require('./package.json').version")
arch=$(dpkg --print-architecture)
deb="./src-tauri/target/release/bundle/deb/quota-desktop_${version}_${arch}.deb"
test "$(dpkg-deb -f "$deb" Package)" = quota-desktop &&
  test "$(dpkg-deb -f "$deb" Version)" = "$version" &&
  sudo apt-get install --reinstall --no-remove "$deb"
```

Проверьте версию и запустите приложение через ярлык.

```bash
dpkg-query -W quota-desktop
gtk-launch quota-desktop
```

После запуска [подключите аккаунт](docs/usage.md#подключение-аккаунта) или проверьте, что видны прежние аккаунты. В [настройках запуска](docs/usage.md#автозапуск-и-размер-окна) можно включить старт при входе в систему.

## Сохранённые данные

При обновлении сохраняется идентификатор `dev.pinkpixel.quota`. Ниже указаны пути по умолчанию для текущего пользователя.

| Данные | Путь |
| --- | --- |
| Аккаунты Codex и Cursor, данные для входа и последние показатели | `~/.quota/` |
| Настройки интерфейса и карточек | `~/.local/share/dev.pinkpixel.quota/` |
| Сохранённый размер окна | `~/.config/dev.pinkpixel.quota/startup-window-size.json` |
| Запись автозапуска | `~/.config/autostart/quota-desktop.desktop` |

Если заданы `XDG_DATA_HOME` и `XDG_CONFIG_HOME`, они заменяют `~/.local/share` и `~/.config` соответственно. Режим **Off** удаляет запись автозапуска. Файлы аккаунтов других провайдеров остаются на диске и игнорируются.

Файлы в `~/.quota/` могут содержать токены и ключи API. Исключайте их из отчётов об ошибках.
