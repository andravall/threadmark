import {
  ExportFormatter,
  getMessageNumbers,
  getTocItems,
  isArticleConversation,
  shouldIncludeAttribution,
  shouldIncludeTimestamps,
  formatMessageTimestamp,
  getOmittedAttachmentsSuffix,
} from './base.js';
import { markdownToHtml, escapeHtml } from './html.js';
import { fetchUrlAsDataUri } from '../utils/image-inliner.js';
import { sanitizeHtml } from '../utils/sanitizer.js';

let cachedHtml2CanvasPromise = null;
let cachedKatexAutoRenderPromise = null;

function loadHtml2CanvasLazy() {
  if (!cachedHtml2CanvasPromise) {
    cachedHtml2CanvasPromise = import('html2canvas')
      .then((m) => m.default || m)
      .catch((err) => {
        cachedHtml2CanvasPromise = null;
        throw err;
      });
  }
  return cachedHtml2CanvasPromise;
}

function loadKatexAutoRenderLazy() {
  if (!cachedKatexAutoRenderPromise) {
    cachedKatexAutoRenderPromise = import('katex/dist/contrib/auto-render.mjs')
      .then((m) => m.default || m)
      .catch((err) => {
        cachedKatexAutoRenderPromise = null;
        throw err;
      });
  }
  return cachedKatexAutoRenderPromise;
}

function hasMathMarkup(container) {
  const txt = container?.textContent || '';
  return (
    txt.includes('$') ||
    txt.includes('\\(') ||
    txt.includes('\\[') ||
    Boolean(container?.querySelector?.('.math, .katex'))
  );
}

