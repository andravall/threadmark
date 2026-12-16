/**
 * Client-side Chat Archive Importer
 * Parses Threadmark export-v1 JSON, Open-WebUI JSON, ChatGPT conversations.json,
 * generic chat JSON, Markdown exports, and plain text transcripts into the
 * normalized Threadmark conversation shape.
 *
 * @typedef {{ role: string, content: string, thinking?: string, timestamp?: string|number }} ImportedMessage
 * @typedef {{ title: string, url: string, messages: ImportedMessage[], metadata: Record<string, any> }} ImportedConversation
 * @typedef {{ id: string, title: string, platform: string, messageCount: number, conversation: ImportedConversation }} ImportedArchiveEntry
 */

import {
  cleanGenerativeWidgetMarkup,
  protectCodeTokens,
  restoreCodeTokens,
} from '../../packages/decant-core/utils/widget-cleaner.js';
import { normalizeLatexMath } from '../../packages/decant-core/utils/latex-math.js';

function normalizeDisplayRole(rawRole, fallbackPlatform = 'Assistant') {
  const clean = String(rawRole || '').trim();
  const lower = clean.toLowerCase();
  if (!clean) return fallbackPlatform;
  if (lower === 'user' || lower === 'prompt' || lower === 'human' || lower === 'you') {
    return 'User';
  }
  if (lower === 'assistant' || lower === 'response' || lower === 'model' || lower === 'ai') {
    return fallbackPlatform && fallbackPlatform !== 'Imported' ? fallbackPlatform : 'Assistant';
  }
  return clean;
}

function buildEntry(id, title, platform, messages, extraMeta = {}, url = '') {
  const safeTitle = String(title || 'Imported Chat').trim() || 'Imported Chat';
  const safePlatform = String(platform || 'Imported').trim() || 'Imported';
  const normalizedMessages = (messages || [])
    .map((m) => ({
      role: normalizeDisplayRole(m.role, safePlatform),
      content: String(m.content || '').trim(),
      ...(m.thinking ? { thinking: String(m.thinking) } : {}),
      ...(m.timestamp !== undefined && m.timestamp !== null ? { timestamp: m.timestamp } : {}),
    }))
    .filter((m) => m.content.length > 0);

  return {
    id,
    title: safeTitle,
    platform: safePlatform,
    messageCount: normalizedMessages.length,
    conversation: {
      title: safeTitle,
      url: url || '',
      messages: normalizedMessages,
      metadata: {
        Source: safePlatform,
        Date: new Date().toLocaleString(),
        Method: 'Imported',
        ...extraMeta,
        ...(url ? { Link: url } : {}),
      },
    },
  };
}

