# Сборка и установка Quota на Ubuntu

Сборка проверена на Ubuntu 26.04, amd64. Приложение называется **Quota**, пакет и исполняемый файл — `quota-desktop`. Системная утилита дисковых квот `/usr/bin/quota` остаётся на месте.

## Подготовка

Для сборки нужны Node.js с npm, Rust с Cargo и системные библиотеки GTK и WebKit. Для тестов интерфейса используйте Node.js 24.

```bash
sudo apt-get update
sudo apt-get install -y \
  build-essential pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev \
  libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev \
  curl wget file dpkg
```

Если Rust ещё не установлен, установите стабильную версию через rustup.

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain stable
. "$HOME/.cargo/env"
```

В корне репозитория установите зависимости из `package-lock.json`. Явное указание реестра позволяет использовать публичные пакеты даже при настроенном внутреннем реестре npm.

```bash
npm ci --registry https://registry.npmjs.org
```

## Сборка

```bash
npm run build:release
```

Команда запускает тесты интерфейса и Rust, проверяет типы, собирает приложение и проверяет содержимое пакета. Для повторной сборки без тестов используйте `npm run build:release -- --skip-tests`. Проверки пакета выполняются в обоих случаях.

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

## Автозапуск

В **Settings → Startup → Start at login** выберите **Tray only** для работы в фоне или **Tray and window**, чтобы при входе в систему открывалось и окно. По умолчанию выбран **Off**. Изменения действуют со следующего входа в графический сеанс. Ярлык и **Show Quota** открывают окно вручную. **Quit Quota** завершает приложение и сохраняет выбранный режим.

Quota управляет записью текущего пользователя в `$XDG_CONFIG_HOME/autostart/quota-desktop.desktop` (обычно `~/.config/autostart/quota-desktop.desktop`). При выборе **Off** Quota удаляет эту запись. При открытии настроек приложение заново проверяет её состояние.

## Сохранённые данные

При обновлении сохраняется идентификатор `dev.pinkpixel.quota`. Аккаунты Codex и Cursor читаются из `~/.quota`, настройки интерфейса — из `~/.local/share/dev.pinkpixel.quota`, размер окна — из `~/.config/dev.pinkpixel.quota/startup-window-size.json`. Файлы аккаунтов других провайдеров остаются на диске и игнорируются.
