import React, { useMemo, useState } from 'react';
import {
  AppSettings,
  DEFAULT_CATEGORIES,
  PartOfSpeech,
  POS_LABELS,
  UserProgress,
  VocabularyItem,
} from '../types/vocab';
import { speakKorean } from '../services/speech';
import { BookmarkIcon, SpeakerIcon } from './Icons';

interface VocabLibraryViewProps {
  vocabularies: VocabularyItem[];
  progressMap: Map<string, UserProgress>;
  settings: AppSettings;
  onToggleFavorite: (vocabId: string) => Promise<void>;
  onUpdateMetadata: (vocabId: string, patch: { category?: string; sourceTag?: string }) => Promise<void>;
  onStartFilteredStudy: (words: VocabularyItem[]) => void;
}

export const VocabLibraryView: React.FC<VocabLibraryViewProps> = ({
  vocabularies,
  progressMap,
  settings,
  onToggleFavorite,
  onUpdateMetadata,
  onStartFilteredStudy,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('全部');
  const [selectedPos, setSelectedPos] = useState<PartOfSpeech | '全部'>('全部');
  const [selectedSource, setSelectedSource] = useState<string>('全部');
  const [stageFilter, setStageFilter] = useState<'all' | 'mc' | 'typing'>('all');

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState('');
  const [editSourceTag, setEditSourceTag] = useState('');
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);

  const allCategories = useMemo(() => {
    const set = new Set<string>([...DEFAULT_CATEGORIES, ...settings.customCategories]);
    for (const v of vocabularies) {
      set.add(v.category?.trim() || '未分類');
    }
    return Array.from(set);
  }, [vocabularies, settings.customCategories]);

  const allSources = useMemo(() => {
    const set = new Set<string>();
    for (const v of vocabularies) {
      if (v.sourceTag?.trim()) set.add(v.sourceTag.trim());
    }
    return Array.from(set);
  }, [vocabularies]);

  const favoriteCount = useMemo(
    () => vocabularies.filter((v) => progressMap.get(v.id)?.isFavorite).length,
    [vocabularies, progressMap],
  );

  const filteredVocabs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vocabularies
      .filter((v) => {
        const prog = progressMap.get(v.id);
        const cat = v.category?.trim() || '未分類';
        const src = v.sourceTag?.trim() || '';
        const passes = prog?.quizPassCount ?? 0;

        if (onlyFavorites && !prog?.isFavorite) return false;
        if (selectedCategory !== '全部' && cat !== selectedCategory) return false;
        if (selectedPos !== '全部' && v.partOfSpeech !== selectedPos) return false;
        if (selectedSource !== '全部' && src !== selectedSource) return false;
        if (stageFilter === 'mc' && passes >= settings.upgradeThreshold) return false;
        if (stageFilter === 'typing' && passes < settings.upgradeThreshold) return false;

        if (q) {
          const matchHangul = v.hangul.toLowerCase().includes(q);
          const matchMeaning = v.meaningZhTW.some((m) => m.toLowerCase().includes(q));
          const matchSource = src.toLowerCase().includes(q);
          if (!matchHangul && !matchMeaning && !matchSource) return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [
    vocabularies,
    progressMap,
    searchQuery,
    onlyFavorites,
    selectedCategory,
    selectedPos,
    selectedSource,
    stageFilter,
    settings.upgradeThreshold,
  ]);

  const handleToggleExpand = (word: VocabularyItem) => {
    if (expandedId === word.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(word.id);
    setEditCategory(word.category?.trim() || '未分類');
    setEditSourceTag(word.sourceTag?.trim() || '');
  };

  const handleSaveEdit = async (vocabId: string) => {
    await onUpdateMetadata(vocabId, {
      category: editCategory,
      sourceTag: editSourceTag,
    });
    setSavedNoticeId(vocabId);
    setTimeout(() => setSavedNoticeId(null), 2000);
  };

  return (
    <div className="space-y-4">
      <div className="pt-1 flex items-center justify-between">
        <div>
          <h1 className="font-serif-title text-xl font-semibold text-[#1F2A37]">字庫管理</h1>
          <p className="text-xs text-[#5B6775] mt-0.5 tabular-nums">
            共 {vocabularies.length} 字 · 已收藏 {favoriteCount} 字
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOnlyFavorites((v) => !v)}
          className={`btn-washi px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
            onlyFavorites
              ? 'bg-[#2E4762] text-[#FAF9F6]'
              : 'bg-[#FFFFFF] text-[#1F2A37]'
          }`}
        >
          <BookmarkIcon className="w-3.5 h-3.5" filled={onlyFavorites} />
          <span>僅看收藏</span>
        </button>
      </div>

      {/* 搜尋欄 */}
      <input
        type="text"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="搜尋韓文、中文釋義或來源標籤..."
        className="w-full px-3.5 py-2.5 bg-[#FFFFFF] border border-[#1F2A37] rounded-lg text-sm text-[#1F2A37] focus:outline-none"
      />

      {/* 主題分類膠囊列 */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {['全部', ...allCategories].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`px-3 py-1 rounded-full border border-[#1F2A37] text-xs whitespace-nowrap cursor-pointer transition-colors ${
              selectedCategory === cat
                ? 'bg-[#2E4762] text-[#FAF9F6]'
                : 'bg-[#FFFFFF] text-[#5B6775]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* 詞性篩選膠囊列 */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        <button
          type="button"
          onClick={() => setSelectedPos('全部')}
          className={`px-3 py-1 rounded-full border border-[#1F2A37] text-xs whitespace-nowrap cursor-pointer transition-colors ${
            selectedPos === '全部'
              ? 'bg-[#2E4762] text-[#FAF9F6]'
              : 'bg-[#FFFFFF] text-[#5B6775]'
          }`}
        >
          詞性：全部
        </button>
        {(Object.keys(POS_LABELS) as PartOfSpeech[]).map((pos) => (
          <button
            key={pos}
            type="button"
            onClick={() => setSelectedPos(pos)}
            className={`px-3 py-1 rounded-full border border-[#1F2A37] text-xs whitespace-nowrap cursor-pointer transition-colors ${
              selectedPos === pos
                ? 'bg-[#2E4762] text-[#FAF9F6]'
                : 'bg-[#FFFFFF] text-[#5B6775]'
            }`}
          >
            {POS_LABELS[pos]}
          </button>
        ))}
      </div>

      {/* 次要篩選：來源標籤 & 記憶階段 */}
      <div className="grid grid-cols-2 gap-2">
        <select
          value={selectedSource}
          onChange={(e) => setSelectedSource(e.target.value)}
          className="px-3 py-2 bg-[#FFFFFF] border border-[#1F2A37] rounded-md text-xs text-[#1F2A37]"
        >
          <option value="全部">來源：全部</option>
          {allSources.map((src) => (
            <option key={src} value={src}>
              來源：{src}
            </option>
          ))}
        </select>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value as 'all' | 'mc' | 'typing')}
          className="px-3 py-2 bg-[#FFFFFF] border border-[#1F2A37] rounded-md text-xs text-[#1F2A37]"
        >
          <option value="all">階段：全部</option>
          <option value="mc">四選一階段</option>
          <option value="typing">已升級拼寫</option>
        </select>
      </div>

      {/* 篩選結果與發起複習 */}
      <div className="flex items-center justify-between pt-1">
        <span className="text-xs text-[#5B6775] tabular-nums">符合 {filteredVocabs.length} 字</span>
        <button
          type="button"
          disabled={filteredVocabs.length === 0}
          onClick={() => onStartFilteredStudy(filteredVocabs)}
          className="btn-washi px-3.5 py-2 bg-[#2E4762] disabled:bg-[#CFD6DE] disabled:text-[#5B6775] text-[#FAF9F6] text-xs font-medium rounded-md cursor-pointer"
        >
          複習目前篩選 ({filteredVocabs.length})
        </button>
      </div>

      {/* 單字列表 */}
      {filteredVocabs.length === 0 ? (
        <div className="card-washi rounded-lg p-8 text-center text-xs text-[#5B6775]">
          沒有符合條件的單字
        </div>
      ) : (
        <div className="card-washi rounded-lg divide-y divide-[#E5E9EF] overflow-hidden">
          {filteredVocabs.map((word) => {
            const prog = progressMap.get(word.id);
            const isFav = Boolean(prog?.isFavorite);
            const isExpanded = expandedId === word.id;
            const passes = prog?.quizPassCount ?? 0;

            return (
              <div key={word.id} className="py-[18px] px-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => handleToggleExpand(word)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="text-[19px] font-bold text-[#1F2A37] leading-snug">
                        {word.hangul}
                      </span>
                      <span className="px-2 py-0.5 rounded-[4px] bg-[#EBF0F5] text-[#2E4762] text-xs font-semibold">
                        {POS_LABELS[word.partOfSpeech]}
                      </span>
                      <span className="text-xs text-[#8A94A0]">
                        · {word.category?.trim() || '未分類'}
                      </span>
                      {word.sourceTag && (
                        <span className="text-xs text-[#8A94A0]">· {word.sourceTag}</span>
                      )}
                    </div>
                    <p className="text-[15px] font-medium text-[#2B3645] mt-1.5">
                      {word.meaningZhTW.join('、')}
                    </p>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs text-[#5B6775] tabular-nums mr-1">
                      {passes}/{settings.upgradeThreshold}
                    </span>
                    <button
                      type="button"
                      aria-label={isFav ? '取消收藏' : '加入收藏'}
                      onClick={() => void onToggleFavorite(word.id)}
                      className={`btn-washi p-1.5 bg-[#FFFFFF] rounded cursor-pointer ${
                        isFav ? 'text-[#2E4762]' : 'text-[#5B6775]'
                      }`}
                    >
                      <BookmarkIcon className="w-4 h-4" filled={isFav} />
                    </button>
                    <button
                      type="button"
                      aria-label={`播放 ${word.hangul}`}
                      onClick={() => speakKorean(word.hangul, settings.speechRate, word.audioUrl)}
                      className="btn-washi p-1.5 bg-[#FFFFFF] rounded text-[#1F2A37] cursor-pointer"
                    >
                      <SpeakerIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="pt-3 border-t border-[#CFD6DE] space-y-3 text-xs">
                    <div className="space-y-1">
                      <span className="text-[#5B6775]">生活例句</span>
                      <p className="text-[#1F2A37]">{word.exampleSimple.ko}</p>
                      <p className="text-[#5B6775]">{word.exampleSimple.zh}</p>
                    </div>
                    {word.exampleOrigin && (
                      <div className="space-y-1">
                        <span className="text-[#5B6775]">原文章出處句</span>
                        <p className="text-[#1F2A37]">{word.exampleOrigin.ko}</p>
                        <p className="text-[#5B6775]">{word.exampleOrigin.zh}</p>
                      </div>
                    )}

                    {/* 手動歸納調整區 */}
                    <div className="p-3 bg-[#F7F6F2] border border-[#1F2A37] rounded space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[#5B6775] mb-1">主題分類</label>
                          <select
                            value={editCategory}
                            onChange={(e) => setEditCategory(e.target.value)}
                            className="w-full px-2 py-1.5 bg-[#FFFFFF] border border-[#1F2A37] rounded text-xs text-[#1F2A37]"
                          >
                            {allCategories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[#5B6775] mb-1">來源標籤</label>
                          <input
                            type="text"
                            value={editSourceTag}
                            onChange={(e) => setEditSourceTag(e.target.value)}
                            placeholder="例如：第3課"
                            className="w-full px-2 py-1.5 bg-[#FFFFFF] border border-[#1F2A37] rounded text-xs text-[#1F2A37]"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(word.id)}
                        className="btn-washi w-full py-1.5 bg-[#FFFFFF] rounded font-medium text-[#1F2A37] cursor-pointer"
                      >
                        {savedNoticeId === word.id ? '已儲存歸納變更' : '儲存分類與標籤'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
