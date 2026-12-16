import DOMPurifyFactory from '../lib/purify.es.js';

let purifyInstance = null;
let cachedWindow = null;
const configuredPurifyInstances = new WeakSet();

const SAFE_STYLE_PROPS = new Set([
  'text-align',
  'max-width',
  'max-height',
  'width',
  'height',
  'min-width',
  'min-height',
  'border-radius',
  'margin',
  'margin-top',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'padding',
  'display',
  'object-fit',
  'color',
  'background-color',
  'border',
  'font-weight',
  'font-style',
  'vertical-align',
]);

const UNSAFE_STYLE_VALUE_RE = /url\s*\(|expression\s*\(|javascript:|vbscript:|data:|@import|behavior\s*:|-moz-binding|\/\*|[{}<>]/i;

const FORBIDDEN_PAIRED_TAGS_RE =
  /<(script|style|iframe|object|embed|applet|foreignobject|form|base|link|meta|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const FORBIDDEN_SINGLE_TAGS_RE =
  /<\/?(script|style|iframe|object|embed|applet|foreignobject|form|base|link|meta|noscript|template)\b[^>]*>/gi;

const ALLOWED_HTML_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt',
  'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'input', 'ins', 'kbd', 'li',
  'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'span', 'strong', 'sub', 'summary', 'sup',
  'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
  // Safe inline SVG icons (no script/foreignObject)
  'svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g',
  // Safe MathML (KaTeX)
  'math', 'semantics', 'mrow', 'mi', 'mn', 'mo', 'ms', 'mspace', 'mtext', 'mstyle',
  'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot', 'mover', 'munder', 'munderover',
  'mtable', 'mtr', 'mtd', 'annotation',
]);

const ALLOWED_URL_RE =
  /^(?:https?:|mailto:|tel:|#|\/(?!\/)|\.\/|data:image\/(?!svg\+xml\b)[a-z0-9.+-]+(?:;|,)|blob:)/i;

function isSafeSanitizedUrl(raw) {
  const cleaned = Array.from(String(raw || ''))
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code > 32 && code !== 127;
    })
    .join('');
  if (!cleaned) return false;
  return ALLOWED_URL_RE.test(cleaned);
}

export function sanitizeCssStyle(styleValue) {
  if (!styleValue || typeof styleValue !== 'string') return '';
  if (UNSAFE_STYLE_VALUE_RE.test(styleValue)) {
    const safeDecl = [];
    for (const part of styleValue.split(';')) {
      const idx = part.indexOf(':');
      if (idx === -1) continue;
      const prop = part.slice(0, idx).trim().toLowerCase();
      const val = part.slice(idx + 1).trim();
      if (!SAFE_STYLE_PROPS.has(prop) || !val || UNSAFE_STYLE_VALUE_RE.test(val)) continue;
      safeDecl.push(`${prop}: ${val}`);
    }
    return safeDecl.length ? `${safeDecl.join('; ')};` : '';
  }
  const safeDecl = [];
  for (const part of styleValue.split(';')) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!SAFE_STYLE_PROPS.has(prop) || !val) continue;
    safeDecl.push(`${prop}: ${val}`);
  }
  return safeDecl.length ? `${safeDecl.join('; ')};` : '';
}

function attachPurifyHooks(purify) {
  if (!purify || configuredPurifyInstances.has(purify) || typeof purify.addHook !== 'function') {
    return;
  }
  configuredPurifyInstances.add(purify);

  purify.addHook('uponSanitizeElement', (node, data) => {
    const tag = (data?.tagName || '').toLowerCase();
    if (tag === 'foreignobject') {
      node.parentNode?.removeChild(node);
      return;
    }
    if (tag === 'input') {
      const type = (node.getAttribute?.('type') || '').toLowerCase();
      const disabled = node.hasAttribute?.('disabled');
      if (type !== 'checkbox' || !disabled) {
        node.parentNode?.removeChild(node);
      } else {
        const isChecked = node.hasAttribute('checked');
        const cls = node.getAttribute('class') || '';
        for (const attr of Array.from(node.attributes || [])) {
          node.removeAttribute(attr.name);
        }
        node.setAttribute('type', 'checkbox');
        node.setAttribute('disabled', '');
        if (isChecked) node.setAttribute('checked', '');
        if (cls) node.setAttribute('class', cls);
      }
    }
  });

  purify.addHook('uponSanitizeAttribute', (node, data) => {
    const attrName = (data?.attrName || '').toLowerCase();
    if (attrName === 'style') {
      const safe = sanitizeCssStyle(data.attrValue);
      if (!safe) {
        data.keepAttr = false;
      } else {
        data.attrValue = safe;
      }
      return;
    }
    if (attrName === 'href' || attrName === 'src' || attrName === 'xlink:href') {
      const val = String(data.attrValue || '').trim();
      if (val && !isSafeSanitizedUrl(val)) {
        data.keepAttr = false;
      }
    }
  });
}

