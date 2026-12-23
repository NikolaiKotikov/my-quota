# Локальная установка Quota на эту машину

Эта инструкция для Ubuntu 26.04 с glibc 2.43. Готовый AppImage с GitHub здесь не использовать: внутри него WebKit собран под более новую glibc, и приложение сразу падает с `GLIBC_2.44 not found`.

Ставить нужно `.deb`, собранный из этого репозитория. Пакет берёт системный WebKit, ставится в `/usr/bin/quota` и обновляется повторной установкой нового `.deb`.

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

Готовый пакет:

`src-tauri/target/release/bundle/deb/Quota_*_amd64.deb`

`--skip-tests` ускоряет повторную сборку. `--skip-checksums` не трогает `SHA256SUMS.txt`.

## Установка и обновление

Перед заменой закрыть Quota, если она запущена.

Если раньше стоял AppImage, убрать пользовательские перекрытия. Иначе меню и `PATH` продолжат запускать старую копию:

```bash
# ~/.local/bin обычно раньше /usr/bin
rm -f "$HOME/.local/bin/quota"

# пользовательский .desktop перекрывает пакетный
if [ -f "$HOME/.local/share/applications/quota.desktop" ]; then
  mv "$HOME/.local/share/applications/quota.desktop" \
     "$HOME/.local/share/applications/quota.desktop.appimage-bak"
fi
```

Поставить или обновить пакет:

```bash
sudo apt install ./src-tauri/target/release/bundle/deb/Quota_*_amd64.deb
```

Проверка:

```bash
which quota          # должно быть /usr/bin/quota
dpkg -s quota        # Version совпадает с package.json
quota
```

После правок в репозитории достаточно снова собрать `.deb` и выполнить `sudo apt install ...`. Отдельный перенос аккаунтов не нужен.

## Если снова взять готовый AppImage

На этой системе апстримный AppImage без правок не запускается. Рабочий обход для уже скачанного файла описан в заметке `agent-tools/notes/quota/appimage-webkit-glibc/webkit-glibc-mismatch.md`: распаковать AppImage и удалить вшитые `libwebkit2gtk-4.1` и `libjavascriptcoregtk-4.1`. Для своей разработки этот путь хуже `.deb`: после каждого обновления AppImage обход придётся повторять.
