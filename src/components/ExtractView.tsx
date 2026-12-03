import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppSettings, DEFAULT_CATEGORIES, POS_LABELS, VocabularyItem } from '../types/vocab';
import { extractVocabWithGemini, parseVocabJsonInput } from '../services/geminiExtractor';
import { upsertVocabularies } from '../services/db';

interface ExtractViewProps {
  existingVocabs: VocabularyItem[];
  settings: AppSettings;
  onImported: () => Promise<void>;
}

export const ExtractView: React.FC<ExtractViewProps> = ({
  existingVocabs,
  settings,
  onImported,
}) => {
  const [mode, setMode] = useState<'article' | 'json'>('article');
  const [articleText, setArticleText] = useState('');
  const [manualSourceTag, setManualSourceTag] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [candidates, setCandidates] = useState<VocabularyItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const allCategories = useMemo(
    () => Array.from(new Set([...DEFAULT_CATEGORIES, ...settings.customCategories])),
    [settings.customCategories],
  );

  useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [loading]);

  const handleExtract = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setLoading(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    try {
      const items = await extractVocabWithGemini({
        articleText,
        existingVocabs,
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
        availableCategories: allCategories,
        manualSourceTag,
        signal: controller.signal,
      });
      setCandidates(items);
      setSelectedIds(new Set(items.map((i) => i.id)));
      if (items.length === 0) {
        setStatusMsg('文章中的實詞皆已收錄於字庫中。');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '萃取失敗');
    } finally {
      abortControllerRef.current = null;
      setLoading(false);
    }
  };

  const handleCancelExtract = () => {
    abortControllerRef.current?.abort();
  };

  const handleParseJson = () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const items = parseVocabJsonInput(jsonText, existingVocabs);
      setCandidates(items);
      setSelectedIds(new Set(items.map((i) => i.id)));
      if (items.length === 0) {
        setStatusMsg('沒有可匯入的新單字（可能皆已存在）。');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'JSON 解析失敗');
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const updateCandidateCategory = (id: string, category: string) => {
    setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, category } : c)));
  };

  const handleConfirmImport = async () => {
    const toImport = candidates.filter((c) => selectedIds.has(c.id));
    if (toImport.length === 0) return;

    const { added } = await upsertVocabularies(toImport);
    await onImported();
    setCandidates([]);
    setArticleText('');
    setManualSourceTag('');
    setJsonText('');
    setStatusMsg(`已匯入 ${added} 個新單字。`);
  };

  return (
    <div className="space-y-4">
      <div className="pt-1">
        <h1 className="font-serif-title text-xl font-semibold text-[#1F2A37]">文章萃取單字</h1>
        <p className="text-xs text-[#5B6775] mt-1 tabular-nums">
          比對現有 {existingVocabs.length} 字排除重複，自動還原為基本形
        </p>
      </div>

      {/* 切換模式：Gemini 文章萃取 / 貼上 JSON */}
      <div className="grid grid-cols-2 card-washi rounded-md p-1 gap-1">
        <button
          type="button"
          onClick={() => setMode('article')}
          className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
            mode === 'article' ? 'bg-[#2E4762] text-[#FAF9F6]' : 'text-[#5B6775]'
          }`}
        >
          貼上文章 (Gemini)
        </button>
        <button
          type="button"
          onClick={() => setMode('json')}
          className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
            mode === 'json' ? 'bg-[#2E4762] text-[#FAF9F6]' : 'text-[#5B6775]'
          }`}
        >
          貼上 Skill JSON
        </button>
      </div>

      {mode === 'article' ? (
        <div className="space-y-3">
          <input
            type="text"
            value={manualSourceTag}
            onChange={(e) => setManualSourceTag(e.target.value)}
            placeholder="來源標籤（選填，例如：第3課；留空則由 AI 自動歸納）"
            className="w-full px-3.5 py-2.5 bg-[#FFFFFF] border border-[#1F2A37] rounded-lg text-xs text-[#1F2A37] focus:outline-none"
          />
          <textarea
            rows={6}
            value={articleText}
            onChange={(e) => setArticleText(e.target.value)}
            placeholder="在此貼上韓文文章或對話段落..."
            className="w-full p-3.5 bg-[#FFFFFF] border border-[#1F2A37] rounded-lg text-sm text-[#1F2A37] leading-relaxed focus:outline-none"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleExtract()}
              className="btn-washi flex-1 py-3 bg-[#2E4762] disabled:bg-[#CFD6DE] disabled:text-[#5B6775] text-[#FAF9F6] text-sm font-medium rounded-md tabular-nums cursor-pointer"
            >
              {loading ? `正在分析文章 (${elapsedSec}s)...` : '開始萃取新單字'}
            </button>
            {loading && (
              <button
                type="button"
                onClick={handleCancelExtract}
                className="btn-washi px-4 py-3 bg-[#FFFFFF] text-xs font-medium text-[#1F2A37] rounded-md cursor-pointer"
              >
                取消
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <textarea
            rows={6}
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            placeholder="貼上由電腦端 Antigravity Skill 產出的 JSON 陣列..."
            className="w-full p-3.5 bg-[#FFFFFF] border border-[#1F2A37] rounded-lg text-xs font-mono text-[#1F2A37] leading-relaxed focus:outline-none"
          />
          <button
            type="button"
            onClick={handleParseJson}
            className="btn-washi w-full py-3 bg-[#2E4762] text-[#FAF9F6] text-sm font-medium rounded-md cursor-pointer"
          >
            解析 JSON 預覽
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="card-washi p-3 border-[#B91C1C] rounded-lg text-xs text-[#B91C1C]">
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div className="card-washi p-3 rounded-lg text-xs text-[#2E4762]">
          {statusMsg}
        </div>
      )}

      {candidates.length > 0 && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between text-xs text-[#5B6775]">
            <span>已選取 {selectedIds.size} / {candidates.length} 筆新單字</span>
            <button
              type="button"
              onClick={() => void handleConfirmImport()}
              className="btn-washi px-3 py-1 bg-[#2E4762] text-[#FAF9F6] rounded text-xs font-medium cursor-pointer"
            >
              確認匯入字庫
            </button>
          </div>
          <div className="card-washi rounded-lg divide-y divide-[#CFD6DE] overflow-hidden">
            {candidates.map((item) => {
              const checked = selectedIds.has(item.id);
              return (
                <div key={item.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => toggleSelect(item.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="text-sm font-medium text-[#1F2A37]">{item.hangul}</span>
                        <span className="text-xs text-[#5B6775]">{POS_LABELS[item.partOfSpeech]}</span>
                        {item.sourceTag && (
                          <span className="text-xs text-[#5B6775]">· {item.sourceTag}</span>
                        )}
                      </div>
                      <p className="text-xs text-[#5B6775] mt-0.5">{item.meaningZhTW.join('、')}</p>
                      <p className="text-xs text-[#1F2A37] mt-1">{item.exampleSimple.ko}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSelect(item.id)}
                      className={`text-xs font-medium shrink-0 cursor-pointer ${checked ? 'text-[#2E4762]' : 'text-[#5B6775]'}`}
                    >
                      {checked ? '已選取' : '略過'}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#5B6775]">分類：</span>
                    <select
                      value={item.category || '未分類'}
                      onChange={(e) => updateCandidateCategory(item.id, e.target.value)}
                      className="px-2 py-1 bg-[#F7F6F2] border border-[#1F2A37] rounded text-xs text-[#1F2A37]"
                    >
                      {allCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
