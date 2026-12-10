# PlasmidDesk — experimental Windows preview

PlasmidDesk v1.28.6 is the unofficial Windows desktop fork of [BooneAndrewsLab/PlasmidPop](https://github.com/BooneAndrewsLab/PlasmidPop) by Matej Usaj and PlasmidPop contributors. It retains the upstream React/TypeScript editor and adds a Tauri 2 shell and a local folder sidebar. The upstream website is still PlasmidPop.

The desktop preview was previously named PlasmidPop Desktop. Older downloads retain their original names on the [fork's Releases page](https://github.com/suricatta/PlasmidPop/releases). The display name change does not change the app identifier or move the existing WebView profile or workspace settings.

## Build on Windows

Use a Node.js version supported by `package.json`, the Rust MSVC toolchain, Visual Studio C++ Build Tools and WebView2. Then run:

```sh
npm ci
npm run desktop:build -- --no-bundle
```

The standalone executable is built as `src-tauri/target/release/plasmidpop-desktop.exe`; the internal filename is unchanged. To check the displayed name and version, open **Settings → About**. The normal web build remains `npm run build`.

## Preview limits

- Tested in a Windows release build with a disposable GenBank fixture: nested Unicode paths, file listing and search, opening from the sidebar, and Ctrl+S round-trip preserving the fixture's sequence, topology and annotation.
- **Use only on separate copies of your data.** Saving to a bound file can overwrite it. External edits, interrupted writes, native folder dialogs and SnapGene write-back have not been fully validated. Do not rely on the preview for backups or production data. Do not open untrusted files or use this as a browsing surface while local filesystem access is active.
- The selected folder is not a security sandbox. Rename and Trash affect real files; Save As outside the workspace may fail. Workspace settings and cached documents can persist in the WebView profile.
- Desktop downloads are experimental previews, not supported production releases. The local build command above produces a standalone executable, not an installer.

The upstream code remains under [MIT](LICENSE); see [DATA-LICENSES.md](DATA-LICENSES.md) for upstream data attribution and separate terms.