export const THEME_PALETTES = {
  'modern-light': {
    isDark: false,
    bg: '#f8fafc',
    textColor: '#0f172a',
    subtitleColor: '#475569',
    borderColor: '#e2e8f0',
    userBg: '#e2e8f0',
    userBorder: '#cbd5e1',
    assistantBg: '#ffffff',
    assistantBorder: '#e2e8f0',
    inlineCodeBg: '#e2e8f0',
    inlineCodeText: '#0f172a',
    codeBg: '#0f172a',
    codeText: '#f8fafc',
    codeHeaderBg: '#1e293b',
    tableHeaderBg: '#f1f5f9',
    tableBorder: '#cbd5e1',
    thinkingBg: 'rgba(79, 70, 229, 0.04)',
    thinkingText: '#475569',
    accent: '#4f46e5',
    accentLight: '#e0e7ff',
    badgeBg: '#e0e7ff',
    badgeColor: '#4f46e5',
  },
  'modern-dark': {
    isDark: true,
    bg: '#0f172a',
    textColor: '#f8fafc',
    subtitleColor: '#94a3b8',
    borderColor: '#1e293b',
    userBg: '#1e293b',
    userBorder: '#334155',
    assistantBg: '#0f172a',
    assistantBorder: '#1e293b',
    inlineCodeBg: '#1e293b',
    inlineCodeText: '#f8fafc',
    codeBg: '#020617',
    codeText: '#f8fafc',
    codeHeaderBg: '#0f172a',
    tableHeaderBg: '#1e293b',
    tableBorder: '#334155',
    thinkingBg: 'rgba(99, 102, 241, 0.12)',
    thinkingText: '#cbd5e1',
    accent: '#6366f1',
    accentLight: '#312e81',
    badgeBg: 'rgba(99, 102, 241, 0.2)',
    badgeColor: '#818cf8',
  },
  'github-light': {
    isDark: false,
    bg: '#ffffff',
    textColor: '#1f2328',
    subtitleColor: '#656d76',
    borderColor: '#d0d7de',
    userBg: '#f6f8fa',
    userBorder: '#d0d7de',
    assistantBg: '#ffffff',
    assistantBorder: '#d0d7de',
    inlineCodeBg: '#eff1f3',
    inlineCodeText: '#1f2328',
    codeBg: '#f6f8fa',
    codeText: '#1f2328',
    codeHeaderBg: '#eaeef2',
    tableHeaderBg: '#f6f8fa',
    tableBorder: '#d0d7de',
    thinkingBg: 'rgba(9, 105, 218, 0.05)',
    thinkingText: '#656d76',
    accent: '#0969da',
    accentLight: '#ddf4ff',
    badgeBg: '#ddf4ff',
    badgeColor: '#0969da',
  },
  'github-dark': {
    isDark: true,
    bg: '#0d1117',
    textColor: '#e6edf3',
    subtitleColor: '#8d96a0',
    borderColor: '#30363d',
    userBg: '#21262d',
    userBorder: '#30363d',
    assistantBg: '#161b22',
    assistantBorder: '#30363d',
    inlineCodeBg: '#21262d',
    inlineCodeText: '#e6edf3',
    codeBg: '#161b22',
    codeText: '#e6edf3',
    codeHeaderBg: '#21262d',
    tableHeaderBg: '#21262d',
    tableBorder: '#30363d',
    thinkingBg: 'rgba(47, 129, 247, 0.12)',
    thinkingText: '#8d96a0',
    accent: '#2f81f7',
    accentLight: '#101d2e',
    badgeBg: 'rgba(47, 129, 247, 0.15)',
    badgeColor: '#58a6ff',
  },
  nord: {
    isDark: true,
    bg: '#2e3440',
    textColor: '#eceff4',
    subtitleColor: '#d8dee9',
    borderColor: '#4c566a',
    userBg: '#434c5e',
    userBorder: '#4c566a',
    assistantBg: '#3b4252',
    assistantBorder: '#4c566a',
    inlineCodeBg: '#3b4252',
    inlineCodeText: '#eceff4',
    codeBg: '#242933',
    codeText: '#eceff4',
    codeHeaderBg: '#2e3440',
    tableHeaderBg: '#434c5e',
    tableBorder: '#4c566a',
    thinkingBg: 'rgba(136, 192, 208, 0.12)',
    thinkingText: '#d8dee9',
    accent: '#88c0d0',
    accentLight: '#3b4252',
    badgeBg: 'rgba(136, 192, 208, 0.2)',
    badgeColor: '#88c0d0',
  },
  dracula: {
    isDark: true,
    bg: '#282a36',
    textColor: '#f8f8f2',
    subtitleColor: '#9aa5ce',
    borderColor: '#44475a',
    userBg: '#44475a',
    userBorder: '#6272a4',
    assistantBg: '#343746',
    assistantBorder: '#44475a',
    inlineCodeBg: '#44475a',
    inlineCodeText: '#f8f8f2',
    codeBg: '#1e1f29',
    codeText: '#f8f8f2',
    codeHeaderBg: '#282a36',
    tableHeaderBg: '#44475a',
    tableBorder: '#6272a4',
    thinkingBg: 'rgba(189, 147, 249, 0.12)',
    thinkingText: '#f8f8f2',
    accent: '#bd93f9',
    accentLight: '#3b2d54',
    badgeBg: 'rgba(189, 147, 249, 0.2)',
    badgeColor: '#bd93f9',
  },
  'solarized-light': {
    isDark: false,
    bg: '#fdf6e3',
    textColor: '#657b83',
    subtitleColor: '#586e75',
    borderColor: '#d3cbb7',
    userBg: '#eee8d5',
    userBorder: '#d3cbb7',
    assistantBg: '#fdf6e3',
    assistantBorder: '#d3cbb7',
    inlineCodeBg: '#eee8d5',
    inlineCodeText: '#3b4b52',
    codeBg: '#eee8d5',
    codeText: '#3b4b52',
    codeHeaderBg: '#e4ddc7',
    tableHeaderBg: '#eee8d5',
    tableBorder: '#d3cbb7',
    thinkingBg: 'rgba(38, 139, 210, 0.08)',
    thinkingText: '#586e75',
    accent: '#268bd2',
    accentLight: '#e0f2fe',
    badgeBg: '#e0f2fe',
    badgeColor: '#268bd2',
  },
  'solarized-dark': {
    isDark: true,
    bg: '#002b36',
    textColor: '#a3b8ba',
    subtitleColor: '#839496',
    borderColor: '#095264',
    userBg: '#073642',
    userBorder: '#095264',
    assistantBg: '#002b36',
    assistantBorder: '#095264',
    inlineCodeBg: '#073642',
    inlineCodeText: '#93a1a1',
    codeBg: '#073642',
    codeText: '#93a1a1',
    codeHeaderBg: '#002b36',
    tableHeaderBg: '#073642',
    tableBorder: '#095264',
    thinkingBg: 'rgba(42, 183, 202, 0.12)',
    thinkingText: '#839496',
    accent: '#2ab7ca',
    accentLight: '#0d3b46',
    badgeBg: 'rgba(42, 183, 202, 0.2)',
    badgeColor: '#2ab7ca',
  },
  catppuccin: {
    isDark: true,
    bg: '#1e1e2e',
    textColor: '#cdd6f4',
    subtitleColor: '#a6adc8',
    borderColor: '#313244',
    userBg: '#313244',
    userBorder: '#45475a',
    assistantBg: '#1e1e2e',
    assistantBorder: '#313244',
    inlineCodeBg: '#313244',
    inlineCodeText: '#cdd6f4',
    codeBg: '#181825',
    codeText: '#cdd6f4',
    codeHeaderBg: '#1e1e2e',
    tableHeaderBg: '#252538',
    tableBorder: '#313244',
    thinkingBg: 'rgba(180, 190, 254, 0.12)',
    thinkingText: '#a6adc8',
    accent: '#b4befe',
    accentLight: '#313244',
    badgeBg: 'rgba(180, 190, 254, 0.2)',
    badgeColor: '#b4befe',
  },
  monokai: {
    isDark: true,
    bg: '#272822',
    textColor: '#f8f8f2',
    subtitleColor: '#a6a28c',
    borderColor: '#49483e',
    userBg: '#3e3d32',
    userBorder: '#49483e',
    assistantBg: '#272822',
    assistantBorder: '#49483e',
    inlineCodeBg: '#3e3d32',
    inlineCodeText: '#f8f8f2',
    codeBg: '#1e1f1c',
    codeText: '#f8f8f2',
    codeHeaderBg: '#272822',
    tableHeaderBg: '#34352f',
    tableBorder: '#49483e',
    thinkingBg: 'rgba(166, 226, 46, 0.12)',
    thinkingText: '#a6a28c',
    accent: '#a6e22e',
    accentLight: '#3e3d32',
    badgeBg: 'rgba(166, 226, 46, 0.2)',
    badgeColor: '#a6e22e',
  },
  synthwave: {
    isDark: true,
    bg: '#262335',
    textColor: '#f8f8f2',
    subtitleColor: '#848bbd',
    borderColor: '#493b67',
    userBg: '#44356a',
    userBorder: '#614d85',
    assistantBg: '#262335',
    assistantBorder: '#493b67',
    inlineCodeBg: '#44356a',
    inlineCodeText: '#36f9f6',
    codeBg: '#1e1a2b',
    codeText: '#36f9f6',
    codeHeaderBg: '#262335',
    tableHeaderBg: '#34294f',
    tableBorder: '#493b67',
    thinkingBg: 'rgba(255, 126, 219, 0.12)',
    thinkingText: '#848bbd',
    accent: '#ff7edb',
    accentLight: '#44356a',
    badgeBg: 'rgba(255, 126, 219, 0.2)',
    badgeColor: '#ff7edb',
  },
  gruvbox: {
    isDark: true,
    bg: '#282828',
    textColor: '#ebdbb2',
    subtitleColor: '#a89984',
    borderColor: '#504945',
    userBg: '#504945',
    userBorder: '#665c54',
    assistantBg: '#282828',
    assistantBorder: '#504945',
    inlineCodeBg: '#3c3836',
    inlineCodeText: '#ebdbb2',
    codeBg: '#1d2021',
    codeText: '#ebdbb2',
    codeHeaderBg: '#282828',
    tableHeaderBg: '#3c3836',
    tableBorder: '#504945',
    thinkingBg: 'rgba(254, 128, 25, 0.12)',
    thinkingText: '#a89984',
    accent: '#fe8019',
    accentLight: '#504945',
    badgeBg: 'rgba(254, 128, 25, 0.2)',
    badgeColor: '#fe8019',
  },
};

