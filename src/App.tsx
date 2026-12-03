import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AppSettings,
  StudyStats,
  SyncState,
  UserProgress,
  VocabularyItem,
} from './types/vocab';
import {
  getAllProgress,
  getAllVocabularies,
  getSettings,
  getStats,
  initializeDBIfEmpty,
  saveProgress,
  saveSettings,
  updateVocabularyMetadata,
} from './services/db';
import { getDueVocabularies, toggleFavoriteProgress } from './services/srs';
import { syncWithGitHubGist } from './services/gistSync';
import { TodayView } from './components/TodayView';
import { VocabLibraryView } from './components/VocabLibraryView';
import { StudySession } from './components/StudySession';
import { ExtractView } from './components/ExtractView';
import { SettingsView } from './components/SettingsView';
import { BookOpenIcon, ExtractIcon, HomeIcon, SettingsIcon } from './components/Icons';

type TabKey = 'today' | 'library' | 'extract' | 'settings';

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [vocabularies, setVocabularies] = useState<VocabularyItem[]>([]);
  const [progressList, setProgressList] = useState<UserProgress[]>([]);
  const [stats, setStats] = useState<StudyStats>(() => getStats());
  const [settings, setSettings] = useState<AppSettings>(() => getSettings());

  const [activeBatch, setActiveBatch] = useState<VocabularyItem[] | null>(null);
  const [filteredStudyPool, setFilteredStudyPool] = useState<VocabularyItem[] | null>(null);
  const [hasMoreDueAfterBatch, setHasMoreDueAfterBatch] = useState(false);

  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const loadLocalData = useCallback(async () => {
    await initializeDBIfEmpty();
    const [vocabs, progs] = await Promise.all([getAllVocabularies(), getAllProgress()]);
    setVocabularies(vocabs);
    setProgressList(progs);
    setStats(getStats());
  }, []);

  useEffect(() => {
    void loadLocalData().then(() => setReady(true));
  }, [loadLocalData]);

  const progressMap = useMemo(
    () => new Map(progressList.map((p) => [p.vocabId, p])),
    [progressList],
  );

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const handleTriggerSync = async () => {
    if (!navigator.onLine) {
      setSyncState('offline');
      setLastSyncMessage('目前無網路連線，已暫存於本機。');
      return;
    }
    setSyncState('syncing');
    setLastSyncMessage(null);
    try {
      const result = await syncWithGitHubGist(settings.githubToken, settings.gistId);
      if (result.gistId !== settings.gistId) {
        const updated = { ...settings, gistId: result.gistId };
        handleUpdateSettings(updated);
      }
      await loadLocalData();
      setSyncState('synced');
      setLastSyncMessage(`同步完成（共 ${result.vocabCount} 字）`);
    } catch (err) {
      setSyncState('error');
      setLastSyncMessage(err instanceof Error ? err.message : '同步失敗');
    }
  };

  const startNextBatch = (customPool?: VocabularyItem[]) => {
    const pool = customPool ?? filteredStudyPool;
    if (pool) {
      if (pool.length === 0) {
        setActiveBatch(null);
        setFilteredStudyPool(null);
        return;
      }
      const batch = pool.slice(0, settings.batchSize);
      const remaining = pool.slice(settings.batchSize);
      setFilteredStudyPool(remaining);
      setHasMoreDueAfterBatch(remaining.length > 0);
      setActiveBatch(batch);
      return;
    }

    const due = getDueVocabularies(vocabularies, progressList);
    if (due.length === 0) {
      setActiveBatch(null);
      return;
    }
    const batch = due.slice(0, settings.batchSize);
    setHasMoreDueAfterBatch(due.length > settings.batchSize);
    setActiveBatch(batch);
  };

  const handleToggleFavorite = async (vocabId: string) => {
    const updated = toggleFavoriteProgress(progressMap.get(vocabId), vocabId);
    await saveProgress(updated);
    handleProgressUpdated(updated);
  };

  const handleUpdateMetadata = async (
    vocabId: string,
    patch: { category?: string; sourceTag?: string },
  ) => {
    const updated = await updateVocabularyMetadata(vocabId, patch);
    if (updated) {
      setVocabularies((prev) => prev.map((v) => (v.id === vocabId ? updated : v)));
    }
  };

  const handleProgressUpdated = (updated: UserProgress) => {
    setProgressList((prev) => {
      const exists = prev.some((p) => p.vocabId === updated.vocabId);
      if (exists) {
        return prev.map((p) => (p.vocabId === updated.vocabId ? updated : p));
      }
      return [...prev, updated];
    });
    setStats(getStats());
  };

  const handleFinishSession = (continueNext: boolean) => {
    if (continueNext) {
      startNextBatch();
    } else {
      setActiveBatch(null);
      setFilteredStudyPool(null);
      if (settings.githubToken.trim() && navigator.onLine) {
        void handleTriggerSync();
      }
    }
  };

  if (!ready) {
    return (
      <div className="min-h-screen bg-[#F7F6F2] flex items-center justify-center text-xs text-[#5B6775]">
        載入中...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F6F2] text-[#1F2A37] flex flex-col max-w-md mx-auto">
      {/* 頂部極簡同步狀態列 */}
      <header className="px-5 pt-3 pb-1 flex items-center justify-between text-xs text-[#5B6775]">
        <span className="font-serif-title text-[#1F2A37] font-medium">韓文單字</span>
        <div className="flex items-center gap-1.5">
          <span>
            {syncState === 'syncing'
              ? '同步中'
              : syncState === 'synced'
                ? 'Gist 已同步'
                : syncState === 'offline'
                  ? '離線模式'
                  : '本機模式'}
          </span>
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              syncState === 'synced'
                ? 'bg-[#2E4762]'
                : syncState === 'error'
                  ? 'bg-[#B91C1C]'
                  : 'bg-[#CFD6DE]'
            }`}
          />
        </div>
      </header>

      {/* 主內容區 */}
      <main className="flex-1 px-5 py-3 pb-24">
        {activeBatch ? (
          <StudySession
            key={activeBatch.map((w) => w.id).join(',')}
            batchWords={activeBatch}
            allVocabularies={vocabularies}
            progressMap={progressMap}
            settings={settings}
            onProgressUpdated={handleProgressUpdated}
            onToggleFavorite={handleToggleFavorite}
            onFinishSession={handleFinishSession}
            hasMoreDueAfterBatch={hasMoreDueAfterBatch}
          />
        ) : activeTab === 'today' ? (
          <TodayView
            vocabularies={vocabularies}
            progressList={progressList}
            stats={stats}
            settings={settings}
            onToggleFavorite={handleToggleFavorite}
            onStartStudy={() => {
              setFilteredStudyPool(null);
              startNextBatch();
            }}
          />
        ) : activeTab === 'library' ? (
          <VocabLibraryView
            vocabularies={vocabularies}
            progressMap={progressMap}
            settings={settings}
            onToggleFavorite={handleToggleFavorite}
            onUpdateMetadata={handleUpdateMetadata}
            onStartFilteredStudy={(words) => startNextBatch(words)}
          />
        ) : activeTab === 'extract' ? (
          <ExtractView
            existingVocabs={vocabularies}
            settings={settings}
            onImported={loadLocalData}
          />
        ) : (
          <SettingsView
            settings={settings}
            syncState={syncState}
            lastSyncMessage={lastSyncMessage}
            vocabularies={vocabularies}
            onUpdateSettings={handleUpdateSettings}
            onTriggerSync={handleTriggerSync}
          />
        )}
      </main>

      {/* 底部導覽列（學習進行中隱藏以保持專注） */}
      {!activeBatch && (
        <nav className="fixed bottom-0 left-0 right-0 max-w-md mx-auto border-t border-[#1F2A37] bg-[#FFFFFF] px-4 pt-2.5 pb-safe flex items-center justify-around">
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className={`flex flex-col items-center gap-1 cursor-pointer ${
              activeTab === 'today' ? 'text-[#2E4762] font-medium' : 'text-[#5B6775]'
            }`}
          >
            <HomeIcon />
            <span className="text-xs">學習</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className={`flex flex-col items-center gap-1 cursor-pointer ${
              activeTab === 'library' ? 'text-[#2E4762] font-medium' : 'text-[#5B6775]'
            }`}
          >
            <BookOpenIcon />
            <span className="text-xs">字庫</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('extract')}
            className={`flex flex-col items-center gap-1 cursor-pointer ${
              activeTab === 'extract' ? 'text-[#2E4762] font-medium' : 'text-[#5B6775]'
            }`}
          >
            <ExtractIcon />
            <span className="text-xs">萃取</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`flex flex-col items-center gap-1 cursor-pointer ${
              activeTab === 'settings' ? 'text-[#2E4762] font-medium' : 'text-[#5B6775]'
            }`}
          >
            <SettingsIcon />
            <span className="text-xs">設定</span>
          </button>
        </nav>
      )}
    </div>
  );
}

export default App;
