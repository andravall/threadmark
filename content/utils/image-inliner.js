/**
 * Image Inliner Utility
 * Fetches authenticated or transient conversation images and converts them
 * into self-contained base64 data URIs so exports (Word .doc, HTML) render
 * reliably offline and outside the AI platform session.
 */

import { protectCodeTokens, restoreCodeTokens } from '../../packages/decant-core/utils/widget-cleaner.js';

/**
 * Detects an image MIME type from leading file magic bytes.
 * @param {Uint8Array} bytes
 * @returns {string|null}
 */
export function detectImageMimeFromBytes(bytes) {
  if (!bytes || bytes.length < 4) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF8
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  // BMP: BM
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }
  // ICO: 00 00 01 00
  if (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) {
    return 'image/x-icon';
  }
  // TIFF: II*\0 or MM\0*
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  ) {
    return 'image/tiff';
  }
  // AVIF / HEIC: ....ftyp
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (brand === 'heic' || brand === 'heix' || brand === 'mif1') return 'image/heic';
  }
  // SVG text check
  try {
    const head = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes.subarray(0, 256))
      .trimStart()
      .toLowerCase();
    if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
      return 'image/svg+xml';
    }
  } catch {
    // Ignore decode errors
  }

  return null;
}

/**
 * Encodes a byte buffer into a base64 Data URI safely across Window, Node, and Worker contexts.
 * @param {Uint8Array} bytes
 * @param {string} mimeType
 * @returns {string}
 */
export function bytesToDataUri(bytes, mimeType = 'image/png') {
  if (typeof Buffer !== 'undefined') {
    return `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}`;
  }
  let binary = '';
  const chunkSize = 0x2000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

/**
 * Identifies URLs that are session-bound or expire quickly (blob:, estuary, backend-api, file endpoints).
 * @param {string} url
 * @returns {boolean}
 */
export function isTransientOrSessionUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return /^(?:blob:|\/|\.)/i.test(url) ||
    /\/backend-api\/|\/estuary\/|\/files\/|oaiusercontent\.com|images\.openai\.com|filesystem\.site|files\.deepseeksvc\.com|ibyteimg\.com|fbcdn\.net/i.test(url);
}

/**
 * Default background CORS-bypass proxy fetcher via extension runtime message.
 * @param {string} url
 * @returns {Promise<string|null>}
 */
export async function defaultBackgroundFetcher(url) {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return null;
  let targetUrl = url;
  if (/^\//.test(url) && typeof window !== 'undefined' && window.location?.origin) {
    try {
      targetUrl = new URL(url, window.location.origin).href;
    } catch {
      return null;
    }
  }
  if (!/^https?:/i.test(targetUrl)) return null;
  try {
    const res = await chrome.runtime.sendMessage({
      action: 'THREADMARK_FETCH_IMAGE',
      url: targetUrl,
    });
    if (res && res.ok && typeof res.dataUri === 'string' && res.dataUri.startsWith('data:image/')) {
      return res.dataUri;
    }
  } catch {
    // Ignore runtime proxy failures
  }
  return null;
}

/**
 * Converts a Blob to a base64 Data URI.
 * @param {Blob} blob
 * @param {string} [overrideMime]
 * @returns {Promise<string|null>}
 */
export async function blobToDataUri(blob, overrideMime) {
  if (!blob) return null;

  if (typeof FileReader !== 'undefined' && !overrideMime) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  if (typeof blob.arrayBuffer === 'function') {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mimeType = overrideMime || blob.type || detectImageMimeFromBytes(bytes) || 'image/png';
    return bytesToDataUri(bytes, mimeType);
  }

  return null;
}

const DEFAULT_MAX_SINGLE_IMAGE_BYTES = 8 * 1024 * 1024;
const DEFAULT_INLINER_BUDGET_BYTES = 25 * 1024 * 1024;

async function readResponseBytesCapped(response, maxBytes) {
  const contentLengthRaw = response.headers?.get?.('content-length');
  if (contentLengthRaw) {
    const contentLength = Number(contentLengthRaw);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return { bytes: null, oversized: true };
    }
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return { bytes: null, oversized: true };
        }
        chunks.push(value);
      }
    } catch {
      return { bytes: null, oversized: false };
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { bytes: merged, oversized: false };
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) {
    return { bytes: null, oversized: true };
  }
  return { bytes, oversized: false };
}

