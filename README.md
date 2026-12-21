# Veil

[Windows releases](https://github.com/BGx-11/Veil/releases/latest) · [User guide](https://veil.iambgx.in/guide/) · [Privacy](https://veil.iambgx.in/privacy/)

Veil is a Windows browser for reading and comparing pages. Open two tabs side by side, drag the divider to give an article more space, or keep notes beside the text as you read.

## Using Veil 2.1

- Press **Ctrl+L** to enter an address or search. If a provider asks for verification, you can try the same search with another provider once without changing your default.
- Use Reader Mode on supported articles to put the text in a simpler layout.
- Press **Ctrl+Shift+N** to open a private window. Veil leaves those visits out of saved history and discards private notes when you close the window. Downloads stay on disk.

## What leaves your device

Search providers receive submitted queries. DuckDuckGo suggestions in a regular window can send partial queries as you type. Enabling search fallback can send a query to another provider.

The optional summarizer downloads a model and runs it locally. The desktop app filters supported requests through a local proxy. Tor routing covers only some traffic. Read the [privacy guide](https://veil.iambgx.in/privacy/) before relying on either feature.

## Build on Windows

Install Node.js 22, npm, Rust with the MSVC toolchain, the Visual Studio C++ build tools and WebView2. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for setup help.

```powershell
npm ci
npm run dev
```

| Command | What it runs |
| --- | --- |
| `npm test` | Address, reader, settings, workspace, favicon and vault checks |
| `npm run dev:next` | Website and interface preview without the desktop backend |
| `npm run build` | Static web build |
| `npm run tauri:build` | Windows desktop build |

## Compatibility

The [desktop interface](src/app/browser/page.tsx) displays pages through a [local proxy](src-tauri/src/proxy.rs). Some sites restrict embedded pages or require sign-in flows this version cannot handle.

When [reporting a broken site](https://github.com/BGx-11/Veil/issues), include the Veil version, a public page address and what happened. Remove private search terms, account details and sign-in tokens first.

[MIT license](LICENSE)
