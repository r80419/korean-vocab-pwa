import React, { useState } from 'react';
import { AppSettings, DEFAULT_CATEGORIES, SyncState, VocabularyItem } from '../types/vocab';
import { testGeminiConnection } from '../services/geminiExtractor';
import { getKoreanVoiceStatus, speakKorean } from '../services/speech';

interface SettingsViewProps {
  settings: AppSettings;
  syncState: SyncState;
  lastSyncMessage: string | null;
  vocabularies: VocabularyItem[];
  onUpdateSettings: (next: AppSettings) => void;
  onTriggerSync: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  syncState,
  lastSyncMessage,
  vocabularies,
  onUpdateSettings,
  onTriggerSync,
}) => {
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [testingApi, setTestingApi] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [speechTestResult, setSpeechTestResult] = useState<string | null>(null);

  const handleTestSpeech = () => {
    const status = getKoreanVoiceStatus();
    const voiceLabel = status.koreanVoiceName ?? `未偵測到韓文語音 (總語音數 ${status.voiceCount})`;
    setSpeechTestResult(`已送出測試（${voiceLabel}）...`);
    speakKorean('안녕하세요', settings.speechRate, undefined, {
      onStart: () => {
        setSpeechTestResult(`播放中（${voiceLabel}）`);
      },
      onError: (msg) => {
        setSpeechTestResult(`${msg}｜${voiceLabel}`);
      },
    });
  };

  const handleTestGemini = async () => {
    setTestingApi(true);
    setApiTestResult(null);
    try {
      const { latencyMs, usedModel, fellBack } = await testGeminiConnection(
        settings.geminiApiKey,
        settings.geminiModel,
      );
      setApiTestResult({
        ok: true,
        text: fellBack
          ? `主模型忙線，已自動切換 ${usedModel} 連線成功（${latencyMs} ms）`
          : `連線正常（${usedModel} · ${latencyMs} ms）`,
      });
    } catch (err) {
      setApiTestResult({
        ok: false,
        text: err instanceof Error ? err.message : '連線失敗',
      });
    } finally {
      setTestingApi(false);
    }
  };

  const updateField = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  const handleAddCategory = () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed) return;
    const exists =
      (DEFAULT_CATEGORIES as readonly string[]).includes(trimmed) ||
      settings.customCategories.includes(trimmed);
    if (!exists) {
      updateField('customCategories', [...settings.customCategories, trimmed]);
    }
    setNewCategoryInput('');
  };

  const handleRemoveCategory = (cat: string) => {
    updateField(
      'customCategories',
      settings.customCategories.filter((c) => c !== cat),
    );
  };

  const handleCopyExistingWords = async () => {
    const list = vocabularies.map((v) => `${v.hangul}(${v.partOfSpeech})`).join(', ');
    await navigator.clipboard.writeText(list);
    setCopiedMsg(`已複製 ${vocabularies.length} 筆清單`);
    setTimeout(() => setCopiedMsg(null), 2500);
  };

  const handleDownloadBackup = () => {
    const blob = new Blob([JSON.stringify(vocabularies, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `korean-vocab-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="pt-1">
        <h1 className="font-serif-title text-xl font-semibold text-[#1F2A37]">設定</h1>
      </div>

      {/* 學習參數 */}
      <div className="card-washi rounded-lg divide-y divide-[#CFD6DE] overflow-hidden">
        <div className="p-4 flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-[#1F2A37]">微批次單字數</div>
            <div className="text-xs text-[#5B6775]">看幾個字後觸發小考</div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => updateField('batchSize', Math.max(1, settings.batchSize - 1))}
              className="btn-washi px-2.5 py-1 bg-[#FFFFFF] rounded text-sm text-[#1F2A37] cursor-pointer"
            >
              -
            </button>
            <span className="px-2 py-1 text-sm font-medium tabular-nums">
              {settings.batchSize}
            </span>
            <button
              type="button"
              onClick={() => updateField('batchSize', Math.min(10, settings.batchSize + 1))}
              className="btn-washi px-2.5 py-1 bg-[#FFFFFF] rounded text-sm text-[#1F2A37] cursor-pointer"
            >
              +
            </button>
          </div>
        </div>

        <div className="p-4 flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-[#1F2A37]">拼寫升級門檻</div>
            <div className="text-xs text-[#5B6775]">累積答對幾次轉為拼寫題</div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => updateField('upgradeThreshold', Math.max(1, settings.upgradeThreshold - 1))}
              className="btn-washi px-2.5 py-1 bg-[#FFFFFF] rounded text-sm text-[#1F2A37] cursor-pointer"
            >
              -
            </button>
            <span className="px-2 py-1 text-sm font-medium tabular-nums">
              {settings.upgradeThreshold} 次
            </span>
            <button
              type="button"
              onClick={() => updateField('upgradeThreshold', Math.min(10, settings.upgradeThreshold + 1))}
              className="btn-washi px-2.5 py-1 bg-[#FFFFFF] rounded text-sm text-[#1F2A37] cursor-pointer"
            >
              +
            </button>
          </div>
        </div>

        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-[#1F2A37]">語音朗讀速度</div>
              <div className="text-xs text-[#5B6775]">調整韓文發音語速</div>
            </div>
            <div className="flex items-center gap-1.5">
              {[0.75, 1.0].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => updateField('speechRate', rate)}
                  className={`btn-washi px-3 py-1 rounded text-xs font-medium tabular-nums cursor-pointer ${
                    settings.speechRate === rate
                      ? 'bg-[#2E4762] text-[#FAF9F6]'
                      : 'bg-[#FFFFFF] text-[#1F2A37]'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={handleTestSpeech}
            className="btn-washi w-full py-2 bg-[#FFFFFF] rounded text-xs font-medium text-[#1F2A37] cursor-pointer"
          >
            測試韓文發音（안녕하세요）
          </button>
          {speechTestResult && (
            <p className="text-xs text-[#5B6775]">{speechTestResult}</p>
          )}
        </div>
      </div>

      {/* 自訂主題分類 */}
      <div className="card-washi rounded-lg p-4 space-y-3">
        <div>
          <div className="text-sm font-medium text-[#1F2A37]">自訂主題分類</div>
          <div className="text-xs text-[#5B6775] mt-0.5">新增後可於文章萃取與字庫分類中選用</div>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={newCategoryInput}
            onChange={(e) => setNewCategoryInput(e.target.value)}
            placeholder="例如：TOPIK 中級、韓劇台詞"
            className="flex-1 px-3 py-2 bg-[#F7F6F2] border border-[#1F2A37] rounded text-xs text-[#1F2A37]"
          />
          <button
            type="button"
            onClick={handleAddCategory}
            className="btn-washi px-3.5 py-2 bg-[#2E4762] text-[#FAF9F6] rounded text-xs font-medium cursor-pointer"
          >
            新增
          </button>
        </div>
        {settings.customCategories.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {settings.customCategories.map((cat) => (
              <span
                key={cat}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#1F2A37] bg-[#F7F6F2] rounded text-xs text-[#1F2A37]"
              >
                <span>{cat}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveCategory(cat)}
                  className="text-[#5B6775] hover:text-[#B91C1C] cursor-pointer"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Gemini API 設定 */}
      <div className="card-washi rounded-lg p-4 space-y-3">
        <div className="text-sm font-medium text-[#1F2A37]">Gemini API 設定</div>
        <div className="space-y-1.5">
          <label className="block text-xs text-[#5B6775]">模型名稱</label>
          <select
            value={settings.geminiModel}
            onChange={(e) => updateField('geminiModel', e.target.value)}
            className="w-full px-3 py-2 bg-[#F7F6F2] border border-[#1F2A37] rounded text-xs text-[#1F2A37]"
          >
            <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (預設推薦)</option>
            <option value="gemini-3.8-flash">gemini-3.8-flash (遇 503 自動降級 3.5)</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs text-[#5B6775]">API Key（僅存於本機）</label>
          <input
            type="password"
            value={settings.geminiApiKey}
            onChange={(e) => updateField('geminiApiKey', e.target.value)}
            placeholder="AIzaSy..."
            className="w-full px-3 py-2 bg-[#F7F6F2] border border-[#1F2A37] rounded text-xs text-[#1F2A37]"
          />
        </div>
        <button
          type="button"
          disabled={testingApi}
          onClick={() => void handleTestGemini()}
          className="btn-washi w-full py-2 bg-[#FFFFFF] rounded text-xs font-medium text-[#1F2A37] disabled:text-[#5B6775] cursor-pointer"
        >
          {testingApi ? '測試中...' : '測試 Gemini API 連線'}
        </button>
        {apiTestResult && (
          <p className={`text-xs tabular-nums ${apiTestResult.ok ? 'text-[#2E4762]' : 'text-[#B91C1C]'}`}>
            {apiTestResult.text}
          </p>
        )}
      </div>

      {/* GitHub Gist 跨裝置同步 */}
      <div className="card-washi rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-[#1F2A37]">GitHub Gist 跨裝置同步</span>
          <span className="text-xs text-[#5B6775]">
            {syncState === 'syncing' ? '同步中...' : syncState === 'synced' ? '已同步' : '未同步'}
          </span>
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs text-[#5B6775]">Personal Access Token (需勾選 gist 權限)</label>
          <input
            type="password"
            value={settings.githubToken}
            onChange={(e) => updateField('githubToken', e.target.value)}
            placeholder="ghp_..."
            className="w-full px-3 py-2 bg-[#F7F6F2] border border-[#1F2A37] rounded text-xs text-[#1F2A37]"
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs text-[#5B6775]">Gist ID（留空則首次同步自動建立私人 Gist）</label>
          <input
            type="text"
            value={settings.gistId}
            onChange={(e) => updateField('gistId', e.target.value)}
            placeholder="選填，跨裝置貼上同一組 ID"
            className="w-full px-3 py-2 bg-[#F7F6F2] border border-[#1F2A37] rounded text-xs text-[#1F2A37]"
          />
        </div>
        <button
          type="button"
          disabled={syncState === 'syncing'}
          onClick={() => void onTriggerSync()}
          className="btn-washi w-full py-2.5 bg-[#FFFFFF] rounded text-xs font-medium text-[#1F2A37] cursor-pointer"
        >
          {syncState === 'syncing' ? '同步中...' : '立即同步'}
        </button>
        {lastSyncMessage && <p className="text-xs text-[#5B6775]">{lastSyncMessage}</p>}
      </div>

      {/* 備份與 Skill 輔助 */}
      <div className="card-washi rounded-lg p-4 space-y-2.5">
        <div className="text-sm font-medium text-[#1F2A37]">資料管理</div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleCopyExistingWords()}
            className="btn-washi py-2 px-3 bg-[#FFFFFF] rounded text-xs font-medium text-[#1F2A37] cursor-pointer"
          >
            {copiedMsg ?? '複製已收錄清單'}
          </button>
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="btn-washi py-2 px-3 bg-[#FFFFFF] rounded text-xs font-medium text-[#1F2A37] cursor-pointer"
          >
            匯出 JSON 備份
          </button>
        </div>
      </div>
    </div>
  );
};
