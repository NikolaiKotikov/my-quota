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

### Switch between local builds

Install a release built with this feature once, then run `npm run build:release` in each worktree you want to test. In **Settings → Builds**, choose a branch and select **Install & restart**. Ubuntu asks for authorization through polkit. Only install builds you trust. **Restore & restart** reinstalls the exact previous package. Accounts and preferences are shared.

Each build embeds an independent ID, Git branch, commit, local change status and build time. The Debian version stays the same across branches. The per-user catalog keeps the latest verified package per branch plus the installed and previous packages. Builds without a branch share one slot. When changing stored data in a way that prevents going back, increment `dataFormat` in [build-info.mjs](scripts/build-info.mjs). Switching between different data formats is blocked.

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
- **Settings → Startup → Startup window size** sets the window dimensions for the next launch. You can drag the window edges to make it smaller without changing this setting. Both the size fields and **Use current size** apply a 640 × 620 px minimum, reduced if needed to fit the display’s work area.
- **Settings → Appearance → Window opacity** adjusts the entire window, including the title bar, text, controls and dialogs, from 30% to 100% in one-point steps. The first launch after switching from background opacity starts at 100%. Quota remembers your new setting. **Reset** restores 100%. On X11, the slider requires a compositor and an RGBA visual. Quota keeps your preference when transparency is unavailable.
- To watch usage while working in another app, set the opacity and check **Click-through** in the system tray. On X11 and XWayland, Quota automatically stays above other windows. Clicks, scrolling and drags pass through the entire window, including the title bar. **Show Quota** shows a hidden window without requesting focus.
- Uncheck **Click-through** in the tray to interact with Quota again. This removes automatic pinning and keeps any **Always on Top** setting you enabled beforehand. Quitting Quota resets **Click-through**.
- On GNOME, Quota prefers XWayland at startup, even when **Click-through** is off. If the window is maximized, Quota temporarily restores it to its normal size so it can stay on top. Turning off **Click-through** maximizes it again.
- If XWayland is unavailable or you start Quota with `GDK_BACKEND=wayland quota-desktop`, choose **Always on Top** in the title bar menu before enabling **Click-through**. On native Wayland, GNOME may activate the window and clear that setting when you show it again.
- Closing the window keeps Quota running in the system tray. Select **Quit Quota** to exit.

## Development

```sh
npm run tauri dev
```

Run individual checks with `npm test`, `npm run typecheck` and `cargo test --locked --manifest-path src-tauri/Cargo.toml`.

The React interface lives in `src/`. [Provider descriptions](src/data/providers.ts) supply the dashboard, integrations, account pages and browser defaults. [The Tauri project](src-tauri/) contains both providers, account storage, refresh logic and Linux desktop integration.

## License

Based on [Quota by Pink Pixel](https://github.com/pinkpixel-dev/quota). Licensed under [Apache-2.0](LICENSE).