function safeTimestampFromSeconds(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const ms = num > 1e12 ? num : num * 1000;
  if (Math.abs(ms) > 8.64e15) return undefined;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function extractChatGptMessagesFromList(rawList) {
  const messages = [];
  for (const msg of rawList) {
    if (!msg || msg.metadata?.is_visually_hidden_from_conversation === true) continue;
    const authorRole = msg.author?.role;
    if (!['user', 'assistant', 'tool'].includes(authorRole)) continue;

    const citeByRefId = {};
    const imageGroupMap = {};
    const asyncImages = {};
    for (const ref of msg.metadata?.content_references ?? []) {
      if (ref.matched_text && (ref.type === 'image_group' || ref.matched_text.includes('image_group'))) {
        imageGroupMap[ref.matched_text] = ref;
      }
      if (Array.isArray(ref.items)) {
        for (const it of ref.items) {
          const id = it?.ref_id || it?.turn_exchange_id;
          if (id && it?.url) {
            citeByRefId[id] = { attribution: it.attribution || it.title || 'Source', url: it.url };
          }
        }
      }
      for (const imgObj of Array.isArray(ref.images) ? ref.images : []) {
        const res = imgObj?.image_result || imgObj || {};
        const src = res.content_url || res.thumbnail_url || res.original_content_url || '';
        const q = (imgObj?.image_search_query || ref.query || res.title || '').trim().toLowerCase();
        if (src && q && !asyncImages[q]) asyncImages[q] = { url: src, title: res.title || q };
      }
    }
    for (const grp of msg.metadata?.search_result_groups ?? []) {
      for (const entry of grp?.entries ?? []) {
        const id = entry?.ref_id || entry?.turn_exchange_id;
        if (id && entry?.url) {
          citeByRefId[id] = { attribution: entry.attribution || grp.domain || entry.title || 'Source', url: entry.url };
        }
      }
    }

    const contentType = msg.content?.content_type;
    const allowProse = authorRole !== 'tool' && contentType !== 'code';
    const isThoughtMsg =
      msg.author?.name === 'thought' ||
      msg.recipient === 'thought' ||
      contentType === 'thought' ||
      contentType === 'thoughts';

    const parts = Array.isArray(msg.content?.parts) ? msg.content.parts : [];
    const textParts = [];
    const thoughtParts = [];

    if (Array.isArray(msg.content?.thoughts)) {
      for (const t of msg.content.thoughts) {
        if (t?.content || t?.summary) {
          thoughtParts.push(t.summary ? `**${t.summary}**\n${t.content || ''}` : t.content);
        }
      }
    }
    if (contentType === 'reasoning_recap' && typeof msg.content?.content === 'string') {
      thoughtParts.push(msg.content.content.trim());
    }

    for (const part of parts) {
      if (part && typeof part === 'object') {
        if (part.content_type === 'image_asset_pointer' && part.asset_pointer) {
          const ptr = String(part.asset_pointer);
          if (/^(?:https?:|data:image\/)/i.test(ptr)) {
            textParts.push(`![Image](${ptr})`);
          } else {
            const id = ptr.includes('://') ? ptr.split('://')[1] : ptr;
            textParts.push(`![Image](https://chatgpt.com/backend-api/estuary/content?id=${encodeURIComponent(id)})`);
          }
          continue;
        }
        if (part.image_url?.url) {
          textParts.push(`![Image](${part.image_url.url})`);
          continue;
        }
      }
      if (!allowProse) continue;
      if (typeof part === 'string' && part.trim()) {
        if (isThoughtMsg) thoughtParts.push(part.trim());
        else textParts.push(part.trim());
      } else if (part && typeof part === 'object' && typeof part.text === 'string' && part.text.trim()) {
        if (isThoughtMsg || part.content_type === 'thought') thoughtParts.push(part.text.trim());
        else textParts.push(part.text.trim());
      }
    }
    if (allowProse && textParts.length === 0 && typeof msg.content?.text === 'string' && msg.content.text.trim()) {
      textParts.push(msg.content.text.trim());
    }

    const cleanedThoughts = thoughtParts
      .map((t) => cleanGenerativeWidgetMarkup(t, { citeByRefId, imageGroupMap, asyncImages }))
      .filter(Boolean)
      .join('\n\n')
      .trim();
    const cleanedBody = textParts
      .map((t) =>
        normalizeLatexMath(
          cleanGenerativeWidgetMarkup(t, { citeByRefId, imageGroupMap, asyncImages }),
        ),
      )
      .filter(Boolean)
      .join('\n\n')
      .trim();

    let combined = '';
    if (cleanedThoughts) combined += `<think>\n${cleanedThoughts}\n</think>\n\n`;
    if (cleanedBody) combined += cleanedBody;
    combined = combined.trim();
    if (!combined) continue;

    const timestamp = safeTimestampFromSeconds(msg.create_time);
    messages.push({
      role: authorRole === 'user' ? 'User' : 'ChatGPT',
      content: combined,
      ...(cleanedThoughts ? { thinking: cleanedThoughts } : {}),
      ...(timestamp ? { timestamp } : {}),
    });
  }
  return messages;
}

function parseChatGptMappingEntry(item, index) {
  if (!item || typeof item !== 'object') return null;

  let rawMessages;
  if (item.mapping && typeof item.mapping === 'object') {
    const mapping = item.mapping;
    const path = [];
    let leafId = item.current_node;
    if (!leafId || !mapping[leafId]) {
      const leafCandidate = Object.values(mapping).find(
        (n) => n && (!Array.isArray(n.children) || n.children.length === 0) && n.message,
      );
      leafId = leafCandidate?.id || Object.keys(mapping).pop();
    }
    const visited = new Set();
    let cur = leafId;
    while (cur && mapping[cur] && !visited.has(cur)) {
      visited.add(cur);
      path.push(mapping[cur]);
      cur = mapping[cur].parent;
    }
    path.reverse();
    rawMessages = path.map((n) => n?.message).filter(Boolean);
  } else if (Array.isArray(item.messages)) {
    rawMessages = item.messages;
  } else {
    return null;
  }

  const messages = extractChatGptMessagesFromList(rawMessages);
  if (messages.length === 0) return null;
  return buildEntry(
    String(item.id || item.conversation_id || `gpt-${index}`),
    item.title || `ChatGPT Archive #${index + 1}`,
    'ChatGPT',
    messages,
  );
}

function parseOpenWebUiEntry(item, index) {
  const chatObj = item?.chat || item;
  const history = chatObj?.history;
  if (!history || !history.messages || typeof history.messages !== 'object') return null;

  const msgMap = history.messages;
  const ordered = [];
  const visited = new Set();

  let curId = history.currentId;
  if (curId && msgMap[curId]) {
    while (curId && msgMap[curId] && !visited.has(curId)) {
      visited.add(curId);
      ordered.push(msgMap[curId]);
      curId = msgMap[curId].parentId;
    }
    ordered.reverse();
  } else {
    ordered.push(
      ...Object.values(msgMap).sort((a, b) => Number(a?.timestamp || 0) - Number(b?.timestamp || 0)),
    );
  }

  const tag = Array.isArray(item?.meta?.tags) ? item.meta.tags[0] : '';
  const platformFromTag =
    typeof tag === 'string' && tag.startsWith('imported-') ? tag.slice('imported-'.length) : '';
  const platform =
    (Array.isArray(chatObj.models) && chatObj.models[0]) || platformFromTag || 'Open-WebUI';

function normalizeOpenWebUiContent(rawContent, files = [], reasoning = '') {
  const parts = [];
  if (typeof rawContent === 'string') {
    if (rawContent.trim()) parts.push(rawContent.trim());
  } else if (Array.isArray(rawContent)) {
    for (const part of rawContent) {
      if (typeof part === 'string' && part.trim()) {
        parts.push(part.trim());
      } else if (part && typeof part === 'object') {
        if (typeof part.text === 'string' && part.text.trim()) {
          parts.push(part.text.trim());
        } else if (part.type === 'image_url' && part.image_url?.url) {
          parts.push(`![Image](${part.image_url.url})`);
        } else if (part.url) {
          parts.push(`![Image](${part.url})`);
        }
      }
    }
  } else if (rawContent && typeof rawContent === 'object' && typeof rawContent.text === 'string') {
    if (rawContent.text.trim()) parts.push(rawContent.text.trim());
  }

  for (const file of Array.isArray(files) ? files : []) {
    const fileUrl = file?.url || file?.file?.path;
    const fileName = file?.name || file?.file?.filename || 'File';
    if (fileUrl) {
      if (/\.(?:png|jpe?g|gif|webp|svg)(?:\?|$)/i.test(fileUrl) || String(file?.type || '').startsWith('image')) {
        parts.push(`![${fileName}](${fileUrl})`);
      } else {
        parts.push(`[Attachment: ${fileName}](${fileUrl})`);
      }
    }
  }

  const body = parts.join('\n\n').trim();
  const cleanReasoning = typeof reasoning === 'string' ? reasoning.trim() : '';
  if (cleanReasoning && body) return `<think>\n${cleanReasoning}\n</think>\n\n${body}`;
  if (cleanReasoning) return `<think>\n${cleanReasoning}\n</think>`;
  return body;
}

  const messages = ordered
    .map((m) => {
      const rawRole = String(m?.role || '').toLowerCase();
      const role =
        rawRole === 'user'
          ? 'User'
          : rawRole === 'system'
            ? 'System'
            : rawRole === 'tool'
              ? 'Tool'
              : platform;
      const content = normalizeOpenWebUiContent(
        m?.content,
        m?.files,
        m?.reasoning_content || m?.thinking || '',
      );
      return {
        role,
        content,
        ...(m?.reasoning_content ? { thinking: String(m.reasoning_content).trim() } : {}),
        ...(m?.timestamp ? { timestamp: Number(m.timestamp) } : {}),
      };
    })
    .filter((m) => m.content.trim().length > 0);

  if (messages.length === 0) return null;
  return buildEntry(
    String(item.id || `ow-${index}`),
    chatObj.title || `Imported Chat #${index + 1}`,
    platform,
    messages,
  );
}

function parseV1Json(obj, index = 0) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.messages)) return null;
  const platform = obj.source?.platform || obj.metadata?.Source || 'Imported';
  const title = obj.source?.title || obj.title || obj.metadata?.Title || `Imported Chat #${index + 1}`;
  const url = obj.source?.url || obj.url || obj.metadata?.Link || '';
  const messages = obj.messages.map((m) => {
    let content = typeof m.content === 'string' ? m.content : String(m.content || '');
    let thinking = m.thinking;
    if (!thinking && content) {
      const thinkMatch = content.match(/<think>([\s\S]*?)<\/think>/i);
      if (thinkMatch) thinking = thinkMatch[1].trim();
    }
    return {
      role: m.displayRole || m.role || platform,
      content,
      ...(thinking ? { thinking } : {}),
      ...(m.timestamp !== undefined ? { timestamp: m.timestamp } : {}),
    };
  });
  if (messages.every((m) => !String(m.content || '').trim())) return null;
  return buildEntry(
    `v1-${index}`,
    title,
    platform,
    messages,
    obj.metadata && typeof obj.metadata === 'object' ? obj.metadata : {},
    url,
  );
}

