# Quota

Quota is a Linux desktop app for monitoring **Codex** and **Cursor** usage across multiple accounts. This fork builds a single Debian package, `quota-desktop`.

## Build and run

Install Node.js with npm, Rust with Cargo, and the Linux development libraries listed in [LOCAL_INSTALL.md](LOCAL_INSTALL.md). Run these commands from the repository root.

```sh
npm ci
npm run build:release
```

The release script runs the frontend and Rust tests, builds the app and checks the package metadata, executable and desktop entry. The resulting `.deb` is in `src-tauri/target/release/bundle/deb/`. For a quicker rebuild, use `npm run build:release -- --skip-tests`. The package checks still run.

See [LOCAL_INSTALL.md](LOCAL_INSTALL.md) for installation and updates on Ubuntu.

## Connect accounts

Open **Add account** on the dashboard. Choose **Connect** for browser sign-in or **Import local** to use an existing session.

| Provider | Local import | Dashboard |
| --- | --- | --- |
| Codex | `$CODEX_HOME/auth.json`, by default `~/.codex/auth.json` | Reported quota windows, reset times and available limit resets |
| Cursor | `~/.config/Cursor/User/globalStorage/state.vscdb` | Total, Auto + Composer, API and on-demand usage |

Quota stores account files, including credentials, in `~/.quota`. The Rust backend sends account summaries to the interface. Existing Codex and Cursor accounts keep their saved settings. Quota ignores files belonging to other providers.

- **View all accounts** lets you pin, unpin or remove accounts. Pinned accounts refresh at startup when eligible. Auto refresh is off by default. Choose an interval from 30 seconds to 1 hour in the card menu. Unpinning pauses auto refresh.
- Click an account name to choose its HTTPS page, default browser or Chrome profile. Use **Browser settings** in the card menu to change the selection. **Reauthenticate** for Codex checks that the new sign-in matches the account.
- **Settings → Appearance** controls the theme and used or remaining percentages. When both providers have accounts, you can reorder or hide their dashboard sections.
- **Settings → Startup → Start at login** is **Off** by default. Choose **Tray only** to update usage in the background or **Tray and window** to also open the window at login. The choice takes effect at your next desktop login. Starting Quota manually always opens the window.
- **Settings → Startup → Startup window size** sets the window dimensions for the next launch.
- **Settings → Appearance → Window opacity** adjusts the entire window, including the title bar, text, controls and dialogs, from 30% to 100% in one-point steps. The first launch after switching from background opacity starts at 100%. Quota remembers your new setting. **Reset** restores 100%. On X11, the slider requires a compositor and an RGBA visual. Quota keeps your preference when transparency is unavailable.
- To watch usage while working in another app, set the opacity, choose **Always on Top** in the window manager's title bar menu, then check **Click-through** in the system tray. Clicks, scrolling and drags pass through the entire window, including the title bar. Uncheck **Click-through** in the tray to interact with Quota again. The mode lasts until you quit Quota.
- In **Click-through** mode, **Show Quota** shows a hidden window without requesting focus. On GNOME Wayland, showing a hidden window can still activate it and clear **Always on Top**. Restore a minimized window from the desktop overview.
- Closing the window keeps Quota running in the system tray. Select **Quit Quota** to exit.

## Development

```sh
npm run tauri dev
```

Run individual checks with `npm test`, `npm run typecheck` and `cargo test --locked --manifest-path src-tauri/Cargo.toml`.

The React interface lives in `src/`. [Provider descriptions](src/data/providers.ts) supply the dashboard, integrations, account pages and browser defaults. [The Tauri project](src-tauri/) contains both providers, account storage, refresh logic and Linux desktop integration.

## License

Based on [Quota by Pink Pixel](https://github.com/pinkpixel-dev/quota). Licensed under [Apache-2.0](LICENSE).
