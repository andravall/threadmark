import * as OFFLINE_ASSETS from '../lib/assets.js';
import {
  ExportFormatter,
  getMessageNumbers,
  getTocItems,
  isArticleConversation,
  resolveConversationLink,
  shouldIncludeAttribution,
  shouldIncludeTimestamps,
  formatMessageTimestamp,
  getOmittedAttachmentsSuffix,
} from './base.js';
import { sanitizeHtml } from '../utils/sanitizer.js';

import { protectCodeTokens, restoreCodeTokens } from '../../packages/decant-core/utils/widget-cleaner.js';

function sanitizeImageMarkdownTag(mdText) {
  return mdText.replace(/<Image\s+([^>]*?)(?:\/>|>(?:\s*<\/Image>)?)/gi, (match, attrsStr) => {
    const altMatch = attrsStr.match(/alt="([^"]*)"/i) || attrsStr.match(/alt='([^']*)'/i);
    const captionMatch =
      attrsStr.match(/caption="([^"]*)"/i) || attrsStr.match(/caption='([^']*)'/i);
    const srcMatch = attrsStr.match(/src="([^"]*)"/i) || attrsStr.match(/src='([^']*)'/i);
    const src = srcMatch ? srcMatch[1] : '';
    const rawAlt = altMatch ? altMatch[1] : captionMatch ? captionMatch[1] : 'Image';
    const alt = rawAlt.replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
    if (src && /^(?:https?:|data:image|blob:|\/|\.\/)/i.test(src)) {
      return `\n\n![${alt}](${src})\n\n`;
    }
    return '';
  });
}

/**
 * @param {any} conversation
 * @param {Record<string, any>} [options={}]
 * @param {{ katexCss?: string, prismCss?: string, katexJs?: string, autoRenderJs?: string, prismJs?: string } | null} [offlineAssets=null]
 * @returns {string}
 */