function getPurifyInstance() {
  if (typeof window === 'undefined' || !window.document) {
    return null;
  }

  if (purifyInstance && cachedWindow === window) {
    return purifyInstance;
  }

  let candidate = null;
  if (typeof DOMPurifyFactory === 'function') {
    try {
      candidate = DOMPurifyFactory(window);
    } catch {
      candidate = DOMPurifyFactory;
    }
  } else if (DOMPurifyFactory && typeof DOMPurifyFactory.sanitize === 'function') {
    candidate = DOMPurifyFactory;
  }

  if (candidate && candidate.isSupported === true && typeof candidate.sanitize === 'function') {
    purifyInstance = candidate;
    cachedWindow = window;
    attachPurifyHooks(purifyInstance);
    return purifyInstance;
  }

  return null;
}

function fallbackSanitizeTagAttributes(tagName, rawAttrs) {
  if (!rawAttrs) return tagName === 'input' ? null : '';

  const attrs = [];
  const attrRe = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let hasCheckboxType = false;
  let hasDisabled = false;
  let m;

  while ((m = attrRe.exec(rawAttrs)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';

    if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') continue;

    if (tagName === 'input') {
      if (name === 'type' && val.toLowerCase() === 'checkbox') {
        hasCheckboxType = true;
        attrs.push('type="checkbox"');
      } else if (name === 'disabled') {
        hasDisabled = true;
        attrs.push('disabled');
      } else if (name === 'checked') {
        attrs.push('checked');
      } else if (name === 'class') {
        attrs.push(`class="${val.replace(/"/g, '&quot;')}"`);
      }
      continue;
    }

    if (name === 'style') {
      const safe = sanitizeCssStyle(val);
      if (safe) {
        attrs.push(`style="${safe.replace(/"/g, '&quot;')}"`);
      }
      continue;
    }

    if (name === 'href' || name === 'src' || name === 'xlink:href') {
      const trimmed = val.trim();
      if (!trimmed || !isSafeSanitizedUrl(trimmed)) {
        if (name === 'href') attrs.push('href="#"');
        continue;
      }
      attrs.push(`${name}="${trimmed.replace(/"/g, '&quot;')}"`);
      continue;
    }

    const allowedGeneral = new Set([
      'class', 'id', 'target', 'rel', 'alt', 'title', 'width', 'height', 'viewbox',
      'd', 'fill', 'stroke', 'stroke-width', 'cx', 'cy', 'r', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
      'points', 'colspan', 'rowspan', 'align', 'open', 'aria-label', 'encoding', 'xmlns',
    ]);
    if (!allowedGeneral.has(name)) continue;

    if (m[2] !== undefined || m[3] !== undefined || m[4] !== undefined) {
      attrs.push(`${m[1]}="${val.replace(/"/g, '&quot;')}"`);
    } else {
      attrs.push(m[1]);
    }
  }

  if (tagName === 'input' && (!hasCheckboxType || !hasDisabled)) {
    return null;
  }

  return attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
}

function fallbackSanitizeHtml(html) {
  let cleaned = html;
  let prev = '';
  // Iteratively strip dangerous blocks/tags to fixed point
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(FORBIDDEN_PAIRED_TAGS_RE, '');
    cleaned = cleaned.replace(FORBIDDEN_SINGLE_TAGS_RE, '');
  }

  return cleaned.replace(
    /<(\/?)([a-zA-Z][\w:-]*)(\s(?:[^<>"']|"[^"]*"|'[^']*')*?)?\s*(\/?)>/g,
    (full, slash, rawTag, rawAttrs = '', selfClose = '') => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_HTML_TAGS.has(tag)) return '';
    if (slash) return `</${rawTag}>`;
    const safeAttrs = fallbackSanitizeTagAttributes(tag, rawAttrs);
    if (safeAttrs === null) return '';
    return `<${rawTag}${safeAttrs}${selfClose ? ' /' : ''}>`;
  });
}

/**
 * Sanitizes HTML string using DOMPurify to prevent XSS.
 * @param {string} html Raw HTML content
 * @returns {string} Sanitized HTML string
 */
export function sanitizeHtml(html) {
  if (!html || typeof html !== 'string') return '';

  const purify = getPurifyInstance();

  if (purify && typeof purify.sanitize === 'function') {
    const sanitized = purify.sanitize(html, {
      USE_PROFILES: { html: true, svg: true, mathMl: true },
      FORBID_TAGS: ['foreignobject', 'script', 'style', 'iframe', 'object', 'embed', 'applet', 'form', 'base', 'meta', 'link'],
      ADD_TAGS: ['details', 'summary', 'input'],
      ADD_ATTR: ['target', 'rel', 'class', 'style', 'disabled', 'checked', 'type', 'colspan', 'rowspan', 'align', 'open'],
    });
    if (sanitized !== undefined) {
      return sanitized;
    }
  }

  return fallbackSanitizeHtml(html);
}
