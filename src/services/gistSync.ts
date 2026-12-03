import { StudyStats, SyncPayload, UserProgress, VocabularyItem } from '../types/vocab';
import {
  getAllProgress,
  getAllVocabularies,
  getStats,
  saveProgressBatch,
  saveStats,
  upsertVocabularies,
} from './db';

const GIST_FILENAME = 'korean_vocab_sync.json';
const GITHUB_API = 'https://api.github.com/gists';

function mergeProgress(local: UserProgress[], remote: UserProgress[]): UserProgress[] {
  const map = new Map<string, UserProgress>();
  for (const item of local) {
    map.set(item.vocabId, item);
  }
  for (const item of remote) {
    const existing = map.get(item.vocabId);
    if (!existing || item.updatedAt > existing.updatedAt) {
      map.set(item.vocabId, item);
    }
  }
  return Array.from(map.values());
}

function mergeStats(local: StudyStats, remote: StudyStats): StudyStats {
  if (!remote.lastStudyDate) return local;
  if (!local.lastStudyDate) return remote;
  if (remote.lastStudyDate > local.lastStudyDate) return remote;
  if (local.lastStudyDate > remote.lastStudyDate) return local;
  return {
    lastStudyDate: local.lastStudyDate,
    streakDays: Math.max(local.streakDays, remote.streakDays),
  };
}

/**
 * Pull remote Gist data, merge with local IndexedDB, and push merged state back.
 * Auto-creates a private Gist if gistId is empty.
 */
export async function syncWithGitHubGist(
  token: string,
  gistId: string,
): Promise<{ gistId: string; vocabCount: number; syncedAt: number }> {
  if (!token.trim()) {
    throw new Error('請先於設定頁填入 GitHub Personal Access Token');
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };

  let targetGistId = gistId.trim();
  let remotePayload: SyncPayload | null = null;

  if (targetGistId) {
    const res = await fetch(`${GITHUB_API}/${targetGistId}`, { headers });
    if (!res.ok) {
      throw new Error(`讀取 Gist 失敗 (${res.status})`);
    }
    const data = await res.json();
    const file = data.files?.[GIST_FILENAME];
    if (file?.content) {
      try {
        remotePayload = JSON.parse(file.content) as SyncPayload;
      } catch {
        remotePayload = null;
      }
    }
  }

  const localProgress = await getAllProgress();
  const localStats = getStats();

  if (remotePayload) {
    if (Array.isArray(remotePayload.vocabularies)) {
      await upsertVocabularies(remotePayload.vocabularies);
    }
    const mergedProgress = mergeProgress(
      localProgress,
      Array.isArray(remotePayload.progress) ? remotePayload.progress : [],
    );
    await saveProgressBatch(mergedProgress);

    if (remotePayload.stats) {
      saveStats(mergeStats(localStats, remotePayload.stats));
    }
  }

  const finalVocabs: VocabularyItem[] = await getAllVocabularies();
  const finalProgress: UserProgress[] = await getAllProgress();
  const finalStats: StudyStats = getStats();

  const payload: SyncPayload = {
    version: 1,
    exportedAt: Date.now(),
    vocabularies: finalVocabs,
    progress: finalProgress,
    stats: finalStats,
  };

  const body = JSON.stringify({
    description: 'Korean Vocab PWA Sync Data',
    public: false,
    files: {
      [GIST_FILENAME]: {
        content: JSON.stringify(payload, null, 2),
      },
    },
  });

  if (!targetGistId) {
    const createRes = await fetch(GITHUB_API, { method: 'POST', headers, body });
    if (!createRes.ok) {
      throw new Error(`建立私人 Gist 失敗 (${createRes.status})`);
    }
    const created = await createRes.json();
    targetGistId = created.id as string;
  } else {
    const patchRes = await fetch(`${GITHUB_API}/${targetGistId}`, { method: 'PATCH', headers, body });
    if (!patchRes.ok) {
      throw new Error(`更新 Gist 失敗 (${patchRes.status})`);
    }
  }

  return {
    gistId: targetGistId,
    vocabCount: finalVocabs.length,
    syncedAt: Date.now(),
  };
}