export function formatHtmlDocument(conversation, options = {}, offlineAssets = null) {
    if (!conversation) return '';
    const { title } = conversation;
    const messages = Array.isArray(conversation.messages) ? conversation.messages : [];
    const now = new Date();
    const formattedDate = `${now.getMonth() + 1}/${now.getDate()}/${now.getFullYear()} ${now.toLocaleTimeString('en-US', { hour12: false })}`;

    const platform = conversation.metadata?.Source || 'AI';
    const link = resolveConversationLink(conversation, options, '');
    const model = conversation.metadata?.Model || '';
    const method = conversation.metadata?.Method || '';
    const selectedTheme = options?.theme || conversation?.theme || '';
    const themeAttr =
      selectedTheme && selectedTheme !== 'system'
        ? ` data-theme="${escapeHtml(selectedTheme)}"`
        : '';

    const isWebArticle = isArticleConversation(conversation);
    const messageNumbers = getMessageNumbers(messages, options?.messageNumbering);
    const includeTimestamps = shouldIncludeTimestamps(options);

    // Table of Contents
    let tocHtml = '';
    if (options?.includeToc && !isWebArticle && messages && messages.length > 0) {
      const tocItems = getTocItems(messages, {
        messageNumbering: options?.messageNumbering,
        includeTimestamps,
        platform,
      })
        .map((item) => {
          const numberPrefix = item.number !== null ? `[${item.number}] ` : '';
          const dateSuffix = item.timestamp
            ? ` <span class="toc-date">${escapeHtml(item.timestamp)}</span>`
            : '';
          return `<li><a href="#msg-card-${item.index}"><strong>${escapeHtml(numberPrefix + item.label)}:</strong> ${escapeHtml(item.snippet)}${dateSuffix}</a></li>`;
        })
        .join('\n');
      tocHtml = `
        <nav class="toc-card" aria-label="Table of Contents">
          <div class="toc-title">📑 Table of Contents</div>
          <ol class="toc-list${messageNumbers[0] !== null ? ' toc-list-numbered' : ''}">
            ${tocItems}
          </ol>
        </nav>
      `;
    }

    // Convert messages
    const formattedMessages = isWebArticle
      ? messages
          .map((msg, idx) => {
            const htmlContent = sanitizeHtml(markdownToHtml(msg.content));
            return `
        <article id="msg-card-${idx}" class="article-card">
          <div class="message-content">
            ${htmlContent}
          </div>
        </article>
      `;
          })
          .join('\n')
      : messages
          .map((msg, idx) => {
            const isUser = msg.role === 'User';
            const roleClass = isUser ? 'role-user' : 'role-assistant';
            const roleName = isUser
              ? 'User'
              : msg.role && msg.role !== 'Assistant'
                ? msg.role
                : platform;
            const avatarText = isUser ? 'U' : roleName[0] || 'A';
            const msgNumber = messageNumbers[idx];
            const displayName =
              (msgNumber !== null ? `${roleName} [${msgNumber}]` : roleName) +
              getOmittedAttachmentsSuffix(msg);
            const timestamp = includeTimestamps ? formatMessageTimestamp(msg?.timestamp) : null;
            const dateBadge = timestamp
              ? `<span class="message-timestamp">${escapeHtml(timestamp)}</span>`
              : '';
            const htmlContent = sanitizeHtml(markdownToHtml(msg.content));

            return `
        <div id="msg-card-${idx}" class="message-card ${roleClass}">
          <div class="message-header">
            <div class="message-header-info">
              <div class="message-avatar">${escapeHtml(avatarText)}</div>
              <span>${escapeHtml(displayName)}</span>
              ${dateBadge}
            </div>
            <button class="copy-msg-btn" title="Copy message text">
              <svg class="copy-icon" viewBox="0 0 24 24" width="13" height="13"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
              <span>Copy</span>
            </button>
          </div>
          <div class="message-content">
            ${htmlContent}
          </div>
        </div>
      `;
          })
          .join('\n');

    const katexHeaders = offlineAssets
      ? `
  <style>
${offlineAssets.katexCss || ''}
${offlineAssets.prismCss || ''}
  </style>
  <script>
${offlineAssets.katexJs || ''}
  </script>
  <script>
${offlineAssets.autoRenderJs || ''}
  </script>
  <script>
${offlineAssets.prismJs || ''}
  </script>
  <script>
    function renderMath() {
      if (window.renderMathInElement) {
        renderMathInElement(document.body, {
          delimiters: [
            {left: '$$', right: '$$', display: true},
            {left: '$', right: '$', display: false},
            {left: '\\\\[', right: '\\\\]', display: true},
            {left: '\\\\(', right: '\\\\)', display: false}
          ],
          throwOnError: false
        });
      }
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', renderMath);
    } else {
      renderMath();
    }
  </script>
    `
      : '';

    return `<!DOCTYPE html>
<html lang="en"${themeAttr}>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title || 'AI Chat Export')}</title>
  <style>
    :root, [data-theme="modern-light"] {
      --bg-app: #f8fafc;
      --bg-card: #ffffff;
      --bg-bubble-user: #e2e8f0;
      --bg-bubble-ai: #ffffff;
      --text-primary: #0f172a;
      --text-secondary: #475569;
      --accent: #4f46e5;
      --accent-light: #e0e7ff;
      --border: #e2e8f0;
      --code-bg: #0f172a;
      --code-text: #f8fafc;
      --code-header-bg: #1e293b;
      --scrollbar-thumb: #cbd5e1;
    }

    [data-theme="modern-dark"], [data-theme="dark"] {
      --bg-app: #0f172a;
      --bg-card: #1e293b;
      --bg-bubble-user: #334155;
      --bg-bubble-ai: #1e293b;
      --text-primary: #f8fafc;
      --text-secondary: #94a3b8;
      --accent: #6366f1;
      --accent-light: #312e81;
      --border: #334155;
      --code-bg: #020617;
      --code-text: #f8fafc;
      --code-header-bg: #0f172a;
      --scrollbar-thumb: #475569;
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme]) {
        --bg-app: #0f172a;
        --bg-card: #1e293b;
        --bg-bubble-user: #334155;
        --bg-bubble-ai: #1e293b;
        --text-primary: #f8fafc;
        --text-secondary: #94a3b8;
        --accent: #6366f1;
        --accent-light: #312e81;
        --border: #334155;
        --code-bg: #020617;
        --code-text: #f8fafc;
        --code-header-bg: #0f172a;
        --scrollbar-thumb: #475569;
        color-scheme: dark;
      }
    }

    [data-theme="github-light"] {
      --bg-app: #ffffff;
      --bg-card: #ffffff;
      --bg-bubble-user: #f6f8fa;
      --bg-bubble-ai: #ffffff;
      --text-primary: #1f2328;
      --text-secondary: #656d76;
      --accent: #0969da;
      --accent-light: #ddf4ff;
      --border: #d0d7de;
      --code-bg: #f6f8fa;
      --code-text: #1f2328;
      --code-header-bg: #eaeef2;
      --scrollbar-thumb: #d0d7de;
    }

    [data-theme="github-dark"] {
      --bg-app: #0d1117;
      --bg-card: #161b22;
      --bg-bubble-user: #21262d;
      --bg-bubble-ai: #161b22;
      --text-primary: #e6edf3;
      --text-secondary: #8d96a0;
      --accent: #2f81f7;
      --accent-light: #101d2e;
      --border: #30363d;
      --code-bg: #161b22;
      --code-text: #e6edf3;
      --code-header-bg: #21262d;
      --scrollbar-thumb: #30363d;
    }

    [data-theme="nord"] {
      --bg-app: #2e3440;
      --bg-card: #3b4252;
      --bg-bubble-user: #434c5e;
      --bg-bubble-ai: #3b4252;
      --text-primary: #eceff4;
      --text-secondary: #d8dee9;
      --accent: #88c0d0;
      --accent-light: #3b4252;
      --border: #4c566a;
      --code-bg: #242933;
      --code-text: #eceff4;
      --code-header-bg: #2e3440;
      --scrollbar-thumb: #4c566a;
    }

    [data-theme="dracula"] {
      --bg-app: #282a36;
      --bg-card: #343746;
      --bg-bubble-user: #44475a;
      --bg-bubble-ai: #343746;
      --text-primary: #f8f8f2;
      --text-secondary: #9aa5ce;
      --accent: #bd93f9;
      --accent-light: #3b2d54;
      --border: #44475a;
      --code-bg: #1e1f29;
      --code-text: #f8f8f2;
      --code-header-bg: #282a36;
      --scrollbar-thumb: #6272a4;
    }

    [data-theme="solarized-light"] {
      --bg-app: #fdf6e3;
      --bg-card: #eee8d5;
      --bg-bubble-user: #eee8d5;
      --bg-bubble-ai: #fdf6e3;
      --text-primary: #3b4b52;
      --text-secondary: #586e75;
      --accent: #268bd2;
      --accent-light: #e0f2fe;
      --border: #d3cbb7;
      --code-bg: #073642;
      --code-text: #93a1a1;
      --code-header-bg: #002b36;
      --scrollbar-thumb: #93a1a1;
    }

    [data-theme="solarized-dark"] {
      --bg-app: #002b36;
      --bg-card: #073642;
      --bg-bubble-user: #073642;
      --bg-bubble-ai: #002b36;
      --text-primary: #a3b8ba;
      --text-secondary: #839496;
      --accent: #2ab7ca;
      --accent-light: #0d3b46;
      --border: #095264;
      --code-bg: #073642;
      --code-text: #93a1a1;
      --code-header-bg: #002b36;
      --scrollbar-thumb: #586e75;
    }

    [data-theme="catppuccin"] {
      --bg-app: #1e1e2e;
      --bg-card: #252538;
      --bg-bubble-user: #313244;
      --bg-bubble-ai: #252538;
      --text-primary: #cdd6f4;
      --text-secondary: #a6adc8;
      --accent: #b4befe;
      --accent-light: #313244;
      --border: #313244;
      --code-bg: #181825;
      --code-text: #cdd6f4;
      --code-header-bg: #1e1e2e;
      --scrollbar-thumb: #45475a;
    }

    [data-theme="monokai"] {
      --bg-app: #272822;
      --bg-card: #34352f;
      --bg-bubble-user: #3e3d32;
      --bg-bubble-ai: #34352f;
      --text-primary: #f8f8f2;
      --text-secondary: #a6a28c;
      --accent: #a6e22e;
      --accent-light: #3e3d32;
      --border: #49483e;
      --code-bg: #1e1f1c;
      --code-text: #f8f8f2;
      --code-header-bg: #272822;
      --scrollbar-thumb: #75715e;
    }

    [data-theme="synthwave"] {
      --bg-app: #262335;
      --bg-card: #34294f;
      --bg-bubble-user: #44356a;
      --bg-bubble-ai: #34294f;
      --text-primary: #f8f8f2;
      --text-secondary: #848bbd;
      --accent: #ff7edb;
      --accent-light: #44356a;
      --border: #493b67;
      --code-bg: #1e1a2b;
      --code-text: #36f9f6;
      --code-header-bg: #262335;
      --scrollbar-thumb: #614d85;
    }

    [data-theme="gruvbox"] {
      --bg-app: #282828;
      --bg-card: #3c3836;
      --bg-bubble-user: #504945;
      --bg-bubble-ai: #3c3836;
      --text-primary: #ebdbb2;
      --text-secondary: #a89984;
      --accent: #fe8019;
      --accent-light: #504945;
      --border: #504945;
      --code-bg: #1d2021;
      --code-text: #ebdbb2;
      --code-header-bg: #282828;
      --scrollbar-thumb: #665c54;
    }

    [data-theme="modern-dark"], [data-theme="dark"],
    [data-theme="github-dark"], [data-theme="nord"],
    [data-theme="dracula"], [data-theme="solarized-dark"],
    [data-theme="catppuccin"], [data-theme="monokai"],
    [data-theme="synthwave"], [data-theme="gruvbox"] {
      color-scheme: dark;
    }

    html, body {
      font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
      background-color: var(--bg-app);
      color: var(--text-primary);
      margin: 0;
      padding: 0;
      min-height: 100vh;
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      display: flex;
      flex-direction: column;
      align-items: center;
      transition: background-color 0.25s ease, color 0.25s ease;
    }

    .container {
      width: 100%;
      max-width: 860px;
      box-sizing: border-box;
      padding: 2.5rem 1.75rem 3.5rem;
    }

    header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
      margin-bottom: 2rem;
      padding-bottom: 1.5rem;
      border-bottom: 1px solid var(--border);
    }

    .header-title-section {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    h1 {
      font-family: inherit;
      font-size: clamp(1.45rem, 2.2vw, 1.95rem);
      font-weight: 700;
      letter-spacing: -0.025em;
      line-height: 1.25;
      margin: 0;
    }

    .metadata {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      font-size: 0.85rem;
      color: var(--text-secondary);
    }

    .meta-item {
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }

    .badge {
      background-color: var(--accent-light);
      color: var(--accent);
      padding: 0.15rem 0.5rem;
      border-radius: 9999px;
      font-weight: 500;
      font-size: 0.75rem;
    }

    .theme-switch-wrapper {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .theme-switch {
      position: relative;
      display: inline-block;
      width: 48px;
      height: 24px;
    }

    .theme-switch input {
      opacity: 0;
      width: 0;
      height: 0;
    }

    .slider {
      position: absolute;
      cursor: pointer;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background-color: #cbd5e1;
      transition: .3s;
      border-radius: 34px;
    }

    .slider:before {
      position: absolute;
      content: "";
      height: 18px;
      width: 18px;
      left: 3px;
      bottom: 3px;
      background-color: white;
      transition: .3s;
      border-radius: 50%;
      box-shadow: 0 1px 3px rgba(0,0,0,0.1);
    }

    input:checked + .slider {
      background-color: var(--accent);
    }

    input:checked + .slider:before {
      transform: translateX(24px);
    }

    .toc-card {
      background-color: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 1.1rem 1.35rem;
      margin-bottom: 0.5rem;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
    }

    .toc-title {
      font-size: 0.95rem;
      font-weight: 700;
      color: var(--text-primary);
      margin-bottom: 0.6rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .toc-list {
      margin: 0;
      padding-left: 1.25rem;
      list-style-type: decimal;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }

    .toc-list-numbered {
      list-style-type: none;
      padding-left: 0;
    }

    .toc-list li {
      font-size: 0.85rem;
      color: var(--text-secondary);
      line-height: 1.45;
    }

    .toc-list a {
      color: var(--accent);
      text-decoration: none;
      transition: color 0.15s ease;
    }

    .toc-list a:hover {
      text-decoration: underline;
    }

    .toc-date {
      color: var(--text-secondary);
      font-weight: 400;
      font-size: 0.78rem;
      white-space: nowrap;
    }

    .message-timestamp {
      font-weight: 400;
      font-size: 0.75rem;
      color: var(--text-secondary);
      white-space: nowrap;
    }

    .message-list {
      display: flex;
      flex-direction: column;
      gap: 1.5rem;
    }

    .message-card {
      overflow: hidden;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
      padding: 1.35rem 1.6rem;
      border-radius: 1rem;
      border: 1px solid var(--border);
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04), 0 10px 26px -16px rgba(15, 23, 42, 0.14);
      transition: transform 0.2s ease, border-color 0.25s ease, box-shadow 0.25s ease, background-color 0.25s ease;
    }

    .message-card:hover {
      transform: translateY(-1px);
      border-color: var(--accent);
    }

    .message-card.role-user {
      background-color: var(--bg-bubble-user);
      box-shadow: inset 3px 0 0 var(--accent), 0 1px 2px rgba(15, 23, 42, 0.04), 0 10px 26px -16px rgba(15, 23, 42, 0.14);
      align-self: flex-end;
      max-width: 86%;
    }

    .message-card.role-assistant {
      background-color: var(--bg-bubble-ai);
      align-self: flex-start;
      width: 100%;
    }

    .message-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--text-secondary);
    }

    .message-header-info {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .copy-msg-btn {
      background: none;
      border: 1px solid var(--border);
      color: var(--text-secondary);
      padding: 0.2rem 0.45rem;
      border-radius: 0.375rem;
      cursor: pointer;
      font-family: inherit;
      font-size: 0.75rem;
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      transition: all 0.2s ease;
      opacity: 0.8;
    }

    .copy-msg-btn:hover {
      opacity: 1;
      border-color: var(--accent);
      color: var(--accent);
      background-color: var(--accent-light);
    }

    .message-avatar {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.75rem;
      font-weight: 700;
    }

    .message-card.role-user .message-avatar {
      background-color: var(--accent);
      color: white;
    }

    .message-card.role-assistant .message-avatar {
      background-color: #047857;
      color: white;
    }

    .message-content {
      font-size: 0.95rem;
      line-height: 1.6;
    }

    .message-content p:first-child {
      margin-top: 0;
    }

    .message-content p:last-child {
      margin-bottom: 0;
    }

    .table-wrapper {
      overflow-x: auto;
      margin: 1rem 0;
      border: 1px solid var(--border);
      border-radius: 0.5rem;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    th, td {
      padding: 0.75rem 1rem;
      border-bottom: 1px solid var(--border);
    }

    th {
      background-color: var(--bg-app);
      font-weight: 600;
    }

    tr:last-child td {
      border-bottom: none;
    }

    .code-card {
      margin: 1rem 0;
      border-radius: 0.5rem;
      overflow: hidden;
      background-color: var(--code-bg);
      color: var(--code-text);
      border: 1px solid var(--border);
    }

    .code-card-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.55rem 1rem;
      background-color: var(--code-header-bg);
      border-bottom: 1px solid var(--border);
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.8rem;
      color: #cbd5e1;
    }

    .code-lang {
      text-transform: lowercase;
    }

    .copy-code-btn {
      background: none;
      border: 1px solid var(--border);
      color: #cbd5e1;
      padding: 0.25rem 0.5rem;
      border-radius: 0.25rem;
      cursor: pointer;
      font-family: inherit;
      font-size: 0.75rem;
      display: flex;
      align-items: center;
      gap: 0.25rem;
      transition: all 0.2s ease;
    }

    [data-theme="github-light"] .code-card-header,
    [data-theme="github-light"] .copy-code-btn {
      color: var(--text-secondary);
    }

    .copy-code-btn:hover {
      background-color: rgba(255, 255, 255, 0.05);
      color: var(--code-text);
    }

    .copy-icon {
      fill: currentColor;
    }

    pre {
      margin: 0;
      padding: 1rem;
      overflow-x: auto;
    }

    .code-card pre,
    .code-card pre[class*="language-"],
    .code-card code[class*="language-"] {
      background: transparent !important;
      text-shadow: none !important;
      margin: 0;
    }

    code {
      font-family: 'Fira Code', Consolas, Monaco, monospace;
      font-size: 0.875rem;
    }

    :not(pre) > code {
      background-color: var(--bg-bubble-user);
      color: var(--text-primary);
      padding: 0.15rem 0.3rem;
      border-radius: 0.25rem;
      font-size: 0.85em;
    }

    tbody tr:nth-child(even) td {
      background-color: rgba(148, 163, 184, 0.05);
    }

    .tm-chat-img {
      max-width: min(100%, 680px);
      max-height: 680px;
      width: auto;
      height: auto;
      border-radius: 12px;
      border: 1px solid var(--border);
      box-shadow: 0 8px 24px -12px rgba(15, 23, 42, 0.2);
      margin: 0.85rem 0;
      display: block;
    }

    .tm-img-unavailable {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.65rem 0.9rem;
      border-radius: 10px;
      border: 1px dashed var(--border);
      background-color: var(--bg-app);
      color: var(--text-secondary);
      font-size: 0.82rem;
      margin: 0.65rem 0;
    }

    blockquote {
      margin: 1rem 0;
      padding: 0.65rem 1rem;
      border-left: 4px solid var(--accent);
      background-color: rgba(99, 102, 241, 0.05);
      border-radius: 0 0.5rem 0.5rem 0;
      color: var(--text-secondary);
      font-style: italic;
    }

    .math-block {
      display: block;
      margin: 1rem 0;
      text-align: center;
      overflow-x: auto;
    }

    .math-inline {
      padding: 0 0.15rem;
    }

    h2, h3, h4 {
      font-family: inherit;
      letter-spacing: -0.015em;
      margin-top: 1.5rem;
      margin-bottom: 0.75rem;
    }

    ::-webkit-scrollbar {
      width: 8px;
      height: 8px;
    }

    ::-webkit-scrollbar-track {
      background: transparent;
    }

    ::-webkit-scrollbar-thumb {
      background: var(--scrollbar-thumb);
      border-radius: 4px;
    }

    ul.task-list {
      list-style: none;
      padding-left: 0.25rem;
    }

    .task-list-item {
      list-style: none;
      display: flex;
      align-items: baseline;
      gap: 0.5rem;
      margin: 0.35rem 0;
    }

    .task-checkbox {
      accent-color: var(--accent);
      width: 1rem;
      height: 1rem;
      cursor: default;
      margin: 0;
      flex-shrink: 0;
    }

    .thinking-block {
      margin: 1rem 0;
      border: 1px solid var(--border);
      border-radius: 0.5rem;
      background-color: rgba(79, 70, 229, 0.04);
      overflow: hidden;
      transition: background-color 0.2s ease;
    }

    [data-theme="modern-dark"] .thinking-block,
    [data-theme="dark"] .thinking-block,
    [data-theme="github-dark"] .thinking-block,
    [data-theme="nord"] .thinking-block,
    [data-theme="dracula"] .thinking-block,
    [data-theme="solarized-dark"] .thinking-block,
    [data-theme="catppuccin"] .thinking-block,
    [data-theme="monokai"] .thinking-block,
    [data-theme="synthwave"] .thinking-block,
    [data-theme="gruvbox"] .thinking-block {
      background-color: rgba(99, 102, 241, 0.08);
    }

    .thinking-summary {
      padding: 0.6rem 0.9rem;
      font-weight: 600;
      font-size: 0.85rem;
      color: var(--text-secondary);
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 0.4rem;
      user-select: none;
    }

    .thinking-summary:hover {
      color: var(--accent);
    }

    .thinking-icon {
      fill: currentColor;
      flex-shrink: 0;
    }

    .thinking-content {
      padding: 0.75rem 1rem;
      border-top: 1px solid var(--border);
      font-size: 0.9rem;
      color: var(--text-secondary);
      line-height: 1.5;
    }

    /* Prism Syntax Highlighting Tokens (Offline-ready) */
    .token.comment, .token.prolog, .token.doctype, .token.cdata { color: #94a3b8; font-style: italic; }
    .token.punctuation { color: #cbd5e1; }
    .token.property, .token.tag, .token.boolean, .token.number, .token.constant, .token.symbol, .token.deleted { color: #fb7185; }
    .token.selector, .token.attr-name, .token.string, .token.char, .token.builtin, .token.inserted { color: #34d399; }
    .token.operator, .token.entity, .token.url { color: #38bdf8; }
    .token.atrule, .token.attr-value, .token.keyword { color: #a5b4fc; font-weight: 600; }
    .token.function, .token.class-name { color: #fbbf24; }
    .token.regex, .token.important, .token.variable { color: #f59e0b; }

    [data-theme="github-light"] .token.comment,
    [data-theme="github-light"] .token.prolog,
    [data-theme="github-light"] .token.doctype,
    [data-theme="github-light"] .token.cdata { color: #57606a; }
    [data-theme="github-light"] .token.punctuation { color: #1f2328; }
    [data-theme="github-light"] .token.property,
    [data-theme="github-light"] .token.tag,
    [data-theme="github-light"] .token.boolean,
    [data-theme="github-light"] .token.number,
    [data-theme="github-light"] .token.constant,
    [data-theme="github-light"] .token.symbol,
    [data-theme="github-light"] .token.deleted { color: #0550ae; }
    [data-theme="github-light"] .token.selector,
    [data-theme="github-light"] .token.attr-name,
    [data-theme="github-light"] .token.string,
    [data-theme="github-light"] .token.char,
    [data-theme="github-light"] .token.builtin,
    [data-theme="github-light"] .token.inserted { color: #116329; }
    [data-theme="github-light"] .token.operator,
    [data-theme="github-light"] .token.entity,
    [data-theme="github-light"] .token.url { color: #953800; }
    [data-theme="github-light"] .token.atrule,
    [data-theme="github-light"] .token.attr-value,
    [data-theme="github-light"] .token.keyword { color: #cf222e; }
    [data-theme="github-light"] .token.function,
    [data-theme="github-light"] .token.class-name { color: #8250df; }

    .export-footer {
      margin-top: 3rem;
      padding-top: 1.5rem;
      border-top: 1px solid var(--border);
      text-align: center;
      font-size: 0.85rem;
      color: var(--text-secondary);
      width: 100%;
    }

    .export-footer a {
      color: var(--accent);
      text-decoration: none;
      font-weight: 600;
      transition: color 0.2s ease;
    }

    .export-footer a:hover {
      text-decoration: underline;
    }

    @media print {
      @page {
        margin: 12mm 15mm;
        size: auto;
        background: var(--bg-app);
      }
      html, body {
        display: block !important;
        background-color: var(--bg-app) !important;
        color: var(--text-primary) !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .message-list {
        display: block !important;
      }
      .container {
        padding: 0 !important;
        max-width: 100% !important;
        width: 100% !important;
        box-sizing: border-box !important;
      }
      header {
        padding: 0 1.5rem 1.25rem 1.5rem !important;
        margin-bottom: 1.5rem !important;
        border-bottom: 1px solid var(--border) !important;
      }
      .header-title-section h1 {
        margin: 0.25rem 0 0 0 !important;
      }
      .copy-code-btn,
      .copy-msg-btn,
      .theme-switch-wrapper {
        display: none !important;
      }
      .message-card {
        max-width: 100% !important;
        width: 100% !important;
        box-sizing: border-box !important;
        page-break-inside: auto;
        break-inside: auto;
        box-shadow: none !important;
        border: 1px solid var(--border) !important;
      }
      .message-card.role-user {
        background-color: var(--bg-bubble-user) !important;
        color: var(--text-primary) !important;
      }
      ${
        options?.pageBreakPerPrompt
          ? `.message-card.role-user ~ .message-card.role-user {
        page-break-before: always !important;
        break-before: page !important;
      }`
          : ''
      }
      .message-card.role-assistant {
        background-color: var(--bg-bubble-ai) !important;
        color: var(--text-primary) !important;
      }
      .article-card {
        background-color: var(--bg-card) !important;
        border: 1px solid var(--border) !important;
        color: var(--text-primary) !important;
        padding: 1.25rem 1.5rem !important;
        box-sizing: border-box !important;
        max-width: 100% !important;
        width: 100% !important;
      }
      .message-header,
      h1, h2, h3, h4, h5, h6 {
        page-break-after: avoid;
        break-after: avoid;
        color: var(--text-primary) !important;
      }
      .thinking-block {
        background-color: rgba(99, 102, 241, 0.08) !important;
        border-color: var(--border) !important;
      }
      .thinking-summary {
        color: var(--accent) !important;
      }
      .thinking-content {
        color: var(--text-secondary) !important;
        border-top-color: var(--border) !important;
        display: block !important;
      }
      details.thinking-block .thinking-content {
        display: block !important;
      }
      .code-card {
        max-width: 100% !important;
        box-sizing: border-box !important;
        page-break-inside: avoid;
        break-inside: avoid;
        background-color: var(--code-bg) !important;
        color: var(--code-text) !important;
        border-color: var(--border) !important;
      }
      .code-card-header {
        background-color: var(--code-header-bg) !important;
        color: var(--text-secondary) !important;
        border-bottom-color: var(--border) !important;
      }
      pre, code {
        white-space: pre-wrap !important;
        word-break: break-word !important;
        overflow-wrap: break-word !important;
      }
      .table-wrapper {
        overflow-x: visible !important;
      }
      table {
        width: 100% !important;
        table-layout: fixed !important;
        word-break: break-word !important;
      }
      thead {
        display: table-header-group;
      }
      tr {
        page-break-inside: avoid;
        break-inside: avoid;
      }
      th, td {
        word-break: break-word !important;
        border-color: var(--border) !important;
      }
      th {
        background-color: var(--bg-bubble-user) !important;
        color: var(--text-primary) !important;
      }
      img {
        max-width: 100% !important;
        height: auto !important;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .export-footer {
        margin-top: 1.5rem !important;
        padding: 0 1.5rem !important;
        border-top: none !important;
        color: var(--text-secondary) !important;
        box-sizing: border-box !important;
      }
      * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    }
  </style>
  ${katexHeaders}
</head>
<body>
  <div class="container">
    <header>
      <div class="header-title-section">
        <div class="metadata">
          <span class="badge">${escapeHtml(platform)}</span>
          <span class="meta-item">Exported: ${formattedDate}</span>
          ${shouldIncludeAttribution(options) ? `<span class="meta-item">Threadmark</span>` : ''}
          ${link && sanitizeUrl(link, false) ? `<span class="meta-item"><a href="${sanitizeUrl(link, false)}" target="_blank" rel="noopener noreferrer" style="color: inherit;">Original Link</a></span>` : ''}
          ${model ? `<span class="meta-item">Model: ${escapeHtml(model)}</span>` : ''}
          ${method ? `<span class="meta-item">Method: ${escapeHtml(method)}</span>` : ''}
        </div>
        <h1>${escapeHtml(title || 'AI Chat Export')}</h1>
      </div>
    </header>

    <main class="message-list">
      ${tocHtml}
      ${formattedMessages}
    </main>

    ${
      shouldIncludeAttribution(options)
        ? `
    <footer class="export-footer">
      <p>Exported with Threadmark</p>
    </footer>`
        : ''
    }
  </div>

  <script>
    function applyDocumentTheme(theme) {
      if (theme && theme !== 'system') {
        document.documentElement.setAttribute('data-theme', theme);
      } else {
        const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        document.documentElement.setAttribute('data-theme', isDark ? 'modern-dark' : 'modern-light');
      }
    }

    window.addEventListener('message', (event) => {
      const sameOrigin =
        event.origin === window.location.origin && window.location.origin !== 'null';
      if (event.source !== window.parent && event.source !== window && !sameOrigin) {
        return;
      }
      if (event.data && event.data.action === 'setTheme') {
        applyDocumentTheme(event.data.theme);
      } else if (event.data && event.data.action === 'print') {
        window.print();
      }
    });

    document.addEventListener('click', (e) => {
      const codeBtn = e.target.closest('.copy-code-btn');
      if (codeBtn) {
        copyCode(codeBtn);
        return;
      }
      const msgBtn = e.target.closest('.copy-msg-btn');
      if (msgBtn) {
        copyMessage(msgBtn);
        return;
      }
    });

    async function copyCode(button) {
      const card = button.closest('.code-card');
      const codeBlock = card ? card.querySelector('code') : null;
      if (!codeBlock) return;
      const span = button.querySelector('span');
      const originalBtnText = span ? span.textContent : 'Copy';

      try {
        await navigator.clipboard.writeText(codeBlock.textContent || '');
        if (span) span.textContent = 'Copied!';
        button.style.borderColor = '#10b981';
        button.style.color = '#10b981';

        setTimeout(() => {
          if (span) span.textContent = originalBtnText;
          button.style.borderColor = '';
          button.style.color = '';
        }, 2000);
      } catch (err) {
        console.debug('Failed to copy text: ', err);
      }
    }

    async function copyMessage(button) {
      const card = button.closest('.message-card');
      const content = card ? card.querySelector('.message-content') : null;
      if (!content) return;
      const text = content.innerText || content.textContent || '';
      const span = button.querySelector('span');
      const originalText = span ? span.textContent : 'Copy';
      
      try {
        await navigator.clipboard.writeText(text.trim());
        if (span) span.textContent = 'Copied!';
        button.style.borderColor = '#10b981';
        button.style.color = '#10b981';
        
        setTimeout(() => {
          if (span) span.textContent = originalText;
          button.style.borderColor = '';
          button.style.color = '';
        }, 2000);
      } catch (err) {
        console.debug('Failed to copy message text: ', err);
      }
    }

    function highlightFallbackCode() {
      const tokenRe = /(&#?\\w+;)|("([^"\\\\]|\\\\.)*"|'([^'\\\\]|\\\\.)*')|(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/|(?<!&)#[^\\n]*)|(\\b(?:const|let|var|function|return|if|else|for|while|import|export|from|class|extends|async|await|try|catch|def|self|print|public|private|static|void|int|string|boolean|type|interface|struct)\\b)|(\\b\\d+(?:\\.\\d+)?\\b)/g;

      document.querySelectorAll('pre code').forEach((codeBlock) => {
        const html = codeBlock.innerHTML;
        if (html.includes('class="token')) return;
        codeBlock.innerHTML = html.replace(
          tokenRe,
          (match, entity, str, _s1, _s2, comment, kw, num) => {
            if (entity) return entity;
            if (str) return '<span class="token string">' + str + '</span>';
            if (comment) return '<span class="token comment">' + comment + '</span>';
            if (kw) return '<span class="token keyword">' + kw + '</span>';
            if (num) return '<span class="token number">' + num + '</span>';
            return match;
          },
        );
      });
    }

    window.addEventListener('DOMContentLoaded', () => {
      applyDocumentTheme(document.documentElement.getAttribute('data-theme') || 'system');
      if (window.Prism) {
        Prism.highlightAll();
      } else {
        highlightFallbackCode();
      }
    });
  </script>
</body>
</html>`;
}

