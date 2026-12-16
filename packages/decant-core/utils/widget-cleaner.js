/**
 * Shared Generative-UI / Widget DSL & PUA Cleaner (decant-core)
 * Cleans modern AI widget tags (<Cite>, <AsyncImage>, <grid>, <box>, <text>,
 * <caption>, <FollowUp>, <antThinking>, <xai:...>, PascalCase JSX), evaluates
 * safe {#each ...}...{/each} / {#if ...} chart templates without eval/CSP issues,
 * and resolves metadata references while preserving code fences & inline code spans.
 */

export function extractTurnRefIds(raw = "") {
  const matches = String(raw).match(/turn\d+\w+/g);
  return matches ? Array.from(new Set(matches)) : [];
}

/**
 * Protects fenced code blocks (``` / ~~~, >=3 chars) and inline code spans (`...`).
 * @param {string} text
 * @returns {{ masked: string, placeholders: string[] }}
 */
export function protectCodeTokens(text) {
  if (!text || typeof text !== "string") {
    return { masked: "", placeholders: [] };
  }
  const placeholders = [];
  const store = (raw) => {
    const id = `\uE209CODE_${placeholders.length}\uE209`;
    placeholders.push(raw);
    return id;
  };

  // 1. Line-anchored fences of arbitrary backtick/tilde count >= 3
  let masked = text.replace(
    /^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\1\2[ \t]*(?=\n|$)/gm,
    store,
  );
  // 2. Fallback inline/unanchored 3-backtick or 3-tilde blocks
  masked = masked.replace(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g, store);
  // 3. Multi-backtick or single-backtick inline spans
  masked = masked.replace(/(`+)([\s\S]*?)\1/g, (m) => {
    if (m.includes("\n\n")) return m;
    return store(m);
  });

  return { masked, placeholders };
}

export function restoreCodeTokens(text, placeholders) {
  if (!text || !Array.isArray(placeholders) || placeholders.length === 0) {
    return text || "";
  }
  return text.replace(/\uE209CODE_(\d+)\uE209/g, (_, idx) => {
    return placeholders[Number(idx)] ?? "";
  });
}

/**
 * Parses JSON or relaxed JS-like literal arrays/objects ({k:"v", n:9}) without eval.
 * @param {string} input
 * @returns {any}
 */
export function parseRelaxedLiteral(input) {
  const src = String(input || "").trim();
  if (!src) return undefined;
  let pos = 0;

  const skipWs = () => {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
  };

  const parseString = (quote) => {
    pos++; // skip opening quote
    let out = "";
    while (pos < src.length) {
      const ch = src[pos];
      if (ch === "\\") {
        pos++;
        const esc = src[pos];
        if (esc === undefined) break;
        if (esc === "n") out += "\n";
        else if (esc === "t") out += "\t";
        else if (esc === "r") out += "\r";
        else out += esc;
        pos++;
        continue;
      }
      if (ch === quote) {
        pos++;
        return out;
      }
      out += ch;
      pos++;
    }
    return out;
  };

  const parseIdentifier = () => {
    const start = pos;
    while (pos < src.length && /[a-zA-Z0-9_$-]/.test(src[pos])) pos++;
    return src.slice(start, pos);
  };

  const parseValue = () => {
    skipWs();
    if (pos >= src.length) return undefined;
    const ch = src[pos];

    if (ch === '"' || ch === "'") return parseString(ch);

    if (ch === "[") {
      pos++;
      const arr = [];
      skipWs();
      while (pos < src.length && src[pos] !== "]") {
        const val = parseValue();
        arr.push(val);
        skipWs();
        if (src[pos] === ",") {
          pos++;
          skipWs();
        } else {
          break;
        }
      }
      if (src[pos] === "]") pos++;
      return arr;
    }

    if (ch === "{") {
      pos++;
      const obj = {};
      skipWs();
      while (pos < src.length && src[pos] !== "}") {
        skipWs();
        let key;
        if (src[pos] === '"' || src[pos] === "'") {
          key = parseString(src[pos]);
        } else {
          key = parseIdentifier();
        }
        if (!key) break;
        skipWs();
        if (src[pos] === ":") pos++;
        const val = parseValue();
        obj[key] = val;
        skipWs();
        if (src[pos] === ",") {
          pos++;
          skipWs();
        } else {
          break;
        }
      }
      if (src[pos] === "}") pos++;
      return obj;
    }

    if (ch === "-" || ch === "+" || (ch >= "0" && ch <= "9") || ch === ".") {
      const m = src.slice(pos).match(/^[+-]?(?:\d+\.?\d*|\.\d+)/);
      if (m) {
        pos += m[0].length;
        return Number(m[0]);
      }
    }

    const ident = parseIdentifier();
    if (ident === "true") return true;
    if (ident === "false") return false;
    if (ident === "null") return null;
    if (ident === "undefined") return undefined;
    return ident || undefined;
  };

  try {
    return parseValue();
  } catch {
    return undefined;
  }
}

function evalSimpleTemplateExpr(expr, scope) {
  const clean = String(expr || "").trim();
  if (!clean) return "";

  const resolveToken = (token) => {
    const t = token.trim();
    if (/^[+-]?\d+(?:\.\d+)?$/.test(t)) return Number(t);
    if (
      (t.startsWith('"') && t.endsWith('"')) ||
      (t.startsWith("'") && t.endsWith("'"))
    ) {
      return t.slice(1, -1);
    }
    const parts = t.split(".");
    let cur = scope;
    for (const p of parts) {
      if (cur == null || typeof cur !== "object") return undefined;
      cur = cur[p];
    }
    return cur;
  };

  // Support simple binary arithmetic like item.z*9 or item.h / 10
  const arith = clean.match(/^([a-zA-Z0-9_.]+)\s*([*/+-])\s*([a-zA-Z0-9_.]+)$/);
  if (arith) {
    const left = Number(resolveToken(arith[1]));
    const right = Number(resolveToken(arith[3]));
    if (Number.isFinite(left) && Number.isFinite(right)) {
      if (arith[2] === "*") return String(left * right);
      if (arith[2] === "/") return right !== 0 ? String(left / right) : "0";
      if (arith[2] === "+") return String(left + right);
      if (arith[2] === "-") return String(left - right);
    }
  }

  const direct = resolveToken(clean);
  return direct === undefined || direct === null ? "" : String(direct);
}

function formatEvaluatedWidgetIteration(renderedBody) {
  // Collapse self-closing bar/box UI elements cleanly first
  let cleaned = renderedBody
    .replace(/<(?:box|flex|stack|bar|chart|progress|divider|spacer|icon|badge)\b[^>]*\/>/gi, "")
    .replace(/<\/?(?:box|flex|stack|text|caption|label|bar|metric|progress|badge)\b[^>]*>/gi, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (cleaned.length === 0) return "";
  if (cleaned.length === 1) return cleaned[0];
  return `- **${cleaned[0]}**: ${cleaned.slice(1).join(" · ")}`;
}

/**
 * Evaluates Svelte-like {#each [...] as item}...{/each} and cleans residual {#if}/{/each}.
 * @param {string} text
 * @returns {string}
 */
export function evaluateGenerativeTemplates(text) {
  if (!text || typeof text !== "string") return "";

  let result = text.replace(
    /\{#each\s+([\s\S]*?)\s+as\s+([a-zA-Z_$][a-zA-Z0-9_$]*)(?:\s*,\s*([a-zA-Z_$][a-zA-Z0-9_$]*))?\}([\s\S]*?)\{\/each\}/g,
    (_, listExpr, itemVar, indexVar, body) => {
      const items = parseRelaxedLiteral(listExpr);
      if (!Array.isArray(items) || items.length === 0) return "";

      const rows = items.map((item, idx) => {
        const scope = { [itemVar]: item };
        if (indexVar) scope[indexVar] = idx;
        let interpolated = body.replace(/\$\{([^}]+)\}/g, (__, inner) =>
          evalSimpleTemplateExpr(inner, scope),
        );
        interpolated = interpolated.replace(
          /\{([a-zA-Z_$][a-zA-Z0-9_$.]*(?:\s*[*/+-]\s*[a-zA-Z0-9_.]+)?)\}/g,
          (__, inner) => evalSimpleTemplateExpr(inner, scope),
        );
        return formatEvaluatedWidgetIteration(interpolated);
      }).filter(Boolean);

      return rows.length > 0 ? `\n${rows.join("\n")}\n` : "";
    },
  );

  // Strip any remaining unexpanded template control directives safely
  result = result
    .replace(/\{#(?:each|if|await|key)\b[^}]*\}/g, "")
    .replace(/\{:(?:else(?:\s+if)?|then|catch)\b[^}]*\}/g, "")
    .replace(/\{\/(?:each|if|await|key)\}/g, "")
    .replace(/\{@(?:html|debug|const)\s+[^}]*\}/g, "");

  return result;
}

export function readWidgetAttr(tagStr, attrName) {
  const re = new RegExp(
    `\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|\\{\\s*["']([^"']*)["']\\s*\\})`,
    "i",
  );
  const m = String(tagStr || "").match(re);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "").trim() : "";
}

export function findDomImageForAsyncQuery(query, usedUrls) {
  if (typeof document === "undefined" || !document.querySelectorAll || !query) {
    return "";
  }
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
  if (tokens.length === 0) return "";

  let bestSrc = "";
  let bestScore = 0;
  const imgs = document.querySelectorAll(
    "article img, [data-message-author-role] img, [data-message-role] img",
  );
  for (const img of imgs) {
    const src = (img.getAttribute("src") || "").trim();
    if (!src || src.startsWith("data:image/svg") || usedUrls.has(src)) continue;
    const w = Number(img.getAttribute("width") || img.width || 0);
    const h = Number(img.getAttribute("height") || img.height || 0);
    if ((w > 0 && w <= 48) || (h > 0 && h <= 48)) continue;
    const hay = `${img.getAttribute("alt") || ""} ${src}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 1;
    }
    if (score > bestScore && score >= Math.min(2, tokens.length)) {
      bestScore = score;
      bestSrc = src;
    }
  }
  if (bestSrc) usedUrls.add(bestSrc);
  return bestSrc;
}

