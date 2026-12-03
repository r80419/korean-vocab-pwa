import React from 'react';
import { AppSettings, POS_LABELS, StudyStats, UserProgress, VocabularyItem } from '../types/vocab';
import { getDueVocabularies } from '../services/srs';
import { speakKorean } from '../services/speech';
import { BookmarkIcon, SpeakerIcon } from './Icons';

interface TodayViewProps {
  vocabularies: VocabularyItem[];
  progressList: UserProgress[];
  stats: StudyStats;
  settings: AppSettings;
  onToggleFavorite: (vocabId: string) => Promise<void>;
  onStartStudy: () => void;
}

export const TodayView: React.FC<TodayViewProps> = ({
  vocabularies,
  progressList,
  stats,
  settings,
  onToggleFavorite,
  onStartStudy,
}) => {
  const dueList = getDueVocabularies(vocabularies, progressList);
  const progressMap = new Map(progressList.map((p) => [p.vocabId, p]));
  const recentWords = [...vocabularies].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);

  const now = new Date();
  const dateLabel = `${now.getFullYear()} / ${String(now.getMonth() + 1).padStart(2, '0')} / ${String(now.getDate()).padStart(2, '0')}`;

  return (
    <div className="space-y-5">
      <div className="pt-1">
        <p className="text-xs text-[#5B6775] tabular-nums">{dateLabel}</p>
        <h1 className="font-serif-title text-2xl font-semibold tracking-tight text-[#1F2A37] mt-1">
          今日學習
        </h1>
      </div>

      {/* 數據網格 */}
      <div className="grid grid-cols-2 gap-3">
        <div className="card-washi rounded-lg p-4">
          <span className="text-xs text-[#5B6775]">待複習與新字</span>
          <div className="text-3xl font-semibold text-[#1F2A37] tabular-nums mt-1.5">{dueList.length}</div>
        </div>
        <div className="card-washi rounded-lg p-4">
          <span className="text-xs text-[#5B6775]">連續天數</span>
          <div className="text-3xl font-semibold text-[#1F2A37] tabular-nums mt-1.5">
            {stats.streakDays} <span className="text-sm font-normal text-[#5B6775]">天</span>
          </div>
        </div>
      </div>

      {/* 微批次學習入口 */}
      <div className="card-washi rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-serif-title text-sm font-semibold text-[#1F2A37]">微批次學習</span>
          <span className="px-2 py-0.5 border border-[#1F2A37] rounded text-xs text-[#1F2A37] tabular-nums">
            每批 {settings.batchSize} 字
          </span>
        </div>
        <p className="text-xs text-[#5B6775] leading-relaxed">
          先閱讀 {settings.batchSize} 個單字與雙例句，再依序進行小考。累積答對 {settings.upgradeThreshold} 次自動升級為韓文拼寫。
        </p>
        <button
          type="button"
          disabled={dueList.length === 0}
          onClick={onStartStudy}
          className="btn-washi w-full py-3 px-4 bg-[#2E4762] disabled:bg-[#CFD6DE] disabled:text-[#5B6775] text-[#FAF9F6] text-sm font-medium rounded-md cursor-pointer"
        >
          {dueList.length > 0 ? '開始學習' : '今日已全數完成'}
        </button>
      </div>

      {/* 近期單字清單 */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium text-[#5B6775]">近期單字</h2>
          <span className="text-xs text-[#5B6775] tabular-nums">字庫總計 {vocabularies.length} 字</span>
        </div>
        <div className="card-washi rounded-lg divide-y divide-[#E5E9EF] overflow-hidden">
          {recentWords.map((word) => {
            const isFav = Boolean(progressMap.get(word.id)?.isFavorite);
            return (
              <div key={word.id} className="py-[18px] px-5 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-[19px] font-bold text-[#1F2A37] leading-snug">
                      {word.hangul}
                    </span>
                    <span className="px-2 py-0.5 rounded-[4px] bg-[#EBF0F5] text-[#2E4762] text-xs font-semibold">
                      {POS_LABELS[word.partOfSpeech]}
                    </span>
                  </div>
                  <p className="text-[15px] font-medium text-[#2B3645] truncate mt-1.5">
                    {word.meaningZhTW.join('、')}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    aria-label={isFav ? '取消收藏' : '加入收藏'}
                    onClick={() => void onToggleFavorite(word.id)}
                    className={`btn-washi p-2 bg-[#FFFFFF] rounded cursor-pointer ${
                      isFav ? 'text-[#2E4762]' : 'text-[#5B6775]'
                    }`}
                  >
                    <BookmarkIcon className="w-4 h-4" filled={isFav} />
                  </button>
                  <button
                    type="button"
                    aria-label={`播放 ${word.hangul}`}
                    onClick={() => speakKorean(word.hangul, settings.speechRate, word.audioUrl)}
                    className="btn-washi p-2 bg-[#FFFFFF] rounded text-[#1F2A37] cursor-pointer"
                  >
                    <SpeakerIcon className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