function expandMarkdownReferenceImages(rawText) {
  const { masked, placeholders } = protectCodeTokens(String(rawText || ''));
  const refDefs = new Map();
  const stripped = masked
    .replace(/^\s*<!--\s*Image References\s*-->\s*$/gm, '')
    .replace(/^\s*\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s+["'(].*?["')])?\s*$/gm, (match, label, target) => {
      if (/^(?:data:image\/|https?:|blob:)/i.test(target)) {
        refDefs.set(label.trim().toLowerCase(), target.trim());
        return '';
      }
      return match;
    });

  if (refDefs.size === 0) return rawText;
  const expanded = stripped.replace(/!\[([^\]\n]*)\]\[([^\]\n]*)\]/g, (match, alt, refId) => {
    const target = refDefs.get((refId || alt).trim().toLowerCase());
    return target ? `![${alt}](${target})` : match;
  });
  return restoreCodeTokens(expanded, placeholders);
}

function parseMarkdownChat(rawText, filename) {
  const expanded = expandMarkdownReferenceImages(rawText);
  const lines = expanded.split(/\r?\n/);

  let title = filename ? filename.replace(/\.[^.]+$/, '') : 'Imported Markdown';
  let sourcePlatform = 'Markdown';
  let sourceLink = '';
  const extraMeta = {};

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  let currentRole = null;
  let currentBuf = [];
  const messages = [];
  const preambleBuf = [];

  const flushTurn = () => {
    if (!currentRole) return;
    const text = currentBuf.join('\n').trim();
    if (text) {
      messages.push({ role: currentRole, content: text });
    }
    currentBuf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmedLead = line.replace(/^[ ]{0,3}/, '');
    const fenceMatch = trimmedLead.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      const len = fenceMatch[1].length;
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
        fenceLen = len;
      } else if (ch === fenceChar && len >= fenceLen) {
        inFence = false;
      }
      if (currentRole) currentBuf.push(line);
      else preambleBuf.push(line);
      continue;
    }

    if (!inFence) {
      if (!currentRole) {
        const h1 = line.match(/^#\s+(.+)$/);
        if (h1 && i <= 15) {
          title = h1[1].trim();
          continue;
        }
        const metaMatch = line.match(/^\*\*([^:*]+):\*\*\s*(.+?)\s*$/);
        if (metaMatch && i <= 30) {
          const key = metaMatch[1].trim();
          const val = metaMatch[2].trim();
          if (/^source$/i.test(key)) sourcePlatform = val;
          else if (/^link$/i.test(key)) {
            const linkM = val.match(/^\[[^\]]+\]\(([^)]+)\)$/);
            sourceLink = linkM ? linkM[1] : val;
          } else if (!/^exported with$/i.test(key)) {
            extraMeta[key] = val;
          }
          continue;
        }
        if (/^##\s+Table of Contents\s*$/i.test(line)) {
          while (i + 1 < lines.length && lines[i + 1].trim() !== '') {
            i++;
          }
          continue;
        }
      }

      const turnHeading = line.match(
        /^#{2,3}\s+(Prompt|Response|User|Assistant|ChatGPT|Claude|Gemini|DeepSeek|Perplexity|Qwen|Mistral|Copilot|Grok|Meta AI|Dola|Duck\.ai|Lumo|Z\.ai|NotebookLM|Google AI Studio|Google Search AI|Chub|Joyland|Model|System|Tool)(?:\s*\[\d+\])?(?:\s*[—–-]\s*[^\n]+?)?\s*:?\s*$/i,
      );
      if (turnHeading) {
        flushTurn();
        const roleWord = turnHeading[1];
        currentRole =
          /^(?:prompt|user)$/i.test(roleWord)
            ? 'User'
            : /^response$/i.test(roleWord)
              ? sourcePlatform
              : roleWord;
        continue;
      }

      const inlineMarker = line.match(
        /^(?:\*\*\[(User|Assistant|ChatGPT|Claude|Gemini|DeepSeek|Perplexity|Qwen|Mistral|Copilot|Grok|Meta AI|Dola|Duck\.ai|Lumo|Z\.ai|Prompt|Response)\]:\*\*|\[(User|Assistant|ChatGPT|Claude|Gemini|DeepSeek|Perplexity|Qwen|Mistral|Copilot|Grok|Meta AI|Dola|Duck\.ai|Lumo|Z\.ai)\]:)\s*(.*)$/i,
      );
      if (inlineMarker) {
        flushTurn();
        const roleWord = inlineMarker[1] || inlineMarker[2];
        currentRole = /^(?:prompt|user)$/i.test(roleWord) ? 'User' : roleWord;
        if (inlineMarker[3]) currentBuf.push(inlineMarker[3]);
        continue;
      }
    }

    if (currentRole) currentBuf.push(line);
    else preambleBuf.push(line);
  }

  flushTurn();

  if (messages.length === 0) {
    const fallbackText = preambleBuf.join('\n').trim() || expanded.trim();
    if (!fallbackText) {
      throw new Error('Imported Markdown file contains no readable content.');
    }
    messages.push({ role: sourcePlatform || 'Assistant', content: fallbackText });
  }

  return buildEntry('md-0', title, sourcePlatform, messages, extraMeta, sourceLink);
}

