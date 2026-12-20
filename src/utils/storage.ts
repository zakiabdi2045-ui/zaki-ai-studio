import { ChatSession, StudioProject } from '../types/studio';

const PROJECTS_STORAGE_KEY = 'zaki_studio_projects_v3';
const ACTIVE_PROJECT_KEY = 'zaki_studio_active_project_v3';
const CHAT_SESSIONS_KEY = 'zaki_studio_chat_v1';
const IDB_NAME = 'zaki_ai_studio_media';
const IDB_STORE = 'blobs';

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveMediaBlob(key: string, blob: Blob): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful degradation if storage quota is reached
  }
}

export async function getMediaBlob(key: string): Promise<Blob | null> {
  try {
    const db = await openMediaDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function deleteMediaBlob(key: string): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore cleanup error
  }
}

export function loadProjectsFromStorage(): StudioProject[] | null {
  try {
    const raw = localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return (parsed as StudioProject[]).map((p) => ({
      ...p,
      textOverlays: Array.isArray(p.textOverlays) ? p.textOverlays : [],
      generatedDesigns: Array.isArray(p.generatedDesigns) ? p.generatedDesigns : [],
    }));
  } catch {
    return null;
  }
}

export function saveProjectsToStorage(projects: StudioProject[]): void {
  try {
    // Strip ephemeral blob: URLs and bulky data:image strings before writing JSON;
    // IndexedDB keys rehydrate binaries cleanly on reload.
    const serializable = projects.map((p) => ({
      ...p,
      mediaLibrary: p.mediaLibrary.map((a) => ({
        ...a,
        src: a.src.startsWith('blob:') || a.src.startsWith('data:image/') ? '' : a.src,
      })),
      videoClips: p.videoClips.map((c) => ({
        ...c,
        src: c.src.startsWith('blob:') || c.src.startsWith('data:image/') ? '' : c.src,
      })),
      audioClips: p.audioClips.map((c) => ({
        ...c,
        src: c.src?.startsWith('blob:') ? '' : c.src,
      })),
      generatedDesigns: (p.generatedDesigns || []).map((d) => ({
        ...d,
        src: d.src.startsWith('blob:') || d.src.startsWith('data:image/') ? '' : d.src,
      })),
    }));
    localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // ignore quota error
  }
}

export function loadActiveProjectId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_PROJECT_KEY);
  } catch {
    return null;
  }
}

export function saveActiveProjectId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_PROJECT_KEY, id);
  } catch {
    // ignore
  }
}

export function loadChatSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(CHAT_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChatSession[]) : [];
  } catch {
    return [];
  }
}

export function saveChatSessions(sessions: ChatSession[]): void {
  try {
    const trimmed = sessions.slice(0, 20).map((s) => ({
      ...s,
      messages: s.messages.slice(-50).map((m) => ({
        ...m,
        audioUrl: m.audioUrl?.startsWith('blob:') ? undefined : m.audioUrl,
        imageUrl: m.imageUrl?.startsWith('blob:') || m.imageUrl?.startsWith('data:image/') ? undefined : m.imageUrl,
      })),
    }));
    localStorage.setItem(CHAT_SESSIONS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota error
  }
}