function getLineContext(fullText, offset, matchLen) {
  const lineStart = fullText.lastIndexOf("\n", offset - 1) + 1;
  const lineEndIdx = fullText.indexOf("\n", offset + matchLen);
  const lineEnd = lineEndIdx === -1 ? fullText.length : lineEndIdx;
  const beforeOnLine = fullText.slice(lineStart, offset);
  const afterOnLine = fullText.slice(offset + matchLen, lineEnd);
  const isTableLine = /^[ \t]*\|/.test(beforeOnLine);
  return { beforeOnLine, afterOnLine, isTableLine };
}

function getInlineTagSpacer(beforeOnLine, afterOnLine, isTableLine) {
  const sepBoundaryRe = isTableLine ? /[\s|]/ : /\s/;
  const beforeChar = beforeOnLine.slice(-1);
  const afterChar = afterOnLine.slice(0, 1);
  if (
    beforeOnLine.length > 0 &&
    !sepBoundaryRe.test(beforeChar) &&
    afterOnLine.length > 0 &&
    !sepBoundaryRe.test(afterChar)
  ) {
    return " ";
  }
  return "";
}

function replaceStrippedWidgetTag(tag, offset, fullText) {
  const { beforeOnLine, afterOnLine, isTableLine } = getLineContext(
    fullText,
    offset,
    tag.length,
  );
  const isClosingOrSelfClosing = tag.startsWith("</") || tag.endsWith("/>");

  if (isTableLine) {
    return getInlineTagSpacer(beforeOnLine, afterOnLine, true);
  }

  if (!isClosingOrSelfClosing) {
    return getInlineTagSpacer(beforeOnLine, afterOnLine, false);
  }

  if (/^[ \t]*$/.test(afterOnLine)) {
    return "";
  }
  if (
    beforeOnLine.trim().length > 0 &&
    /^(?:[ \t]+[^\s<]|[.,;:!?)\]])/.test(afterOnLine)
  ) {
    return getInlineTagSpacer(beforeOnLine, afterOnLine, false);
  }
  return "\n";
}