function parsePlainTextChat(rawText, filename) {
  const lines = String(rawText || '').split(/\r?\n/);
  const messages = [];
  let currentRole = null;
  let currentBuf = [];

  const flush = () => {
    if (!currentRole) return;
    const text = currentBuf.join('\n').trim();
    if (text) messages.push({ role: currentRole, content: text });
    currentBuf = [];
  };

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const trimmedLead = line.replace(/^[ ]{0,3}/, '');
    const fenceMatch = trimmedLead.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      const len = fenceMatch[1].length;
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
        fenceLen = len;
      } else if (ch === fenceChar && len >= fenceLen) {
        inFence = false;
      }
      if (currentRole) currentBuf.push(line);
      continue;
    }
    if (!inFence) {
      const marker = line.match(
        /^(?:\[(User|Assistant|ChatGPT|Claude|Gemini|DeepSeek|Perplexity|Qwen|Mistral|Copilot|Grok|System)\]|(User|Assistant)):\s*(.*)$/i,
      );
      if (marker) {
        flush();
        currentRole = marker[1] || marker[2];
        if (marker[3]) currentBuf.push(marker[3]);
        continue;
      }
    }
    if (currentRole) currentBuf.push(line);
  }
  flush();

  if (messages.length === 0) {
    const clean = String(rawText || '').trim();
    if (!clean) throw new Error('Imported file is empty.');
    messages.push({ role: 'Assistant', content: clean });
  }

  const title = filename ? filename.replace(/\.[^.]+$/, '') : 'Imported Text';
  return buildEntry('txt-0', title, 'Imported', messages);
}