/**
 * Fetches an image URL and returns it as a base64 Data URI.
 * Falls back to extension background proxy if direct fetch fails CORS or auth.
 * @param {string} url
 * @param {number} [timeoutMs]
 * @param {Function|null} [fallbackFetcher]
 * @returns {Promise<string|null>}
 */
export async function fetchUrlAsDataUri(
  url,
  timeoutMs = 8000,
  fallbackFetcher = defaultBackgroundFetcher,
) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('data:image')) return trimmed;

  // Only attempt http, https, blob, or relative /api/... URLs
  if (!/^(?:https?:|blob:|\/|\.\/)/i.test(trimmed)) {
    return null;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let sawTerminalNonImage = false;

  try {
    const response = await fetch(trimmed, {
      credentials: 'include',
      signal: controller ? controller.signal : undefined,
    });

    if (response.ok) {
      const rawContentType = (response.headers?.get('content-type') || '').toLowerCase();
      const baseMime = rawContentType.split(';')[0].trim();

      if (
        baseMime &&
        !baseMime.startsWith('image/') &&
        baseMime !== 'application/octet-stream' &&
        baseMime !== 'binary/octet-stream'
      ) {
        sawTerminalNonImage = true;
        return null;
      }

      const { bytes, oversized } = await readResponseBytesCapped(
        response,
        DEFAULT_MAX_SINGLE_IMAGE_BYTES,
      );
      if (oversized) {
        sawTerminalNonImage = true;
        return null;
      }
      if (!bytes || bytes.byteLength === 0) {
        return null;
      }

      const sniffedMime = detectImageMimeFromBytes(bytes);
      if (!sniffedMime) {
        sawTerminalNonImage = true;
        return null;
      }

      return bytesToDataUri(bytes, sniffedMime);
    }
  } catch {
    // Direct fetch blocked (likely CORS) — fall through to background proxy below
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  if (!sawTerminalNonImage && typeof fallbackFetcher === 'function') {
    try {
      const proxied = await fallbackFetcher(trimmed);
      if (
        proxied &&
        typeof proxied === 'string' &&
        proxied.startsWith('data:image/') &&
        proxied.length <= Math.ceil(DEFAULT_MAX_SINGLE_IMAGE_BYTES * 1.4)
      ) {
        return proxied;
      }
    } catch {
      // Graceful fallback
    }
  }

  return null;
}

/**
 * Extracts image URLs from markdown and HTML fragments within content.
 * @param {string} content
 * @returns {Set<string>}
 */
function collectImageUrls(content, urlFilter) {
  const urlSet = new Set();
  const shouldInclude = (url) =>
    Boolean(url) && !url.startsWith('data:image') && (!urlFilter || urlFilter(url));

  const { masked } = protectCodeTokens(content);

  // 1. Markdown images: ![alt](url)
  const mdImageRegex =
    /!\[((?:\\.|[^\]\\[\r\n])*)\]\(\s*<?([^\s)>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g;
  let match;
  while ((match = mdImageRegex.exec(masked)) !== null) {
    const url = match[2];
    if (shouldInclude(url)) {
      urlSet.add(url);
    }
  }

  // 2. HTML <img> tags: <img ... src="url" ...> (requires whitespace before src to avoid matching data-src)
  const htmlImgRegex = /<img\b[^>]*?\s+src=["']([^"']+)["'][^>]*>/gi;
  while ((match = htmlImgRegex.exec(masked)) !== null) {
    const url = match[1].replace(/&amp;/gi, '&');
    if (shouldInclude(url)) {
      urlSet.add(url);
    }
  }

  return urlSet;
}

/**
 * Replaces remote/blob image URLs within markdown or HTML content with base64 Data URIs.
 * @param {string} content
 * @param {Function} [fetcher]
 * @param {{ budgetBytes?: number, urlFilter?: (url: string) => boolean, concurrency?: number, _budgetState?: { usedBytes: number }, _cache?: Map<string, string|null>, _budgetedUrls?: Set<string> }} [opts]
 * @returns {Promise<string>}
 */
export async function inlineImagesInContent(content, fetcher = fetchUrlAsDataUri, opts = {}) {
  if (!content || typeof content !== 'string') return content;

  const {
    budgetBytes = DEFAULT_INLINER_BUDGET_BYTES,
    urlFilter = null,
    concurrency = 4,
    _budgetState = { usedBytes: 0 },
    _cache = new Map(),
    _budgetedUrls = new Set(),
  } = opts || {};

  const urlSet = collectImageUrls(content, urlFilter);
  if (urlSet.size === 0) return content;

  const urls = Array.from(urlSet);
  const urlMap = new Map();

  for (let i = 0; i < urls.length; i += Math.max(1, concurrency)) {
    if (_budgetState.usedBytes >= budgetBytes) break;
    const batch = urls.slice(i, i + Math.max(1, concurrency));
    const results = await Promise.all(
      batch.map(async (url) => {
        if (_cache.has(url)) {
          return { url, dataUri: _cache.get(url), fromCache: true };
        }
        try {
          const dataUri = await fetcher(url);
          const valid = dataUri && typeof dataUri === 'string' && dataUri.startsWith('data:image')
            ? dataUri
            : null;
          _cache.set(url, valid);
          return { url, dataUri: valid, fromCache: false };
        } catch {
          _cache.set(url, null);
          return { url, dataUri: null, fromCache: false };
        }
      }),
    );

    for (const { url, dataUri, fromCache } of results) {
      if (!dataUri) continue;
      if (fromCache && _budgetedUrls.has(url)) {
        urlMap.set(url, dataUri);
        continue;
      }
      const estimatedSize = dataUri.length;
      if (_budgetState.usedBytes + estimatedSize > budgetBytes) {
        continue;
      }
      _budgetState.usedBytes += estimatedSize;
      _budgetedUrls.add(url);
      urlMap.set(url, dataUri);
    }
  }

  if (urlMap.size === 0) return content;

  const { masked, placeholders } = protectCodeTokens(content);

  // 1. Replace markdown images: ![alt](url)
  let updated = masked.replace(
    /!\[((?:\\.|[^\]\\[\r\n])*)\]\(\s*<?([^\s)>]+)>?((?:\s+["'][^"']*["'])?)\s*\)/g,
    (match, alt, url, title) => {
      const dataUri = urlMap.get(url);
      if (dataUri) {
        return `![${alt}](${dataUri}${title || ''})`;
      }
      return match;
    },
  );

  // 2. Replace HTML <img> tags: <img src="url">
  updated = updated.replace(
    /(<img\b[^>]*?\s+src=["'])([^"']+)(["'][^>]*>)/gi,
    (match, prefix, src, suffix) => {
      const dataUri = urlMap.get(src) || urlMap.get(src.replace(/&amp;/gi, '&'));
      if (dataUri) {
        return `${prefix}${dataUri}${suffix}`;
      }
      return match;
    },
  );

  return restoreCodeTokens(updated, placeholders);
}

/**
 * Inlines images across all messages in a conversation object.
 * @param {Object} conversation
 * @param {Function} [fetcher]
 * @param {{ budgetBytes?: number, urlFilter?: (url: string) => boolean, concurrency?: number }} [opts]
 * @returns {Promise<Object>}
 */
export async function inlineConversationImages(conversation, fetcher = fetchUrlAsDataUri, opts = {}) {
  if (!conversation || !Array.isArray(conversation.messages)) return conversation;

  const budgetState = { usedBytes: 0 };
  const cache = new Map();
  const budgetedUrls = new Set();
  const sharedOpts = {
    ...(opts || {}),
    _budgetState: budgetState,
    _cache: cache,
    _budgetedUrls: budgetedUrls,
  };

  for (const msg of conversation.messages) {
    if (msg && msg.content) {
      msg.content = await inlineImagesInContent(msg.content, fetcher, sharedOpts);
    }
  }

  return conversation;
}