function resolveCiteItemsToMarkdown(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  const seen = new Set();
  const formatted = [];
  for (const item of items) {
    if (!item?.url || seen.has(item.url)) continue;
    seen.add(item.url);
    const label = item.attribution || item.title || "Source";
    formatted.push(`[${label}](${item.url})`);
  }
  return formatted.length > 0 ? ` (${formatted.join(", ")})` : "";
}

/**
 * Cleans generative AI widget markup, PUA glyphs, citations, and template directives.
 * @param {string} rawText
 * @param {object} [options]
 * @returns {string}
 */
export function cleanGenerativeWidgetMarkup(rawText, options = {}) {
  if (!rawText || typeof rawText !== "string") return "";

  const {
    citeMap = {},
    imageGroupMap = {},
    citeByRefId = {},
    asyncImages = {},
    includeImages = true,
  } = options;

  const { masked, placeholders } = protectCodeTokens(rawText);
  let text = masked
    .replace(/\u{E0000}[\u{E0000}-\u{E007F}]*/gu, "")
    .replace(/citeturn\d+\w*/g, "")
    .trim();

  // Protect real HTML <table>...</table> blocks briefly so table captions are preserved
  const tableBlocks = [];
  text = text.replace(/<table\b[\s\S]*?<\/table>/gi, (m) => {
    const id = `\uE209TBL_${tableBlocks.length}\uE209`;
    tableBlocks.push(m);
    return id;
  });

  // 1. ChatGPT PUA URL annotations
  text = text.replace(
    /\uE200url\uE202([^\uE202\uE201]*)\uE202([^\uE201]*)\uE201/g,
    (_, label, href) => {
      const cleanHref = href.trim();
      const cleanLabel = label.trim() || cleanHref;
      return cleanHref ? `[${cleanLabel}](${cleanHref})` : cleanLabel;
    },
  );

  // 2. ChatGPT PUA entity annotations
  text = text.replace(/\uE200entity\uE202([^\uE201]+)\uE201/g, (_, json) => {
    try {
      const arr = JSON.parse(json);
      return Array.isArray(arr) && arr[1] ? String(arr[1]) : json;
    } catch {
      try {
        const arr = JSON.parse(json.replace(/\\"/g, '"'));
        return Array.isArray(arr) && arr[1] ? String(arr[1]) : json;
      } catch {
        const parsed = parseRelaxedLiteral(json);
        if (Array.isArray(parsed) && parsed[1]) return String(parsed[1]);
        return "";
      }
    }
  });

  // 3. ChatGPT PUA image_group annotations
  text = text.replace(/\uE200image_group\uE202[^\uE201]+\uE201/g, (match) => {
    const ref = imageGroupMap?.[match];
    if (!ref) return "";
    if (!includeImages) {
      return ref.alt ? `\n\n${ref.alt}\n\n` : "";
    }
    if (Array.isArray(ref.images) && ref.images.length > 0) {
      const mdImgs = ref.images
        .map((imgObj) => {
          const res = imgObj.image_result || {};
          const title = (res.title || imgObj.image_search_query || "Image").replace(/\s+/g, " ");
          const src = res.content_url || res.thumbnail_url || res.original_content_url;
          return src ? `![${title}](${src})` : "";
        })
        .filter(Boolean);
      if (mdImgs.length > 0) return `\n\n${mdImgs.join("\n\n")}\n\n`;
    }
    if (Array.isArray(ref.safe_urls) && ref.safe_urls.length > 0) {
      return `\n\n${ref.safe_urls.map((u, i) => `![Image ${i + 1}](${u})`).join("\n\n")}\n\n`;
    }
    return ref.alt ? `\n\n${ref.alt}\n\n` : "";
  });

  // 4. ChatGPT PUA cite annotations (supports empty \uE202\uE202 segments & citeByRefId fallback)
  text = text.replace(/\uE200cite(?:\uE202[^\uE202\uE201]*)+\uE201/g, (match) => {
    const mapped = resolveCiteItemsToMarkdown(citeMap?.[match]);
    if (mapped) return mapped;
    const ids = extractTurnRefIds(match);
    const fallbackItems = ids.map((id) => citeByRefId[id]).filter(Boolean);
    return resolveCiteItemsToMarkdown(fallbackItems);
  });

  // 5. Strip any remaining unknown PUA blocks (\uE200products..., \uE200navlist..., etc.)
  text = text.replace(/\uE200[^\uE201]*\uE201/g, "");

  // 6. Evaluate Svelte/generative {#each ...}...{/each} chart/comparison templates
  text = evaluateGenerativeTemplates(text);

  // 7. Convert Claude <antThinking> / <thinking> if present in raw text
  text = text.replace(
    /<(?:antThinking|thinking)\b[^>]*>([\s\S]*?)<\/(?:antThinking|thinking)>/gi,
    (_, inner) => `\n\n<think>\n${inner.trim()}\n</think>\n\n`,
  );

  // 8. Unwrap <antArtifact ...> cleanly preserving title/content
  text = text.replace(
    /<antArtifact\b([^>]*)>([\s\S]*?)<\/antArtifact>/gi,
    (_, attrs, inner) => {
      const title = readWidgetAttr(attrs, "title") || "Artifact";
      const trimmed = String(inner || "").trim();
      return trimmed ? `\n\n**${title}**\n\n${trimmed}\n\n` : `\n\n**${title}**\n\n`;
    },
  );

  // 9. Resolve <Cite .../> and <cite .../>
  text = text.replace(/<Cite\b[\s\S]*?(?:\/>|<\/Cite>)/gi, (match) => {
    const mapped = resolveCiteItemsToMarkdown(citeMap?.[match]);
    if (mapped) return mapped;
    const refIds = extractTurnRefIds(match);
    const resolved = refIds.map((id) => citeByRefId[id]).filter(Boolean);
    return resolveCiteItemsToMarkdown(resolved);
  });

  // 10. Resolve <AsyncImage .../> and <Image .../>
  const usedDomUrls = new Set();
  text = text.replace(
    /<(?:AsyncImage|Image)\b[\s\S]*?(?:\/>|<\/(?:AsyncImage|Image)>)/gi,
    (match, offset, fullText) => {
      const query = readWidgetAttr(match, "query") || readWidgetAttr(match, "alt");
      const directSrc = readWidgetAttr(match, "src") || readWidgetAttr(match, "url");
      let url = directSrc;
      const altLabel = (query || "Image").replace(/\s+/g, " ").trim();

      if (!url && query) {
        const normQ = query.trim().toLowerCase();
        if (asyncImages[normQ]?.url) {
          url = asyncImages[normQ].url;
        } else {
          for (const [k, v] of Object.entries(asyncImages)) {
            if (v?.url && (k.includes(normQ) || normQ.includes(k))) {
              url = v.url;
              break;
            }
          }
        }
      }
      if (!url && query && includeImages) {
        url = findDomImageForAsyncQuery(query, usedDomUrls);
      }

      const { isTableLine } = getLineContext(fullText, offset, match.length);
      if (url && includeImages) {
        return isTableLine ? `![${altLabel}](${url})` : `\n\n![${altLabel}](${url})\n\n`;
      }
      if (!query || !includeImages) return "";
      return isTableLine ? `*[Image: ${altLabel}]*` : `\n\n*[Image: ${altLabel}]*\n\n`;
    },
  );

  // 11. Convert Gemini <FollowUp .../> chips to readable blockquote suggestions
  text = text.replace(
    /<FollowUp\b[\s\S]*?(?:\/>|<\/FollowUp>)/gi,
    (match, offset, fullText) => {
      const label = readWidgetAttr(match, "label") || readWidgetAttr(match, "query");
      if (!label) return "";
      const { isTableLine } = getLineContext(fullText, offset, match.length);
      return isTableLine ? `Suggested follow-up: ${label}` : `\n\n> Suggested follow-up: ${label}\n\n`;
    },
  );

  // 12. Clean generative UI DSL tags & custom PascalCase/namespaced component tags.
  // Strip opening tags before closing/self-closing tags so multi-line tags inside
  // Markdown pipe table cells collapse onto the table row before closing tags run.
  const wrapperTagNames =
    "box|caption|text|label|flex|stack|grid|grid-item|columns|column|row|card|tabs|tab|accordion|list|list-item|metric|chart|bar|progress|badge|button|callout|source|sources|view_image|Entity";
  const openWrapperRe = new RegExp(`<(?:${wrapperTagNames})\\b[^>]*(?<!/)>`, "gi");
  const closeOrSelfWrapperRe = new RegExp(
    `</(?:${wrapperTagNames})\\b[^>]*>|<(?:${wrapperTagNames})\\b[^>]*/>`,
    "gi",
  );

  // Self-closing visual tags (<box .../>, <bar .../>, <divider .../>, <icon .../>, etc.)
  text = text.replace(
    /<(?:box|flex|stack|bar|chart|progress|metric|divider|spacer|icon|badge|view_image|Entity|source|sources)\b[^>]*\/>/gi,
    (tag, offset, fullText) => replaceStrippedWidgetTag(tag, offset, fullText),
  );
  // Opening wrapper, namespaced, and PascalCase tags
  text = text.replace(openWrapperRe, (tag, offset, fullText) =>
    replaceStrippedWidgetTag(tag, offset, fullText),
  );
  text = text.replace(
    /<[a-z][a-z0-9_-]*:[a-zA-Z0-9_-]+\b[^>]*(?<!\/)>/gi,
    (tag, offset, fullText) => replaceStrippedWidgetTag(tag, offset, fullText),
  );
  text = text.replace(
    /<[A-Z][A-Za-z0-9_]*(?:\s+[^>]*)?(?<!\/)>/g,
    (tag, offset, fullText) => replaceStrippedWidgetTag(tag, offset, fullText),
  );
  // Closing / remaining self-closing wrapper, namespaced, and PascalCase tags
  text = text.replace(closeOrSelfWrapperRe, (tag, offset, fullText) =>
    replaceStrippedWidgetTag(tag, offset, fullText),
  );
  text = text.replace(
    /<\/[a-z][a-z0-9_-]*:[a-zA-Z0-9_-]+\b[^>]*>|<[a-z][a-z0-9_-]*:[a-zA-Z0-9_-]+\b[^>]*\/>/gi,
    (tag, offset, fullText) => replaceStrippedWidgetTag(tag, offset, fullText),
  );
  text = text.replace(
    /<\/[A-Z][A-Za-z0-9_]*\s*>|<[A-Z][A-Za-z0-9_]*(?:\s+[^>]*)?\/>/g,
    (tag, offset, fullText) => replaceStrippedWidgetTag(tag, offset, fullText),
  );

  // Restore protected <table> blocks
  text = text.replace(/\uE209TBL_(\d+)\uE209/g, (_, idx) => tableBlocks[Number(idx)] ?? "");

  // Tidy whitespace produced by stripped tags before restoring code tokens
  text = text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/ +(\(\[)/g, " $1")
    .trim();

  return restoreCodeTokens(text, placeholders);
}