/**
 * Parses an imported chat file or archive text into one or more Workspace entries.
 *
 * @param {string} rawText
 * @param {string} [filename='imported-chat.txt']
 * @returns {{ format: string, entries: ImportedArchiveEntry[] }}
 */
export function parseImportedChatArchive(rawText, filename = 'imported-chat.txt') {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('Imported file is empty.');
  }
  if (rawText.includes('\u0000')) {
    throw new Error('Binary files are not supported. Use JSON, Markdown, or Text.');
  }

  const trimmed = rawText.trim();
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';

  if (ext === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const entries = [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const entry =
          parseV1Json(item, i) ||
          parseOpenWebUiEntry(item, i) ||
          parseChatGptMappingEntry(item, i);
        if (entry && entry.messageCount > 0) {
          entries.push(entry);
        }
      }
      if (entries.length > 0) {
        return { format: 'json', entries };
      }
    } catch (err) {
      if (ext === 'json') {
        throw new Error(`Invalid JSON chat file: ${(err && err.message) || 'parse failed'}`, {
          cause: err,
        });
      }
    }
  }

  if (
    ext === 'md' ||
    ext === 'markdown' ||
    /^#\s+/m.test(trimmed) ||
    /^##\s+(?:Prompt|Response|User|Assistant)/m.test(trimmed)
  ) {
    return { format: 'markdown', entries: [parseMarkdownChat(trimmed, filename)] };
  }

  return { format: 'text', entries: [parsePlainTextChat(trimmed, filename)] };
}

/**
 * Convenience parser when callers expect a single conversation.
 *
 * @param {string} rawText
 * @param {string} [filename]
 * @returns {ImportedConversation}
 */
export function parseImportedChatText(rawText, filename = 'imported-chat.txt') {
  const archive = parseImportedChatArchive(rawText, filename);
  if (!archive.entries.length) {
    throw new Error('No conversations found in imported file.');
  }
  return archive.entries[0].conversation;
}
