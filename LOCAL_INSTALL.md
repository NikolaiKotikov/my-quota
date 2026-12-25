# Локальная установка Quota на эту машину

Эта инструкция для Ubuntu 26.04 с glibc 2.43. Готовый AppImage с GitHub здесь не использовать: внутри него WebKit собран под более новую glibc, и приложение сразу падает с `GLIBC_2.44 not found`.

Устанавливайте собранный из этого репозитория пакет `quota-desktop`. Он использует системный WebKit. В меню приложение называется **Quota**, в терминале запускается командой `quota-desktop`.

В Ubuntu имя пакета `quota` и путь `/usr/bin/quota` принадлежат утилитам дисковых квот. APT может заменить старую сборку Quota этими утилитами при автоматическом обновлении. В `src-tauri/tauri.linux.conf.json` для пакета и исполняемого файла заданы отдельные имена. Системную `quota` можно оставить установленной и обновлять как обычно.

Аккаунты лежат в `~/.quota`, настройки интерфейса — в `~/.local/share/dev.pinkpixel.quota`. Идентификатор приложения тот же, что у апстрима (`dev.pinkpixel.quota`), поэтому при переходе с AppImage на `.deb` интеграции и настройки подхватываются сами.

## Что поставить один раз

Системные пакеты для сборки Tauri:

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev \
  libgtk-3-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  libssl-dev \
  libxdo-dev \
  pkg-config \
  curl \
  wget \
  file \
  patchelf \
  build-essential
```

Rust, если `cargo` ещё нет:

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain stable
. "$HOME/.cargo/env"
```

В новом терминале проверить: `rustc --version` и `cargo --version`.

Зависимости фронтенда ставить с официального npm. В пользовательском `~/.npmrc` может быть внутренний registry, на котором `npm install` падает с 404:

```bash
cd /home/nkotikov/orca/my-quota
npm install --registry https://registry.npmjs.org
```

## Сборка

```bash
. "$HOME/.cargo/env"
cd /home/nkotikov/orca/my-quota
npm run build:release -- --skip-tests --skip-checksums --bundles deb
```

Пакет появится в `src-tauri/target/release/bundle/deb/` под именем `quota-desktop_<версия>_amd64.deb`. Сборка проверяет имя пакета, исполняемый файл и ярлык внутри архива даже с `--skip-tests`. Флаг `--skip-checksums` оставляет `SHA256SUMS.txt` без изменений.

## Установка и обновление

Перед обновлением выберите **Quit Quota** в меню значка в трее. Закрытие окна оставляет приложение запущенным.

Для установки и обновления берите файл текущей версии. Так старые сборки в той же папке не попадут в команду APT. Флаг `--reinstall` позволяет установить повторную сборку с той же версией.

```bash
cd /home/nkotikov/orca/my-quota
version=$(node -p "require('./package.json').version")
deb="./src-tauri/target/release/bundle/deb/quota-desktop_${version}_amd64.deb"
test "$(dpkg-deb -f "$deb" Package)" = quota-desktop && sudo apt install --reinstall "$deb"
```

Проверьте установку и запуск через ярлык GNOME.

```bash
command -v quota-desktop    # /usr/bin/quota-desktop
dpkg-query -W quota-desktop # версия из package.json
gtk-launch quota-desktop
```

При переходе со старого пакета замените в избранном GNOME старый ярлык `Quota.desktop` на `quota-desktop.desktop`. Если в меню две записи Quota, проверьте, остался ли в `~/.local/share/applications/` ярлык AppImage с `Exec`, указывающим на `AppRun`. Такой ярлык можно переименовать, добавив расширение `.bak`.

## Если снова взять готовый AppImage

На этой системе апстримный AppImage без правок не запускается. Рабочий обход для уже скачанного файла описан в заметке `agent-tools/notes/quota/appimage-webkit-glibc/webkit-glibc-mismatch.md`: распаковать AppImage и удалить вшитые `libwebkit2gtk-4.1` и `libjavascriptcoregtk-4.1`. Для своей разработки этот путь хуже `.deb`: после каждого обновления AppImage обход придётся повторять.