export function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function sanitizeUrl(url, isImage = false) {
  if (!url || typeof url !== 'string') return '';
  let trimmed = url.trim().replace(/^<|>$/g, '');
  trimmed = trimmed.replace(/&amp;/g, '&');
  const normalizedCheck = Array.from(trimmed)
    .filter((ch) => {
      const c = ch.charCodeAt(0);
      return c > 32 && c !== 127;
    })
    .join('');
  if (isImage) {
    if (
      /^(?:https?:|data:image\/(?!svg\+xml\b)[a-z0-9.+-]+(?:;|,)|blob:|\/(?!\/)|\.\/)/i.test(
        normalizedCheck,
      )
    ) {
      return trimmed
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }
    return '';
  }
  if (/^(?:https?:|mailto:|tel:|#|\/(?!\/)|\.\/)/i.test(normalizedCheck)) {
    return trimmed
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  return '';
}

function cleanLatexMath(latex) {
  if (!latex || typeof latex !== 'string') return '';
  return latex.replace(/\\\\([a-zA-Z]+)/g, '\\$1').replace(/\\([_\][*])/g, '$1');
}

function applyInlineEmphasis(escapedText) {
  let out = escapedText;
  out = out.replace(/~~(?!\s)(.+?)(?<!\s)~~/g, '<del>$1</del>');
  out = out.replace(/\*\*(?!\s)(.+?)(?<!\s)\*\*/g, '<strong>$1</strong>');
  out = out.replace(
    /(?<![\p{L}\p{N}_\\])___(?!\s)((?:[^_]|(?<!_)_(?!_)|(?<=[\p{L}\p{N}])__+(?=[\p{L}\p{N}]))+?)(?<!\s)___(?!_*[\p{L}\p{N}])/gu,
    '<strong><em>$1</em></strong>',
  );
  out = out.replace(
    /(?<![\p{L}\p{N}_\\])__(?!\s)((?:[^_]|(?<!_)_(?!_)|(?<=[\p{L}\p{N}])__+(?=[\p{L}\p{N}]))+?)(?<!\s)__(?!_*[\p{L}\p{N}])/gu,
    '<strong>$1</strong>',
  );
  out = out.replace(/(?<!\*)\*(?!\s)(.+?)(?<!\s)\*(?!\*)/g, '<em>$1</em>');
  out = out.replace(
    /(?<![\p{L}\p{N}_\\])_(?!\s)((?:[^_]|(?<=[\p{L}\p{N}])_(?!_)|(?<=[\p{L}\p{N}])__+(?=[\p{L}\p{N}]))+?)(?<!\s)_(?!_*[\p{L}\p{N}])/gu,
    '<em>$1</em>',
  );
  return out;
}

function isLikelyCurrencyMathBody(rawMath) {
  if (!rawMath || /^\s|\s$/.test(rawMath)) return true;
  if (/^\d[\d,.\s]*(?:(?:and|to|or|[-–—])\s*\$?\d[\d,.]*)?$/i.test(rawMath.trim())) {
    return true;
  }
  return false;
}

function escapeMathHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function inlineParse(text, mathBlockPlaceholders = null, referenceDefs = null) {
  const placeholders = [];
  let tokenCounter = 0;

  // 1. Extract inline code `...` FIRST (before escape tokenization) so backslashes inside code stay literal
  text = text.replace(/(`+)([^`\n]+?)\1/g, (match, _ticks, code) => {
    const id = `@@INLINECODE${tokenCounter++}@@`;
    placeholders.push({
      id,
      html: `<code>${escapeHtml(code)}</code>`,
    });
    return id;
  });

  // 1b. Preserve explicit <br> tags (e.g., multi-line table cells) outside inline code
  text = text.replace(/<br\s*\/?>/gi, () => {
    const id = `@@LINEBREAK${tokenCounter++}@@`;
    placeholders.push({
      id,
      html: '<br>',
    });
    return id;
  });

  // 2. Extract block math $$...$$ and \[...\] BEFORE escape tokenization and HTML-escape < > & so DOMPurify preserves formulas
  text = text.replace(/\\\[([\s\S]+?)\\\](?!\()/g, (match, math) => {
    const id = `@@MATHBLOCK${tokenCounter++}@@`;
    placeholders.push({
      id,
      html: `<span class="math-block">$$${escapeMathHtml(cleanLatexMath(math))}$$</span>`,
    });
    return id;
  });

  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (match, math) => {
    const id = `@@MATHBLOCK${tokenCounter++}@@`;
    placeholders.push({
      id,
      html: `<span class="math-block">$$${escapeMathHtml(cleanLatexMath(math))}$$</span>`,
    });
    return id;
  });

  // 3. Extract inline math \(...\) and non-currency $...$ BEFORE escape tokenization
  text = text.replace(/\\\(([\s\S]+?)\\\)(?!\()/g, (match, math) => {
    const id = `@@MATHINLINE${tokenCounter++}@@`;
    placeholders.push({
      id,
      html: `<span class="math-inline">$${escapeMathHtml(cleanLatexMath(math))}$</span>`,
    });
    return id;
  });

  text = text.replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$(?!\d)/g, (match, math) => {
    if (isLikelyCurrencyMathBody(math)) {
      return match;
    }
    const id = `@@MATHINLINE${tokenCounter++}@@`;
    placeholders.push({
      id,
      html: `<span class="math-inline">$${escapeMathHtml(cleanLatexMath(math))}$</span>`,
    });
    return id;
  });

  // 3b. Protect backslash-escaped characters (\$, \*, etc.) in remaining prose
  const escapePlaceholders = [];
  text = text.replace(/\\([\\`*_#+[\]()!.$~-])/g, (match, char) => {
    const id = `@@ESCAPECHAR${tokenCounter++}@@`;
    escapePlaceholders.push({ id, char });
    return id;
  });

  // 4. Extract images & links BEFORE HTML escaping and emphasis so URL underscores never become <em>
  const restoreEscapesRaw = (raw) => {
    let val = raw;
    for (const { id, char } of escapePlaceholders) {
      val = val.replace(id, () => char);
    }
    return val;
  };
  const restoreEscapesInLabel = (raw) => escapeHtml(restoreEscapesRaw(raw));

  text = text.replace(
    /!\[([^\]\n]*)\]\(\s*<?([^>\s)]+)>?(?:\s+["'][^"']*["'])?\s*\)/g,
    (match, altText, rawUrl) => {
      const safeUrl = sanitizeUrl(restoreEscapesRaw(rawUrl), true);
      if (!safeUrl) return '';
      const id = `@@IMG${tokenCounter++}@@`;
      placeholders.push({
        id,
        html: `<img src="${safeUrl}" alt="${restoreEscapesInLabel(altText)}" class="tm-chat-img" style="max-width: min(100%, 680px); max-height: 680px; width: auto; height: auto; border-radius: 12px; margin: 0.85rem 0; display: block;" />`,
      });
      return id;
    },
  );

  if (referenceDefs && referenceDefs.size > 0) {
    text = text.replace(/!\[([^\]\n]*)\]\[([^\]\n]*)\]/g, (match, altText, refId) => {
      const key = (refId || altText).trim().toLowerCase();
      const url = referenceDefs.get(key);
      if (url) {
        const safeUrl = sanitizeUrl(url, true);
        if (!safeUrl) return '';
        const id = `@@IMG${tokenCounter++}@@`;
        placeholders.push({
          id,
          html: `<img src="${safeUrl}" alt="${restoreEscapesInLabel(altText)}" class="tm-chat-img" style="max-width: min(100%, 680px); max-height: 680px; width: auto; height: auto; border-radius: 12px; margin: 0.85rem 0; display: block;" />`,
        });
        return id;
      }
      return match;
    });
  }

  text = text.replace(
    /\[([^\]\n]+)\]\(\s*<?([^>\s)]+)>?(?:\s+["'][^"']*["'])?\s*\)/g,
    (match, linkText, rawUrl) => {
      const safeUrl = sanitizeUrl(restoreEscapesRaw(rawUrl), false);
      const renderedText = applyInlineEmphasis(restoreEscapesInLabel(linkText));
      const id = `@@LINK${tokenCounter++}@@`;
      placeholders.push({
        id,
        html: safeUrl
          ? `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${renderedText}</a>`
          : renderedText,
      });
      return id;
    },
  );

  if (referenceDefs && referenceDefs.size > 0) {
    text = text.replace(/\[([^\]\n]+)\]\[([^\]\n]*)\]/g, (match, linkText, refId) => {
      const key = (refId || linkText).trim().toLowerCase();
      const url = referenceDefs.get(key);
      if (url) {
        const safeUrl = sanitizeUrl(url, false);
        const renderedText = applyInlineEmphasis(restoreEscapesInLabel(linkText));
        const id = `@@LINK${tokenCounter++}@@`;
        placeholders.push({
          id,
          html: safeUrl
            ? `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${renderedText}</a>`
            : renderedText,
        });
        return id;
      }
      return match;
    });
  }

  // 5. HTML escape remaining prose and apply emphasis (bold/italic/strikethrough)
  text = applyInlineEmphasis(escapeHtml(text));

  // 6. Restore escape placeholders first (rendered as literal escaped chars)
  escapePlaceholders.forEach(({ id, char }) => {
    text = text.replace(id, () => escapeHtml(char));
  });

  // 7. Restore placeholders (inline code, math, images, links)
  for (let i = placeholders.length - 1; i >= 0; i--) {
    const { id, html } = placeholders[i];
    text = text.replace(id, () => html);
  }

  // 8. Restore outer block math placeholders if present
  if (mathBlockPlaceholders && mathBlockPlaceholders.size > 0) {
    for (const [id, mathHtml] of mathBlockPlaceholders.entries()) {
      if (text.includes(id)) {
        text = text.replaceAll(id, mathHtml);
      }
    }
  }

  return text;
}

function renderTable(rows, mathBlockPlaceholders = null, referenceDefs = null) {
  if (rows.length === 0) return '';

  const isSeparator = (r) => /^[|\s:-]+$/.test(r.trim());

  const parsedRows = rows.map((r) => {
    const cells = r
      .trim()
      .split(/(?<!\\)\|/)
      .map((c) => c.trim().replace(/\\\|/g, '|'));
    if (cells[0] === '') cells.shift();
    if (cells[cells.length - 1] === '') cells.pop();
    return cells;
  });

  const bodyRows = [];
  let headerCells = [];
  let alignments = [];

  for (let i = 0; i < parsedRows.length; i++) {
    const rawRow = rows[i];
    const cells = parsedRows[i];

    if (i === 0) {
      headerCells = cells;
    } else if (isSeparator(rawRow)) {
      alignments = cells.map((cell) => {
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        return 'left';
      });
    } else {
      bodyRows.push(cells);
    }
  }

  let tableHtml = '<div class="table-wrapper"><table>\n';

  if (headerCells.length > 0) {
    tableHtml += '<thead><tr>\n';
    headerCells.forEach((cell, idx) => {
      const align = alignments[idx] ? ` style="text-align: ${alignments[idx]};"` : '';
      tableHtml += `  <th${align}>${inlineParse(cell, mathBlockPlaceholders, referenceDefs)}</th>\n`;
    });
    tableHtml += '</tr></thead>\n';
  }

  if (bodyRows.length > 0) {
    tableHtml += '<tbody>\n';
    bodyRows.forEach((row) => {
      tableHtml += '<tr>\n';
      row.forEach((cell, idx) => {
        const align = alignments[idx] ? ` style="text-align: ${alignments[idx]};"` : '';
        tableHtml += `  <td${align}>${inlineParse(cell, mathBlockPlaceholders, referenceDefs)}</td>\n`;
      });
      tableHtml += '</tr>\n';
    });
    tableHtml += '</tbody>\n';
  }

  tableHtml += '</table></div>\n';
  return tableHtml;
}

export function markdownToHtml(mdText) {
  if (!mdText) return '';

  // 1. Protect fenced & inline code FIRST so <think>, <Image>, math, and refs inside code stay literal
  const { masked, placeholders: codePlaceholders } = protectCodeTokens(mdText);
  mdText = masked;

  // 2. Process <think>...</think> reasoning blocks outside code fences using trusted internal sentinels
  const thinkOpenSentinel = `@@TM_THINK_OPEN_${Math.random().toString(36).slice(2, 8)}@@`;
  const thinkCloseSentinel = `@@TM_THINK_CLOSE_${Math.random().toString(36).slice(2, 8)}@@`;
  mdText = mdText.replace(/<think>([\s\S]*?)<\/think>/gi, (match, thinkContent) => {
    return `\n\n${thinkOpenSentinel}\n\n${thinkContent.trim()}\n\n${thinkCloseSentinel}\n\n`;
  });

  // 3. Fallback: normalize XML-style <Image .../> tags outside code blocks
  mdText = sanitizeImageMarkdownTag(mdText);

  // 4. Convert multi-line or bracket display math \[ ... \] or \\[ ... \\] to $$ ... $$
  mdText = mdText.replace(/(?:\\{1,2}\[)([\s\S]+?)(?:\\{1,2}\])(?!\()/g, (match, math) => {
    return `\n\n$$${math}$$\n\n`;
  });

  // 5. Normalize double-escaped inline math \\( ... \\) to \( ... \) so inlineParse preserves spacing without currency heuristic interference
  mdText = mdText.replace(/\\\\\(([\s\S]+?)\\\\\)(?!\()/g, (match, math) => {
    return `\\(${math}\\)`;
  });

  // 6. Pre-extract display math blocks ($$ ... $$) so multi-line equations are preserved as single blocks
  const mathBlockPlaceholders = new Map();
  let mathBlockCounter = 0;
  mdText = mdText.replace(/\$\$([\s\S]+?)\$\$/g, (match, math, offset, fullText) => {
    const isMultiLine = math.includes('\n');
    let isStandalone = isMultiLine;
    if (!isStandalone) {
      const lineStart = fullText.lastIndexOf('\n', offset - 1);
      const before = fullText.substring(lineStart + 1, offset);
      const end = offset + match.length;
      const lineEnd = fullText.indexOf('\n', end);
      const after = lineEnd === -1 ? fullText.substring(end) : fullText.substring(end, lineEnd);
      isStandalone = before.trim() === '' && after.trim() === '';
    }

    if (isStandalone) {
      const id = `@@HTML_MATH_BLOCK_${mathBlockCounter++}@@`;
      const cleanMath = isMultiLine ? cleanLatexMath(math).trim() : cleanLatexMath(math);
      mathBlockPlaceholders.set(id, `<span class="math-block">$$${escapeMathHtml(cleanMath)}$$</span>`);
      return `\n\n${id}\n\n`;
    }

    // Inline math: convert to \(...\) so it does not inject blank lines or trip currency checks
    return `\\(${cleanLatexMath(math)}\\)`;
  });

  // 7. Extract reference link / image definitions outside code blocks
  const referenceDefs = new Map();
  mdText = mdText.replace(
    /^\s*\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s+["'(].*?["')])?\s*$/gm,
    (match, label, url) => {
      referenceDefs.set(label.trim().toLowerCase(), url.trim());
      return '';
    },
  );

  // 8. Restore fenced & inline code before line-by-line block parsing
  mdText = restoreCodeTokens(mdText, codePlaceholders);

  const parseInline = (text) => inlineParse(text, mathBlockPlaceholders, referenceDefs);

  const lines = mdText.split(/\r?\n/);
  let html = '';

  let inCodeBlock = false;
  let codeLines = [];
  let codeLang = '';
  let codeFenceChar = '`';
  let codeFenceLen = 3;

  let inList = false;
  let listType = '';

  let inTable = false;
  let tableRows = [];

  let inBlockquote = false;
  let blockquoteContent = [];

  let inParagraph = false;
  let paragraphContent = [];

  function closeAllBlocks() {
    if (inCodeBlock) {
      const codeText = codeLines.join('\n');
      const escapedCode = escapeHtml(codeText);
      const displayLang = escapeHtml(codeLang || 'code');
      html += `<div class="code-card">
  <div class="code-card-header">
    <span class="code-lang">${displayLang}</span>
    <button class="copy-code-btn">
      <svg class="copy-icon" viewBox="0 0 24 24" width="14" height="14"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
      <span>Copy</span>
    </button>
  </div>
  <pre><code class="language-${displayLang}">${escapedCode}</code></pre>
</div>\n`;
      inCodeBlock = false;
      codeLines = [];
      codeLang = '';
      codeFenceChar = '`';
      codeFenceLen = 3;
    }

    if (inList) {
      html += `</${listType}>\n`;
      inList = false;
      listType = '';
    }

    if (inTable) {
      html += renderTable(tableRows, mathBlockPlaceholders, referenceDefs);
      inTable = false;
      tableRows = [];
    }

    if (inBlockquote) {
      html += `<blockquote>${blockquoteContent.map((l) => parseInline(l)).join('<br>\n')}</blockquote>\n`;
      inBlockquote = false;
      blockquoteContent = [];
    }

    if (inParagraph) {
      html += `<p>${paragraphContent.map((l) => parseInline(l)).join('<br>\n')}</p>\n`;
      inParagraph = false;
      paragraphContent = [];
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!inCodeBlock && trimmed === thinkOpenSentinel) {
      closeAllBlocks();
      html += `<details class="thinking-block"><summary class="thinking-summary"><svg class="thinking-icon" viewBox="0 0 24 24" width="14" height="14"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 14.5h-2v-2h2zm0-4h-2V7h2z"/></svg> Thinking Process</summary><div class="thinking-content">\n`;
      continue;
    }

    if (!inCodeBlock && trimmed === thinkCloseSentinel) {
      closeAllBlocks();
      html += `</div>\n</details>\n`;
      continue;
    }

    if (!inCodeBlock && mathBlockPlaceholders.has(trimmed)) {
      closeAllBlocks();
      html += `<p>${mathBlockPlaceholders.get(trimmed)}</p>\n`;
      continue;
    }

    if (inCodeBlock) {
      const closeRe =
        codeFenceChar === '~'
          ? new RegExp(`^~{${codeFenceLen},}\\s*$`)
          : new RegExp(`^\`{${codeFenceLen},}\\s*$`);
      if (closeRe.test(trimmed)) {
        closeAllBlocks();
      } else {
        codeLines.push(line);
      }
      continue;
    }

    const fenceOpenMatch = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
    if (fenceOpenMatch) {
      const fChar = fenceOpenMatch[1][0];
      const fInfo = fenceOpenMatch[2] || '';
      if (fChar !== '`' || !fInfo.includes('`')) {
        closeAllBlocks();
        inCodeBlock = true;
        codeFenceChar = fChar;
        codeFenceLen = fenceOpenMatch[1].length;
        codeLang = fInfo.trim().split(/\s+/)[0]?.toLowerCase() || '';
        continue;
      }
    }

    if (trimmed === '') {
      closeAllBlocks();
      continue;
    }

    if (line.startsWith('>')) {
      if (!inBlockquote) {
        closeAllBlocks();
        inBlockquote = true;
      }
      const content = line.substring(1).replace(/^\s/, '');
      blockquoteContent.push(content);
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      closeAllBlocks();
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      html += `<h${level}>${parseInline(text)}</h${level}>\n`;
      continue;
    }

    if (trimmed === '* * *' || trimmed === '***' || trimmed === '---' || trimmed === '___') {
      closeAllBlocks();
      html += `<hr>\n`;
      continue;
    }

    if (
      (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 1) ||
      (inTable && trimmed.startsWith('|') && trimmed.indexOf('|', 1) !== -1)
    ) {
      if (!inTable) {
        closeAllBlocks();
        inTable = true;
      }
      tableRows.push(line);
      continue;
    } else if (inTable) {
      closeAllBlocks();
    }

    const ulMatch = line.match(/^\s{0,4}([*\-+])\s+(.*)$/);
    const olMatch = line.match(/^\s{0,4}(\d+)\.\s+(.*)$/);

    if (ulMatch) {
      let itemContent = ulMatch[2];
      let isTask = false;
      let isChecked = false;

      const taskMatch = itemContent.match(/^\[([ xX])\]\s+(.*)$/);
      if (taskMatch) {
        isTask = true;
        isChecked = taskMatch[1].toLowerCase() === 'x';
        itemContent = taskMatch[2];
      }

      if (inList && listType !== 'ul') {
        closeAllBlocks();
      }
      if (!inList) {
        closeAllBlocks();
        inList = true;
        listType = 'ul';
        html += `<ul${isTask ? ' class="task-list"' : ''}>\n`;
      }
      if (isTask) {
        html += `<li class="task-list-item"><input type="checkbox" class="task-checkbox" disabled${isChecked ? ' checked' : ''}><span>${parseInline(itemContent)}</span></li>\n`;
      } else {
        html += `<li>${parseInline(itemContent)}</li>\n`;
      }
      continue;
    }

    if (olMatch) {
      if (inList && listType !== 'ol') {
        closeAllBlocks();
      }
      if (!inList) {
        closeAllBlocks();
        inList = true;
        listType = 'ol';
        html += `<ol>\n`;
      }
      html += `<li>${parseInline(olMatch[2])}</li>\n`;
      continue;
    }

    if (inList || inBlockquote || inTable) {
      closeAllBlocks();
    }

    if (!inParagraph) {
      inParagraph = true;
    }
    paragraphContent.push(trimmed);
  }

  closeAllBlocks();

  return html;
}


export class HtmlFormatter extends ExportFormatter {
  format(conversation, options = {}) {
    return formatHtmlDocument(conversation, options, OFFLINE_ASSETS);
  }
  getFileExtension() {
    return 'html';
  }
  getMimeType() {
    return 'text/html';
  }
}
