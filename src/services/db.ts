import {
  AppSettings,
  DEFAULT_SETTINGS,
  StudyStats,
  UserProgress,
  VocabularyItem,
} from '../types/vocab';
import { SEED_VOCABULARIES } from '../data/seedVocab';
import { TOPIK_VOCABULARIES } from '../data/topikVocab';

const DB_NAME = 'korean_vocab_db';
const DB_VERSION = 1;
const STORE_VOCAB = 'vocabularies';
const STORE_PROGRESS = 'progress';
const SETTINGS_KEY = 'korean_vocab_settings_v1';
const STATS_KEY = 'korean_vocab_stats_v1';
const SEED_VERSION_KEY = 'korean_vocab_seed_version_v1';
export const TOPIK_SEED_VERSION = 1;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_VOCAB)) {
        db.createObjectStore(STORE_VOCAB, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PROGRESS)) {
        db.createObjectStore(STORE_PROGRESS, { keyPath: 'vocabId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function putManyToStore<T>(storeName: string, items: T[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function initializeDBIfEmpty(): Promise<void> {
  const existing = await getAllVocabularies();
  if (existing.length === 0) {
    await putManyToStore(STORE_VOCAB, SEED_VOCABULARIES);
  }

  const installedVersion = Number(localStorage.getItem(SEED_VERSION_KEY) ?? '0');
  if (installedVersion < TOPIK_SEED_VERSION) {
    await upsertVocabularies([...SEED_VOCABULARIES, ...TOPIK_VOCABULARIES]);
    localStorage.setItem(SEED_VERSION_KEY, String(TOPIK_SEED_VERSION));
  }
}

export async function getAllVocabularies(): Promise<VocabularyItem[]> {
  return getAllFromStore<VocabularyItem>(STORE_VOCAB);
}

export async function getAllProgress(): Promise<UserProgress[]> {
  return getAllFromStore<UserProgress>(STORE_PROGRESS);
}

export async function saveProgress(item: UserProgress): Promise<void> {
  await putManyToStore(STORE_PROGRESS, [item]);
}

export async function saveProgressBatch(items: UserProgress[]): Promise<void> {
  await putManyToStore(STORE_PROGRESS, items);
}

/**
 * Insert or merge vocabularies without overwriting existing SRS progress.
 * Returns the number of newly added vocabularies.
 */
export async function upsertVocabularies(items: VocabularyItem[]): Promise<{ added: number; updated: number }> {
  const existing = await getAllVocabularies();
  const map = new Map(existing.map((v) => [v.id, v]));
  const toWrite: VocabularyItem[] = [];
  let added = 0;
  let updated = 0;

  for (const incoming of items) {
    const prev = map.get(incoming.id);
    if (!prev) {
      toWrite.push({
        ...incoming,
        category: incoming.category?.trim() || '未分類',
      });
      added++;
    } else if (incoming.updatedAt > prev.updatedAt || (!prev.exampleOrigin && incoming.exampleOrigin)) {
      toWrite.push({
        ...prev,
        ...incoming,
        category: incoming.category?.trim() || prev.category || '未分類',
        sourceTag: incoming.sourceTag?.trim() || prev.sourceTag,
        exampleOrigin: incoming.exampleOrigin ?? prev.exampleOrigin,
        createdAt: Math.min(prev.createdAt, incoming.createdAt),
        updatedAt: Math.max(prev.updatedAt, incoming.updatedAt),
      });
      updated++;
    }
  }

  await putManyToStore(STORE_VOCAB, toWrite);
  return { added, updated };
}

export async function updateVocabularyMetadata(
  vocabId: string,
  patch: { category?: string; sourceTag?: string },
): Promise<VocabularyItem | null> {
  const existing = await getAllVocabularies();
  const target = existing.find((v) => v.id === vocabId);
  if (!target) return null;

  const updated: VocabularyItem = {
    ...target,
    category: patch.category !== undefined ? patch.category.trim() || '未分類' : target.category,
    sourceTag: patch.sourceTag !== undefined ? patch.sourceTag.trim() || undefined : target.sourceTag,
    updatedAt: Date.now(),
  };
  await putManyToStore(STORE_VOCAB, [updated]);
  return updated;
}

export function getSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function getStats(): StudyStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return { streakDays: 0, lastStudyDate: null };
    return JSON.parse(raw) as StudyStats;
  } catch {
    return { streakDays: 0, lastStudyDate: null };
  }
}

export function saveStats(stats: StudyStats): void {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
}

export function recordTodayStudy(): StudyStats {
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const current = getStats();

  if (current.lastStudyDate === todayStr) {
    return current;
  }

  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

  const nextStats: StudyStats = {
    streakDays: current.lastStudyDate === yesterdayStr ? current.streakDays + 1 : 1,
    lastStudyDate: todayStr,
  };
  saveStats(nextStats);
  return nextStats;
}
