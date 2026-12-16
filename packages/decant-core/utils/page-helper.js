/**
 * Shared MAIN-world page helper injector for parsers (ChatGPT / Claude).
 * Prefers privileged background `chrome.scripting.executeScript({ world: 'MAIN' })`
 * so page CSP / Trusted Types never block helper injection, with a safe DOM
 * `<script>` fallback for test or non-background environments.
 */

export async function injectMainWorldHelper(
  helperName,
  legacyElementId,
  legacyScriptPath,
) {
  if (typeof document === "undefined") return false;

  if (
    typeof chrome !== "undefined" &&
    chrome.runtime &&
    typeof chrome.runtime.sendMessage === "function"
  ) {
    try {
      const res = await chrome.runtime.sendMessage({
        action: "THREADMARK_INJECT_HELPER",
        helper: helperName,
      });
      if (res && res.ok) {
        return true;
      }
      if (res && res.ok === false && res.error) {
        return false;
      }
    } catch {
      // Background handler unavailable (e.g. unit test mock) -> try DOM fallback below
    }
  }

  if (typeof chrome === "undefined" || !chrome.runtime?.getURL) {
    return false;
  }

  if (document.getElementById(legacyElementId)) {
    return true;
  }

  return await new Promise((resolve) => {
    try {
      const script = document.createElement("script");
      script.src = chrome.runtime.getURL(legacyScriptPath);
      script.id = legacyElementId;
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        script.remove();
        resolve(ok);
      };
      script.onload = () => finish(true);
      script.onerror = () => finish(false);
      // Do not falsely claim readiness on timeout if CSP/Trusted Types blocked loading
      setTimeout(() => finish(false), 1200);
      (document.head || document.documentElement).appendChild(script);
    } catch {
      resolve(false);
    }
  });
}