export class ImageFormatter extends ExportFormatter {
  getFileExtension() {
    return 'png';
  }

  getMimeType() {
    return 'image/png';
  }

  /**
   * Resolves options to a concrete theme palette.
   * @param {Object} [options]
   * @returns {Object}
   */
  resolveThemePalette(options = {}) {
    let themeKey = options.theme;

    // Direct isDark boolean fallback if theme is omitted
    if (!themeKey) {
      if (options.isDark === true) {
        return THEME_PALETTES['modern-dark'];
      }
      if (options.isDark === false) {
        return THEME_PALETTES['modern-light'];
      }
    }

    if (!themeKey || themeKey === 'system') {
      const isSystemDark =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      themeKey = isSystemDark ? 'modern-dark' : 'modern-light';
    } else if (themeKey === 'dark') {
      themeKey = 'modern-dark';
    } else if (themeKey === 'light') {
      themeKey = 'modern-light';
    }

    return (
      THEME_PALETTES[themeKey] ||
      (options.isDark ? THEME_PALETTES['modern-dark'] : THEME_PALETTES['modern-light'])
    );
  }

  /**
   * Generates a styled HTML container for the conversation
   * @param {Object} conversation
   * @param {Object} [options]
   * @returns {HTMLElement}
   */
  createScreenshotContainer(conversation, options = {}) {
    const palette = this.resolveThemePalette(options);
    const { title, messages } = conversation;
    const messageNumbers =
      Array.isArray(options?._messageNumbers) &&
      options._messageNumbers.length === (messages || []).length
        ? options._messageNumbers
        : getMessageNumbers(messages, options?.messageNumbering);
    const now = new Date();
    const formattedDate = `${now.getMonth() + 1}/${now.getDate()}/${now.getFullYear()} ${now.toLocaleTimeString('en-US', { hour12: false })}`;
    const platform = conversation.metadata?.Source || 'AI';
    const model = conversation.metadata?.Model || '';
    const partInfo = options?._partInfo;
    const isFirstPart = options?._isFirstPart !== false;
    const isLastPart = options?._isLastPart !== false;

    const container = document.createElement('div');
    container.className = 'ai-exporter-png-container';
    container.setAttribute('dir', 'ltr');
    container.style.cssText = `
      position: absolute;
      left: -9999px;
      top: 0;
      width: 820px;
      padding: 44px;
      box-sizing: border-box;
      background-color: ${palette.bg};
      color: ${palette.textColor};
      font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
      line-height: 1.65;
    `;

    const includeTimestamps = shouldIncludeTimestamps(options);
    const isArticle = isArticleConversation(conversation);
    const tocItems = Array.isArray(options?._tocItems)
      ? options._tocItems
      : isFirstPart && options?.includeToc && !isArticle && (messages || []).length > 0
        ? getTocItems(messages, {
            messageNumbering: options?.messageNumbering,
            includeTimestamps,
            platform,
          })
        : [];
    const tocListStyle =
      messageNumbers[0] !== null
        ? 'margin: 0; padding-left: 0; list-style: none; font-size: 12px;'
        : 'margin: 0; padding-left: 20px; font-size: 12px;';
    const tocHtml =
      tocItems.length > 0
        ? `<div style="border: 1px solid ${palette.borderColor}; border-radius: 12px; padding: 14px 18px; margin-bottom: 28px; background-color: ${palette.assistantBg};">
          <div style="font-size: 14px; font-weight: 700; color: ${palette.textColor}; margin-bottom: 8px;">📑 Table of Contents</div>
          <ol style="${tocListStyle} color: ${palette.subtitleColor};">
            ${tocItems
              .map((item) => {
                const numberPrefix = item.number !== null ? `[${item.number}] ` : '';
                const dateSuffix = item.timestamp ? ` • ${escapeHtml(item.timestamp)}` : '';
                return `<li style="margin: 3px 0;"><strong>${escapeHtml(numberPrefix + item.label)}:</strong> ${escapeHtml(item.snippet)}${dateSuffix}</li>`;
              })
              .join('\n')}
          </ol>
        </div>`
        : '';

    const formattedMessages = (messages || [])
      .map((msg, idx) => {
        const isUser = msg.role === 'User';
        const roleName = isUser
          ? 'User'
          : msg.role && msg.role !== 'Assistant'
            ? msg.role
            : platform;
        const msgNumber = messageNumbers[idx];
        const displayName =
          (msgNumber !== null ? `${roleName} [${msgNumber}]` : roleName) +
          getOmittedAttachmentsSuffix(msg);
        const avatarBg = isUser ? palette.accent : '#0284c7';
        const avatarText = isUser ? 'U' : roleName[0] || 'A';
        const timestamp = shouldIncludeTimestamps(options)
          ? formatMessageTimestamp(msg?.timestamp)
          : null;
        const dateSuffix = timestamp ? ` • ${escapeHtml(timestamp)}` : '';
        const htmlContent = sanitizeHtml(markdownToHtml(msg.content));

        return `
          <div class="ai-exporter-png-message" style="margin-bottom: 24px; display: flex; flex-direction: column; align-items: ${isUser ? 'flex-end' : 'flex-start'};">
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
              <div style="width: 24px; height: 24px; border-radius: 50%; background-color: ${avatarBg}; color: #ffffff; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700;">
                ${escapeHtml(avatarText)}
              </div>
              <span style="font-size: 13px; font-weight: 600; color: ${palette.subtitleColor};">${escapeHtml(displayName)}${dateSuffix}</span>
            </div>
            <div dir="auto" style="max-width: 90%; background-color: ${isUser ? palette.userBg : palette.assistantBg}; border: 1px solid ${isUser ? palette.userBorder : palette.assistantBorder}; border-radius: 12px; padding: 16px 20px; font-size: 14px; color: ${palette.textColor}; word-break: break-word;">
              ${htmlContent}
            </div>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `
      <style>
        .ai-exporter-png-container .copy-code-btn,
        .ai-exporter-png-container .copy-msg-btn { display: none !important; }
        .ai-exporter-png-container .katex-mathml { position: absolute; clip: rect(1px, 1px, 1px, 1px); padding: 0; border: 0; height: 1px; width: 1px; overflow: hidden; }
        .ai-exporter-png-container .code-card { margin: 14px 0; border-radius: 10px; overflow: hidden; background: ${palette.codeBg}; color: ${palette.codeText}; border: 1px solid ${palette.borderColor}; }
        .ai-exporter-png-container .code-card-header { background: ${palette.codeHeaderBg}; color: ${palette.subtitleColor}; padding: 8px 14px; font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; display: flex; justify-content: space-between; align-items: center; }
        .ai-exporter-png-container .code-lang { text-transform: lowercase; font-weight: 600; }
        .ai-exporter-png-container pre { background: ${palette.codeBg}; color: ${palette.codeText}; padding: 14px 16px; margin: 0; border-radius: 0; white-space: pre-wrap; word-break: break-word; overflow-x: hidden; font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 13px; }
        .ai-exporter-png-container code { background: ${palette.inlineCodeBg}; color: ${palette.inlineCodeText}; padding: 2px 6px; border-radius: 4px; font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 13px; }
        .ai-exporter-png-container pre code { background: none; color: inherit; padding: 0; white-space: pre-wrap; word-break: break-word; }
        .ai-exporter-png-container table { border-collapse: collapse; width: 100%; table-layout: fixed; word-break: break-word; margin: 12px 0; }
        .ai-exporter-png-container th, .ai-exporter-png-container td { border: 1px solid ${palette.tableBorder}; padding: 8px 12px; text-align: left; }
        .ai-exporter-png-container th { background: ${palette.tableHeaderBg}; font-weight: 600; }
        .ai-exporter-png-container img { max-width: min(100%, 680px); max-height: 680px; width: auto; height: auto; border-radius: 12px; border: 1px solid ${palette.borderColor}; box-shadow: 0 8px 20px -10px rgba(15, 23, 42, 0.2); display: block; margin: 10px 0; }
        .ai-exporter-png-container blockquote { border-left: 4px solid ${palette.accent}; background: rgba(99, 102, 241, 0.06); margin: 12px 0; padding: 10px 14px; border-radius: 0 8px 8px 0; color: ${palette.subtitleColor}; }
        .ai-exporter-png-container hr { border: 0; border-top: 1px solid ${palette.borderColor}; margin: 24px 0; }
        .ai-exporter-png-container .thinking-block { margin: 12px 0; border: 1px solid ${palette.borderColor}; border-left: 4px solid ${palette.accent}; border-radius: 8px; background: ${palette.thinkingBg}; overflow: hidden; }
        .ai-exporter-png-container .thinking-summary { padding: 8px 12px; font-weight: 600; font-size: 13px; color: ${palette.accent}; display: flex; align-items: center; gap: 6px; }
        .ai-exporter-png-container .thinking-content { padding: 10px 14px; border-top: 1px solid ${palette.borderColor}; font-size: 13px; color: ${palette.thinkingText}; }
        .ai-exporter-png-container ul.task-list { list-style: none; padding-left: 0; }
        .ai-exporter-png-container .task-list-item { list-style: none; display: flex; align-items: baseline; gap: 6px; margin: 4px 0; }
        .ai-exporter-png-container .task-checkbox { accent-color: ${palette.accent}; width: 14px; height: 14px; margin: 0; }
      </style>

      <!-- Header -->
      <div style="border-bottom: 2px solid ${palette.borderColor}; padding-bottom: 20px; margin-bottom: 30px; display: flex; justify-content: space-between; align-items: flex-start;">
        <div>
          <div style="display: flex; gap: 6px; align-items: center; margin-bottom: 8px;">
            <span style="display: inline-block; background-color: ${palette.badgeBg}; color: ${palette.badgeColor}; font-size: 11px; font-weight: 700; text-transform: uppercase; padding: 4px 10px; border-radius: 9999px;">
              ${escapeHtml(platform)}
            </span>
            ${model ? `<span style="display: inline-block; background-color: ${palette.userBg}; color: ${palette.subtitleColor}; font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 9999px;">Model: ${escapeHtml(model)}</span>` : ''}
            ${partInfo ? `<span style="display: inline-block; background-color: ${palette.userBg}; color: ${palette.subtitleColor}; font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 9999px;">Part ${partInfo.part} of ${partInfo.total}</span>` : ''}
          </div>
          <h1 style="margin: 0; font-size: 22px; font-weight: 700; color: ${palette.textColor}; line-height: 1.3;">
            ${escapeHtml(title || 'AI Conversation')}
          </h1>
        </div>
        <div style="font-size: 12px; color: ${palette.subtitleColor}; text-align: right; white-space: nowrap; margin-left: 16px;">
          <div>${escapeHtml(formattedDate)}</div>
          ${shouldIncludeAttribution(options) ? `<div style="margin-top: 2px; color: ${palette.subtitleColor};">Threadmark</div>` : ''}
        </div>
      </div>

      <!-- Messages Body -->
      <div>
        ${tocHtml}
        ${formattedMessages}
      </div>

      ${
        isLastPart && shouldIncludeAttribution(options)
          ? `
      <!-- Footer Watermark -->
      <div style="margin-top: 40px; border-top: 1px solid ${palette.borderColor}; padding-top: 16px; text-align: center; font-size: 12px; color: ${palette.subtitleColor};">
        Exported with <strong>Threadmark</strong>
      </div>`
          : ''
      }
    `;

    if (options?.includeImages === false) {
      container.querySelectorAll('img').forEach((img) => img.remove());
    }

    return container;
  }

  /**
   * Pre-loads image sources inside the container so html2canvas captures them cleanly
   * and converts cross-origin images to Data URLs to prevent canvas tainting ("The operation is insecure").
   */
  async preloadImages(container, options = {}) {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    if (options.includeImages === false) {
      container.querySelectorAll('img').forEach((img) => img.remove());
      return;
    }
    const images = Array.from(container.querySelectorAll('img'));
    if (images.length === 0) return;

    const palette = options.palette || this.resolveThemePalette(options);
    const urlCache = options._imageCache instanceof Map ? options._imageCache : null;

    const waitForRasterizedImg = async (img) => {
      if (typeof img.complete === 'boolean') {
        if (!img.complete) {
          const loaded = await new Promise((resolve) => {
            const timer = setTimeout(() => resolve(false), 3500);
            const done = (ok) => {
              clearTimeout(timer);
              img.removeEventListener?.('load', onLoad);
              img.removeEventListener?.('error', onErr);
              resolve(ok);
            };
            const onLoad = () => done(true);
            const onErr = () => done(false);
            if (typeof img.addEventListener === 'function') {
              img.addEventListener('load', onLoad, { once: true });
              img.addEventListener('error', onErr, { once: true });
            } else {
              img.onload = onLoad;
              img.onerror = onErr;
            }
          });
          if (!loaded) return false;
        }
        if (typeof img.naturalWidth === 'number' && img.naturalWidth === 0) {
          return false;
        }
      }
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => {});
      }
      return true;
    };

    const renderUnavailableNotice = (img) => {
      const altText = (img.getAttribute('alt') || 'Image unavailable').trim() || 'Image unavailable';
      const doc = img.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (!doc) return;
      const notice = doc.createElement('div');
      notice.className = 'tm-img-unavailable ai-exporter-img-placeholder';
      notice.style.cssText =
        `display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 10px; border: 1px dashed ${palette.borderColor}; background: ${palette.inlineCodeBg}; color: ${palette.subtitleColor}; font-size: 12.5px; line-height: 1.4; margin: 8px 0;`;
      const badge = doc.createElement('span');
      badge.textContent = 'IMG';
      badge.style.cssText =
        `padding: 2px 6px; border-radius: 5px; font-weight: 700; font-size: 10px; letter-spacing: 0.06em; background: ${palette.badgeBg}; color: ${palette.badgeColor}; flex-shrink: 0;`;
      const text = doc.createElement('span');
      text.textContent = `${altText} — image unavailable offline`;
      notice.appendChild(badge);
      notice.appendChild(text);
      img.replaceWith(notice);
    };

    const processImage = async (img) => {
      const src = (img.getAttribute('src') || '').trim();
      if (!src) return;

      if (src.startsWith('data:')) {
        const ok = await waitForRasterizedImg(img);
        if (!ok) renderUnavailableNotice(img);
        return;
      }

      if (urlCache && urlCache.has(src)) {
        const cachedUri = urlCache.get(src);
        if (!cachedUri) {
          renderUnavailableNotice(img);
          return;
        }
        img.setAttribute('src', cachedUri);
        const ok = await waitForRasterizedImg(img);
        if (!ok) renderUnavailableNotice(img);
        return;
      }

      // 1. Direct fetch + extension background proxy fallback (THREADMARK_FETCH_IMAGE)
      try {
        const dataUri = await fetchUrlAsDataUri(src, 8000);
        if (dataUri && dataUri.startsWith('data:')) {
          img.setAttribute('src', dataUri);
          const ok = await waitForRasterizedImg(img);
          if (ok) {
            urlCache?.set(src, dataUri);
            return;
          }
        }
      } catch {
        // Fall through to crossOrigin Image canvas fallback
      }

      // 2. Try using Image element with crossOrigin = 'anonymous' and offscreen canvas
      try {
        if (typeof Image !== 'undefined' && typeof document !== 'undefined') {
          const safeDataUrl = await new Promise((resolve, reject) => {
            const tempImg = new Image();
            tempImg.crossOrigin = 'anonymous';
            const timer = setTimeout(() => reject(new Error('Image load timeout')), 3000);
            tempImg.onload = () => {
              clearTimeout(timer);
              try {
                const c = document.createElement('canvas');
                c.width = tempImg.naturalWidth || tempImg.width || 100;
                c.height = tempImg.naturalHeight || tempImg.height || 100;
                const ctx = c.getContext('2d');
                ctx.drawImage(tempImg, 0, 0);
                resolve(c.toDataURL('image/png'));
              } catch (err) {
                reject(err);
              }
            };
            tempImg.onerror = () => {
              clearTimeout(timer);
              reject(new Error('Image load error'));
            };
            tempImg.src = src;
          });
          img.setAttribute('src', safeDataUrl);
          const ok = await waitForRasterizedImg(img);
          if (ok) {
            urlCache?.set(src, safeDataUrl);
            return;
          }
        }
      } catch {
        // Canvas drawing failed or crossOrigin was blocked by browser
      }

      // 3. Fallback: Styled unavailable image notice (prevents tainting canvas)
      urlCache?.set(src, null);
      renderUnavailableNotice(img);
    };

    await Promise.all(images.map((img) => processImage(img)));
  }

  /**
   * Calculates a safe scale factor to prevent CanvasRenderingContext2D dimension/memory limit errors
   * ("Canvas exceeds max size" in Firefox/Chrome).
   * @param {HTMLElement} container
   * @param {number} requestedScale
   * @returns {number}
   */
  calculateSafeScale(container, requestedScale = 2) {
    const containerHeight = Math.max(
      container.offsetHeight || 0,
      container.scrollHeight || 0,
      container.clientHeight || 0,
      100,
    );
    const containerWidth = Math.max(
      container.offsetWidth || 0,
      container.scrollWidth || 0,
      container.clientWidth || 0,
      800,
    );

    // Stay strictly below Chrome/Firefox 16,384px hard canvas limit even after fractional rounding
    const MAX_SAFE_DIMENSION = 16380;
    const MAX_SAFE_AREA = 16380 * 8190;

    const maxScaleByWidth = MAX_SAFE_DIMENSION / containerWidth;
    const maxScaleByHeight = MAX_SAFE_DIMENSION / containerHeight;
    const maxScaleByArea = Math.sqrt(MAX_SAFE_AREA / (containerWidth * containerHeight));

    let safeScale = Math.min(requestedScale, maxScaleByWidth, maxScaleByHeight, maxScaleByArea);
    safeScale = Math.max(0.2, Math.min(safeScale, requestedScale));
    return Math.floor(safeScale * 100) / 100;
  }

  /**
   * Ensures KaTeX stylesheet is attached to the container's document head so rendered formulas align properly.
   * @param {Document|null} doc
   */
  ensureKatexStyles(doc) {
    if (!doc?.head || doc.compatMode !== 'CSS1Compat') return null;
    if (doc.querySelector('link[href*="katex"], style[data-tm-katex]')) return null;
    if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
      const link = doc.createElement('link');
      link.rel = 'stylesheet';
      link.setAttribute('data-tm-katex', '1');
      link.href = chrome.runtime.getURL('content/lib/katex/katex.min.css');
      doc.head.appendChild(link);
      return link;
    }
    return null;
  }

  /**
   * Preloads images, waits for in-document <img> load events, and renders KaTeX math
   * so layout measurements reflect final rendered heights.
   * @param {HTMLElement} container
   * @param {Object} [options]
   */
  async prepareContainer(container, options = {}) {
    await this.preloadImages(container, options);

    const imgs = Array.from(container.querySelectorAll('img'));
    if (imgs.length > 0) {
      await Promise.all(
        imgs.map((img) => {
          if (img.complete || typeof img.addEventListener !== 'function') {
            return Promise.resolve();
          }
          return new Promise((resolve) => {
            const timer = setTimeout(resolve, 2500);
            const done = () => {
              clearTimeout(timer);
              resolve();
            };
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
          });
        }),
      );
    }

    // KaTeX checks the current document as soon as it loads. Wait until PNG
    // export and preserve the TeX source when either document uses quirks mode.
    if (
      globalThis.document?.compatMode !== 'CSS1Compat' ||
      container.ownerDocument?.compatMode !== 'CSS1Compat'
    ) {
      return;
    }

    if (!hasMathMarkup(container)) {
      return;
    }

    const injectedKatexLink = this.ensureKatexStyles(container.ownerDocument);
    if (injectedKatexLink && Array.isArray(options?._injectedLinks)) {
      options._injectedLinks.push(injectedKatexLink);
    }

    try {
      const renderMathInElement = await loadKatexAutoRenderLazy();
      if (typeof renderMathInElement === 'function') {
        renderMathInElement(container, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\[', right: '\\]', display: true },
            { left: '\\(', right: '\\)', display: false },
          ],
          ignoredClasses: ['katex', 'katex-error'],
          throwOnError: false,
        });
      }
    } catch (e) {
      console.debug('[ImageFormatter] KaTeX math rendering failed:', e);
    }
  }

  /**
   * Captures a DOM container element (such as from a preview iframe) to a PNG Blob
   * @param {HTMLElement} container
   * @param {Object} [options]
   * @returns {Promise<Blob>}
   */
  async captureElement(container, options = {}) {
    if (!options?._prepared) {
      await this.prepareContainer(container, options);
    }

    let html2canvasFn =
      (options && options.html2canvas) ||
      (typeof window !== 'undefined' && window.html2canvas) ||
      (typeof globalThis !== 'undefined' && globalThis.html2canvas) ||
      null;

    if (!html2canvasFn) {
      try {
        html2canvasFn = await loadHtml2CanvasLazy();
      } catch {
        html2canvasFn = null;
      }
    }

    if (typeof html2canvasFn !== 'function') {
      throw new Error('html2canvas library is not loaded');
    }

    const doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const win = (doc && doc.defaultView) || (typeof window !== 'undefined' ? window : null);

    let backgroundColor = options.backgroundColor;
    if (!backgroundColor && win && win.getComputedStyle) {
      const containerBg = win.getComputedStyle(container).backgroundColor;
      const bodyBg = doc && doc.body ? win.getComputedStyle(doc.body).backgroundColor : null;
      if (containerBg && containerBg !== 'rgba(0, 0, 0, 0)' && containerBg !== 'transparent') {
        backgroundColor = containerBg;
      } else if (bodyBg && bodyBg !== 'rgba(0, 0, 0, 0)' && bodyBg !== 'transparent') {
        backgroundColor = bodyBg;
      }
    }
    if (
      !backgroundColor ||
      backgroundColor === 'rgba(0, 0, 0, 0)' ||
      backgroundColor === 'transparent'
    ) {
      const palette = this.resolveThemePalette(options);
      backgroundColor = palette.bg;
    }

    const isHighQuality = options ? options.highQuality !== false : true;
    const requestedScale = isHighQuality ? 2 : 1;
    const safeScale = this.calculateSafeScale(container, requestedScale);

    const prevScrollX = win ? win.scrollX || 0 : 0;
    const prevScrollY = win ? win.scrollY || 0 : 0;
    if (win && typeof win.scrollTo === 'function') {
      try {
        win.scrollTo(0, 0);
      } catch {
        // Ignore scroll reset error
      }
    }

    try {
      const renderWithScale = async (scale) => {
        return await html2canvasFn(container, {
          backgroundColor,
          scale,
          useCORS: true,
          allowTaint: false,
          logging: false,
          imageTimeout: 3000,
          scrollX: 0,
          scrollY: 0,
          ignoreElements: (el) => {
            if (options.includeImages === false && el.tagName === 'IMG') {
              return true;
            }
            return (
              el.classList?.contains('copy-code-btn') ||
              el.classList?.contains('copy-msg-btn') ||
              el.classList?.contains('theme-switch-wrapper')
            );
          },
        });
      };

      let canvas;
      try {
        canvas = await renderWithScale(safeScale);
      } catch (err) {
        console.debug(`[ImageFormatter] Initial canvas render failed with scale ${safeScale}:`, err);
        if (safeScale > 1.0) {
          try {
            canvas = await renderWithScale(1.0);
          } catch (retryErr1) {
            console.debug(
              '[ImageFormatter] Retry at scale 1.0 failed, trying scale 0.5:',
              retryErr1,
            );
            canvas = await renderWithScale(0.5);
          }
        } else if (safeScale > 0.5) {
          console.debug('[ImageFormatter] Retrying with safe scale 0.5:', err);
          canvas = await renderWithScale(0.5);
        } else {
          throw err;
        }
      }

      return await new Promise((resolve, reject) => {
        try {
          canvas.toBlob((blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error('Failed to generate PNG blob from canvas'));
            }
          }, 'image/png');
        } catch (err) {
          reject(err);
        }
      });
    } finally {
      if (win && typeof win.scrollTo === 'function') {
        try {
          win.scrollTo(prevScrollX, prevScrollY);
        } catch {
          // Ignore scroll restore error
        }
      }
    }
  }

  /**
   * Returns the maximum crisp container height (in CSS px) that fits within browser canvas limits
   * at the requested scale.
   * @param {number} width
   * @param {number} requestedScale
   * @returns {number}
   */
  getMaxCrispHeight(width = 800, requestedScale = 2) {
    const safeWidth = Math.max(width || 800, 1);
    const scale = Math.max(requestedScale || 1, 1);
    const MAX_SAFE_DIMENSION = 16380;
    const MAX_SAFE_AREA = 16380 * 8190;
    return Math.floor(
      Math.min(MAX_SAFE_DIMENSION / scale, MAX_SAFE_AREA / (safeWidth * scale * scale)),
    );
  }

  /**
   * Groups messages into height-bounded chunks at message boundaries using rendered DOM heights.
   * @param {HTMLElement} container
   * @param {Array} messages
   * @param {number} maxCrispHeight
   * @returns {Array<{ startIndex: number, messages: Array }>}
   */
  partitionMessagesByHeight(container, messages, maxCrispHeight) {
    const msgList = messages || [];
    if (msgList.length <= 1) {
      return [{ startIndex: 0, messages: msgList }];
    }

    const msgElements = Array.from(container.querySelectorAll('.ai-exporter-png-message'));
    const totalHeight = Math.max(
      container.offsetHeight || 0,
      container.scrollHeight || 0,
      container.clientHeight || 0,
    );
    const measuredMsgHeights = msgElements.map((el) =>
      Math.max(el.offsetHeight || 0, el.scrollHeight || 0, el.clientHeight || 0, 120),
    );
    const sumMsgHeights = measuredMsgHeights.reduce((acc, h) => acc + h + 24, 0);
    const overhead = Math.max(totalHeight - sumMsgHeights, 260);
    const maxBodyHeight = Math.max(maxCrispHeight - overhead, 400);

    const chunks = [];
    let currentMessages = [];
    let currentStartIndex = 0;
    let currentHeight = 0;

    for (let i = 0; i < msgList.length; i++) {
      const msgHeight = (measuredMsgHeights[i] ?? 200) + 24;
      if (currentMessages.length > 0 && currentHeight + msgHeight > maxBodyHeight) {
        chunks.push({ startIndex: currentStartIndex, messages: currentMessages });
        currentMessages = [msgList[i]];
        currentStartIndex = i;
        currentHeight = msgHeight;
      } else {
        currentMessages.push(msgList[i]);
        currentHeight += msgHeight;
      }
    }

    if (currentMessages.length > 0) {
      chunks.push({ startIndex: currentStartIndex, messages: currentMessages });
    }

    return chunks;
  }

  /**
   * Formats the conversation into a PNG Blob (or a ZIP Blob of PNG parts for long chats)
   * @param {Object} conversation
   * @param {Object} [options]
   * @returns {Promise<Blob>}
   */
  async format(conversation, options = {}) {
    const imageCache = new Map();
    const injectedLinks = [];
    const container = this.createScreenshotContainer(conversation, options);
    document.body.appendChild(container);

    try {
      await this.prepareContainer(container, {
        ...options,
        _imageCache: imageCache,
        _injectedLinks: injectedLinks,
      });

      const requestedScale = options?.highQuality !== false ? 2 : 1;
      const safeScale = this.calculateSafeScale(container, requestedScale);
      const messages = conversation?.messages || [];
      const shouldSplit =
        options?.splitLongPng !== false && safeScale < requestedScale && messages.length > 1;

      if (shouldSplit) {
        const containerWidth = Math.max(
          container.offsetWidth || 0,
          container.scrollWidth || 0,
          container.clientWidth || 0,
          800,
        );
        const maxCrispHeight = this.getMaxCrispHeight(containerWidth, requestedScale);
        const chunks = this.partitionMessagesByHeight(container, messages, maxCrispHeight);

        if (chunks.length > 1) {
          if (container.parentNode) {
            container.parentNode.removeChild(container);
          }

          const allMessageNumbers = getMessageNumbers(messages, options?.messageNumbering);
          const fullTocItems =
            options?.includeToc && !isArticleConversation(conversation) && messages.length > 0
              ? getTocItems(messages, {
                  messageNumbering: options?.messageNumbering,
                  includeTimestamps: shouldIncludeTimestamps(options),
                  platform: conversation.metadata?.Source || 'AI',
                })
              : [];
          const zipEntries = [];
          const padLen = String(chunks.length).length;

          for (let i = 0; i < chunks.length; i++) {
            const chunk = chunks[i];
            const chunkNumbers = allMessageNumbers.slice(
              chunk.startIndex,
              chunk.startIndex + chunk.messages.length,
            );
            const chunkContainer = this.createScreenshotContainer(
              { ...conversation, messages: chunk.messages },
              {
                ...options,
                _messageNumbers: chunkNumbers,
                _tocItems: i === 0 ? fullTocItems : [],
                _partInfo: { part: i + 1, total: chunks.length },
                _isFirstPart: i === 0,
                _isLastPart: i === chunks.length - 1,
              },
            );
            document.body.appendChild(chunkContainer);
            try {
              const partBlob = await this.captureElement(chunkContainer, {
                ...options,
                _imageCache: imageCache,
              });
              const partName = `part-${String(i + 1).padStart(padLen, '0')}.png`;
              const partBytes = new Uint8Array(await partBlob.arrayBuffer());
              // PNG streams are already DEFLATE-compressed; STORE avoids wasted re-compression CPU
              zipEntries.push({ name: partName, data: partBytes, compress: false });
            } finally {
              if (chunkContainer.parentNode) {
                chunkContainer.parentNode.removeChild(chunkContainer);
              }
            }
          }

          const { default: JSZip } = await import('jszip');
          const zip = new JSZip();
          for (const entry of zipEntries) {
            zip.file(entry.name, entry.data, { compression: 'STORE' });
          }
          return await zip.generateAsync({ type: 'blob', compression: 'STORE' });
        }
      }

      return await this.captureElement(container, { ...options, _prepared: true });
    } finally {
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
      for (const link of injectedLinks) {
        try {
          link.remove();
        } catch {
          // ignore
        }
      }
    }
  }
}
