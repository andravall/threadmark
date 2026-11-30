<div align="center">
  <img src="public/icons/icon128.png" alt="Threadmark" width="88" height="88" />
  <h1>Threadmark</h1>
  <p><strong>Export, archive, and transfer AI conversations — locally in your browser.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Manifest-V3-d9441a?style=flat-square" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/Version-1.28.0-141413?style=flat-square" alt="Version 1.28.0" />
    <img src="https://img.shields.io/badge/Privacy-100%25_Local-15803d?style=flat-square" alt="100% Local" />
    <img src="https://img.shields.io/badge/Themes-13-141413?style=flat-square" alt="13 Themes" />
    <img src="https://img.shields.io/badge/Locales-13-141413?style=flat-square" alt="13 Locales" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0" /></a>
  </p>
</div>

---

Threadmark turns any AI chat or web article into clean, portable files—Markdown, JSON, HTML, Word, PNG, or PDF—or transfers the conversation context straight into another AI chat or note-taking app. Everything runs inside your browser with zero external servers and zero telemetry.

## Why Threadmark

- **100% Local Processing**: Parsing, formatting, syntax highlighting, math rendering, and image packaging happen on-device inside the extension.
- **No Lock-In**: Keep long-term archives in open formats (Markdown, JSON, HTML) or move an active thread between models without manual copy-paste.
- **Readable Exports**: Preserves code blocks, tables, inline math (KaTeX), timestamps, and optional model reasoning blocks cleanly.

## Highlights

- **8 Export Formats**: Markdown (`.md`), Plain Text (`.txt`), JSON (`.json`), Open-WebUI JSON, standalone HTML (with bundled KaTeX math & Prism syntax highlighting), Word (`.doc`), PNG (single or split ZIP), and print-ready PDF.
- **Cross-AI & PKM Transfer**: Continue a thread in another model (ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Grok, Qwen, Mistral, Copilot, and more) or open directly in Obsidian, Logseq, Bear, NotePlan, or Drafts.
- **Full Workspace Preview**: Inspect rendered HTML or raw source, toggle images, files, thinking blocks, timestamps, and Table of Contents, pick specific message turns, and switch between 13 built-in themes (`auto`, `modern-dark`, `modern-light`, `github-dark`, `github-light`, `nord`, `dracula`, `solarized-dark`, `solarized-light`, `catppuccin`, `monokai`, `synthwave`, `gruvbox`).
- **Batch Tab Export**: Package all open AI chat tabs in the current window into one `.zip` archive, a merged Markdown file, or an AI synthesis prompt.
- **Multi-Language UI**: Localized across **13 languages** (`public/_locales/`).
- **Keyboard-First**:
  - `Alt+Shift+A` — Open popup
  - `Alt+Shift+C` — Copy Markdown
  - `Alt+Shift+D` — Download Markdown
  - `Alt+Shift+P` — Open Workspace

## Supported Platforms

| Category | Targets |
| --- | --- |
| **AI Chats** | ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Qwen, Mistral, Copilot, Grok, Meta AI, Duck.ai, Lumo, Z.ai, Dola, Google AI Studio, Google Search AI, NotebookLM, Gemini Cloud Assist, Chub, Joyland |
| **Web Pages** | Any standard `http`/`https` article via Readability / Defuddle fallback |
| **Note Apps** | Obsidian (`obsidian://`), Logseq (`logseq://`), Bear (`bear://`), NotePlan (`noteplan://`), Drafts (`drafts://`) |

## Build & Development

Requires **Node.js >= 26**.

```bash
# Install dependencies
npm install

# Development build with hot reload
npm run dev

# Production builds
npm run build          # Chrome / Chromium MV3 (.output/chrome-mv3)
npm run build:firefox  # Firefox MV3 (.output/firefox-mv3)

# Lint & tests
npm run lint
npm run lint:ext
npm test
```

Load `.output/chrome-mv3` via `chrome://extensions` (Developer mode → **Load unpacked**), or `.output/firefox-mv3/manifest.json` via `about:debugging`.

## Project Structure

```text
threadmark/
├── entrypoints/
│   ├── background.js   # Service worker, context menus, shortcuts, tab transfer
│   ├── content.js      # In-page extraction & toast feedback
│   ├── popup/          # Quick Export, Transfer & Batch UI
│   ├── sidepanel/      # Persistent browser sidebar
│   ├── preview/        # Full-page Workspace & turn selector
│   └── options/        # Settings, themes, shortcuts & permissions
├── content/
│   ├── formatters/     # Markdown, HTML, JSON, Open-WebUI, Text, Doc, Image, Continuation
│   ├── styles/         # Space Grotesk & unified theme tokens (13 themes)
│   └── utils/          # Batch exporter, sanitizer, i18n, filename templates
├── packages/
│   └── decant-core/    # Shared AI & web-article parser engine
├── public/
│   ├── fonts/          # Bundled Space Grotesk variable font
│   ├── icons/          # Transparent PNG icon set
│   └── _locales/       # 13 UI language catalogs
├── tests/              # Node test suite & parser fixtures
└── e2e/                # Playwright end-to-end tests
```

## License

Licensed under [AGPL-3.0-only](LICENSE) with the [FOSS Linking Exception](FOSS-EXCEPTION.md).
