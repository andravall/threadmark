const COPILOT_APP_HOSTS = [
  "m365.cloud.microsoft",
  "m365.microsoft.com",
  "onenote.cloud.microsoft",
  "word.cloud.microsoft",
  "excel.cloud.microsoft",
  "powerpoint.cloud.microsoft",
  "outlook.cloud.microsoft",
  "teams.cloud.microsoft",
  "loop.cloud.microsoft",
];

const COPILOT_CHAT_PATHS = ["/chat", "/projects", "/copilot"];

export function isDuckAiUrl(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host === "duck.ai" || host.endsWith(".duck.ai")) {
      return true;
    }
    if (host === "duckduckgo.com" || host.endsWith(".duckduckgo.com")) {
      if (parsed.pathname === "/chat" || parsed.pathname.startsWith("/chat/")) {
        return true;
      }
      return parsed.searchParams.get("ia") === "chat";
    }
  } catch {
    return false;
  }
  return false;
}

export function isCopilotUrl(url) {
  if (!url || typeof url !== "string") return false;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  const cleanHost = host.startsWith("www.") ? host.slice(4) : host;

  if (
    cleanHost === "copilot.microsoft.com" ||
    cleanHost === "copilot.com" ||
    cleanHost === "copilot.cloud.microsoft" ||
    cleanHost === "edgeservices.bing.com"
  ) {
    return true;
  }

  if (cleanHost === "bing.com") {
    return (
      parsed.pathname === "/chat" ||
      parsed.pathname.startsWith("/chat/") ||
      parsed.pathname === "/copilot" ||
      parsed.pathname.startsWith("/copilot/") ||
      parsed.pathname === "/copilotsearch" ||
      parsed.pathname.startsWith("/copilotsearch/")
    );
  }

  if (COPILOT_APP_HOSTS.includes(cleanHost)) {
    return COPILOT_CHAT_PATHS.some(
      (path) =>
        parsed.pathname === path || parsed.pathname.startsWith(`${path}/`),
    );
  }

  return false;
}

/**
 * AI chat platform domain definitions.
 * Centralised so lightweight callers (e.g. background workers) don't load DOM parsers.
 */
export const AI_CHAT_DOMAINS = [
  "chatgpt.com",
  "chat.openai.com",
  "claude.ai",
  "gemini.google.com",
  "chat.deepseek.com",
  "perplexity.ai",
  "chat.qwen.ai",
  "qwen.ai",
  "chat.mistral.ai",
  "copilot.microsoft.com",
  "lumo.proton.me",
  "meta.ai",
  "aistudio.google.com",
  "notebooklm.google.com",
  "notebook.google.com",
  "chat.z.ai",
  "joyland.ai",
  "chub.ai",
  "characterhub.org",
  "grok.com",
  "duck.ai",
  "dola.com",
];

/**
 * Additional URL patterns that don't fit simple domain matching.
 * Each entry: { test: (url) => boolean, platform: string }
 */
export const URL_PATTERNS = [
  {
    test: isCopilotUrl,
    platform: "copilot",
  },
  {
    test: (url) => /google\.[a-z.]+\/search/.test(url),
    platform: "google-search-ai",
  },
  {
    test: (url) => url.includes("console.cloud.google.com/gemini"),
    platform: "gemini-cloud-assist",
  },
  {
    test: isDuckAiUrl,
    platform: "duck-ai",
  },
];

/**
 * Quick check: is this URL an AI chat page?
 * @param {string} url
 * @returns {boolean}
 */
export function isAiChatUrl(url) {
  if (!url) return false;

  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();
    if (
      AI_CHAT_DOMAINS.some(
        (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
      )
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return URL_PATTERNS.some((pattern) => pattern.test(url));
}
