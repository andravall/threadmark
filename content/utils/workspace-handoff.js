/**
 * Workspace Handoff Store
 * Persists large previewConversation payloads (including inlined images) inside
 * extension-origin IndexedDB so Chrome's shared 10 MB chrome.storage.local quota
 * is protected, with seamless fallback to chrome.storage.local when IndexedDB is unavailable.
 */

const IDB_NAME = 'threadmark_workspace';
const IDB_VERSION = 1;
const IDB_STORE = 'handoff';
const IDB_KEY = 'active_preview';

const HANDOFF_META_KEYS = [
  'previewHandoffSource',
  'previewOriginSource',
  'previewConversation',
  'previewContent',
  'previewTitle',
  'previewFilename',
  'previewFormat',
  'previewTheme',
  'autoPrint',
  'autoDownloadPng',
  'highQualityPng',
  'splitLongPng',
  'includeImages',
  'includeThinking',
  'openImportPicker',
  'previewArchiveEntries',
];

function openWorkspaceDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined' || !indexedDB?.open) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

async function writeIdbPayload(payload) {
  const db = await openWorkspaceDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(payload, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    });
  } finally {
    db.close();
  }
}

async function readIdbPayload() {
  const db = await openWorkspaceDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
  } finally {
    db.close();
  }
}

/**
 * Saves a Workspace handoff payload cleanly without duplicating previewContent
 * when previewConversation is present.
 *
 * @param {Record<string, any>} payload
 * @returns {Promise<void>}
 */
export async function saveWorkspacePayload(payload) {
  const normalized = { ...payload };
  if (
    !normalized.previewOriginSource &&
    normalized.previewHandoffSource &&
    normalized.previewHandoffSource !== 'idb' &&
    normalized.previewHandoffSource !== 'storage'
  ) {
    normalized.previewOriginSource = normalized.previewHandoffSource;
  }
  delete normalized.previewHandoffSource;
  if (normalized.previewConversation) {
    delete normalized.previewContent;
  }

  let storedInIdb = false;
  if (typeof indexedDB !== 'undefined' && indexedDB?.open) {
    try {
      await writeIdbPayload({ ...normalized, updatedAt: Date.now() });
      storedInIdb = true;
    } catch {
      storedInIdb = false;
    }
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const staleKeys = HANDOFF_META_KEYS.filter(
      (k) => k !== 'previewHandoffSource' && !(k in normalized),
    );
    if (storedInIdb) {
      const omitKeys = new Set(['previewConversation', 'previewContent', 'previewArchiveEntries']);
      const metaOnly = Object.fromEntries(
        Object.entries(normalized).filter(([k]) => !omitKeys.has(k)),
      );
      await chrome.storage.local
        .remove([...new Set([...staleKeys, 'previewConversation', 'previewContent', 'previewArchiveEntries'])])
        .catch(() => {});
      await chrome.storage.local.set({
        ...metaOnly,
        previewHandoffSource: 'idb',
      });
    } else {
      await chrome.storage.local
        .remove([...new Set([...staleKeys, 'previewContent'])])
        .catch(() => {});
      await chrome.storage.local.set({
        ...normalized,
        previewHandoffSource: 'storage',
      });
    }
  }
}

/**
 * Loads the active Workspace handoff payload from IndexedDB or chrome.storage.local.
 *
 * @returns {Promise<Record<string, any> | null>}
 */
export async function loadWorkspacePayload() {
  let localMeta = {};
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    try {
      localMeta = (await chrome.storage.local.get(HANDOFF_META_KEYS)) || {};
    } catch {
      localMeta = {};
    }
  }

  if (typeof indexedDB !== 'undefined' && indexedDB?.open && localMeta.previewHandoffSource === 'idb') {
    try {
      const idbData = await readIdbPayload();
      if (idbData && typeof idbData === 'object') {
        return {
          ...idbData,
          ...localMeta,
          previewConversation: idbData.previewConversation || localMeta.previewConversation || null,
          previewArchiveEntries:
            idbData.previewArchiveEntries || localMeta.previewArchiveEntries || null,
        };
      }
    } catch {
      // fall back to chrome.storage.local
    }
  }

  if (
    localMeta.previewConversation ||
    localMeta.previewContent ||
    localMeta.openImportPicker
  ) {
    return localMeta;
  }

  if (typeof indexedDB !== 'undefined' && indexedDB?.open) {
    try {
      return await readIdbPayload();
    } catch {
      return null;
    }
  }

  return null;
}
