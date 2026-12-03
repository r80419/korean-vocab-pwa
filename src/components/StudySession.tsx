import React, { useMemo, useRef, useState } from 'react';
import { AppSettings, POS_LABELS, UserProgress, VocabularyItem } from '../types/vocab';
import { getQuizModeForWord, updateProgressAfterQuiz } from '../services/srs';
import { saveProgress, recordTodayStudy } from '../services/db';
import { speakKorean } from '../services/speech';
import { BookmarkIcon, ChevronDownIcon, ChevronLeftIcon, SpeakerIcon } from './Icons';

interface StudySessionProps {
  batchWords: VocabularyItem[];
  allVocabularies: VocabularyItem[];
  progressMap: Map<string, UserProgress>;
  settings: AppSettings;
  onProgressUpdated: (updated: UserProgress) => void;
  onToggleFavorite: (vocabId: string) => Promise<void>;
  onFinishSession: (hasMoreDue: boolean) => void;
  hasMoreDueAfterBatch: boolean;
}

type SessionPhase = 'study' | 'quiz' | 'summary';

const MAX_RETRIES_PER_WORD = 3;

export const StudySession: React.FC<StudySessionProps> = ({
  batchWords,
  allVocabularies,
  progressMap,
  settings,
  onProgressUpdated,
  onToggleFavorite,
  onFinishSession,
  hasMoreDueAfterBatch,
}) => {
  const [phase, setPhase] = useState<SessionPhase>('study');
  const [studyIndex, setStudyIndex] = useState(0);
  const [showOrigin, setShowOrigin] = useState(false);

  // Quiz queue of vocabIds
  const [quizQueue, setQuizQueue] = useState<string[]>(() => batchWords.map((w) => w.id));
  const [retryCounts, setRetryCounts] = useState<Record<string, number>>({});
  const [totalPassed, setTotalPassed] = useState(0);
  const [totalWrongAttempts, setTotalWrongAttempts] = useState(0);

  // Per-question UI state
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [typingInput, setTypingInput] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState<{ correct: boolean; message: string } | null>(null);
  const isComposingRef = useRef(false);

  const wordMap = useMemo(() => new Map(batchWords.map((w) => [w.id, w])), [batchWords]);

  const currentStudyWord = batchWords[studyIndex];
  const currentQuizWordId = quizQueue[0];
  const currentQuizWord = currentQuizWordId ? wordMap.get(currentQuizWordId) : undefined;
  const currentQuizProgress = currentQuizWordId ? progressMap.get(currentQuizWordId) : undefined;

  const currentQuizMode = currentQuizWordId
    ? getQuizModeForWord(currentQuizProgress, settings.upgradeThreshold)
    : 'mc';

  // Generate 4-choice options deterministically per question
  const mcOptions = useMemo(() => {
    if (!currentQuizWord || currentQuizMode !== 'mc') return [];
    const correctMeaning = currentQuizWord.meaningZhTW.join('、');

    const samePos = allVocabularies.filter(
      (v) => v.id !== currentQuizWord.id && v.partOfSpeech === currentQuizWord.partOfSpeech,
    );
    const others = allVocabularies.filter(
      (v) => v.id !== currentQuizWord.id && v.partOfSpeech !== currentQuizWord.partOfSpeech,
    );

    const distractors = [...samePos, ...others]
      .slice(0, 3)
      .map((v) => ({ id: v.id, label: v.meaningZhTW.join('、'), isCorrect: false }));

    const all = [{ id: currentQuizWord.id, label: correctMeaning, isCorrect: true }, ...distractors];
    // Deterministic shuffle based on word id + queue length
    return all.sort((a, b) => (a.id + quizQueue.length).localeCompare(b.id + quizQueue.length));
  }, [currentQuizWord, currentQuizMode, allVocabularies, quizQueue.length]);

  const handleNextStudy = () => {
    setShowOrigin(false);
    if (studyIndex + 1 < batchWords.length) {
      setStudyIndex(studyIndex + 1);
    } else {
      setPhase('quiz');
    }
  };

  const handleAnswerResult = async (passed: boolean) => {
    if (!currentQuizWord) return;

    const prevProg = progressMap.get(currentQuizWord.id);
    const updatedProg = updateProgressAfterQuiz(prevProg, currentQuizWord.id, passed);
    await saveProgress(updatedProg);
    recordTodayStudy();
    onProgressUpdated(updatedProg);

    if (passed) {
      setTotalPassed((c) => c + 1);
      setFeedback({
        correct: true,
        message: `答對。累積通過 ${updatedProg.quizPassCount} / ${settings.upgradeThreshold} 次。`,
      });
    } else {
      setTotalWrongAttempts((c) => c + 1);
      const retries = (retryCounts[currentQuizWord.id] ?? 0) + 1;
      setRetryCounts((prev) => ({ ...prev, [currentQuizWord.id]: retries }));
      const willRequeue = retries < MAX_RETRIES_PER_WORD;
      setFeedback({
        correct: false,
        message: willRequeue
          ? `答錯（正解：${currentQuizWord.hangul} — ${currentQuizWord.meaningZhTW.join('、')}）。已排入本輪最後重考。`
          : `答錯已達單輪上限（正解：${currentQuizWord.hangul}）。已標記待複習並跳過本題。`,
      });
    }
  };

  const handleAdvanceQuiz = () => {
    if (!currentQuizWord || !feedback) return;
    const [, ...rest] = quizQueue;
    const retries = retryCounts[currentQuizWord.id] ?? 0;

    let nextQueue = rest;
    if (!feedback.correct && retries < MAX_RETRIES_PER_WORD) {
      nextQueue = [...rest, currentQuizWord.id];
    }

    setSelectedChoice(null);
    setTypingInput('');
    setShowHint(false);
    setFeedback(null);

    if (nextQueue.length === 0) {
      setPhase('summary');
    } else {
      setQuizQueue(nextQueue);
    }
  };

  const handleTypingSubmit = () => {
    if (!currentQuizWord || feedback || isComposingRef.current) return;
    const normalizedInput = typingInput.trim();
    if (!normalizedInput) return;
    const isCorrect = normalizedInput === currentQuizWord.hangul.trim();
    void handleAnswerResult(isCorrect);
  };

  if (phase === 'study' && currentStudyWord) {
    const prog = progressMap.get(currentStudyWord.id);
    const passCount = prog?.quizPassCount ?? 0;
    const isFav = Boolean(prog?.isFavorite);

    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={() => onFinishSession(false)}
            className="text-xs text-[#5B6775] flex items-center gap-1 cursor-pointer"
          >
            <ChevronLeftIcon className="w-4 h-4" />
            結束
          </button>
          <span className="text-xs text-[#5B6775] tabular-nums">
            字卡記憶 {studyIndex + 1} / {batchWords.length}
          </span>
          <span className="px-2 py-0.5 border border-[#1F2A37] rounded text-xs text-[#1F2A37] tabular-nums">
            累積 {Math.min(passCount, settings.upgradeThreshold)}/{settings.upgradeThreshold}
          </span>
        </div>

        <div className="w-full h-1.5 bg-[#FFFFFF] border border-[#1F2A37] rounded-full overflow-hidden">
          <div
            className="h-full bg-[#2E4762] transition-all"
            style={{ width: `${((studyIndex + 1) / batchWords.length) * 100}%` }}
          />
        </div>

        <div className="card-washi rounded-lg p-6 space-y-5">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="inline-block px-2 py-0.5 text-xs text-[#1F2A37] border border-[#1F2A37] rounded bg-[#F7F6F2]">
                  {POS_LABELS[currentStudyWord.partOfSpeech]}
                </span>
                {currentStudyWord.category && (
                  <span className="inline-block px-2 py-0.5 text-xs text-[#5B6775] border border-[#CFD6DE] rounded">
                    {currentStudyWord.category}
                  </span>
                )}
              </div>
              <h2 className="font-serif-title text-3xl font-semibold text-[#1F2A37] tracking-tight mt-3">
                {currentStudyWord.hangul}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={isFav ? '取消收藏' : '加入收藏'}
                onClick={() => void onToggleFavorite(currentStudyWord.id)}
                className={`btn-washi p-2.5 bg-[#FFFFFF] rounded cursor-pointer ${
                  isFav ? 'text-[#2E4762]' : 'text-[#5B6775]'
                }`}
              >
                <BookmarkIcon className="w-5 h-5" filled={isFav} />
              </button>
              <button
                type="button"
                aria-label="播放發音"
                onClick={() => speakKorean(currentStudyWord.hangul, settings.speechRate, currentStudyWord.audioUrl)}
                className="btn-washi p-2.5 bg-[#FFFFFF] rounded text-[#1F2A37] cursor-pointer"
              >
                <SpeakerIcon className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-[#CFD6DE]">
            <span className="text-xs text-[#5B6775]">釋義</span>
            <p className="text-base font-medium text-[#1F2A37] mt-1">
              {currentStudyWord.meaningZhTW.join('、')}
            </p>
          </div>

          <div className="pt-4 border-t border-[#CFD6DE] space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5B6775]">生活例句</span>
                <button
                  type="button"
                  onClick={() => speakKorean(currentStudyWord.exampleSimple.ko, settings.speechRate)}
                  className="text-xs text-[#5B6775] hover:text-[#1F2A37] cursor-pointer"
                >
                  朗讀例句
                </button>
              </div>
              <p className="text-sm text-[#1F2A37] mt-1 leading-relaxed">
                {currentStudyWord.exampleSimple.ko}
              </p>
              <p className="text-xs text-[#5B6775] mt-0.5">{currentStudyWord.exampleSimple.zh}</p>
            </div>

            {currentStudyWord.exampleOrigin && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowOrigin((v) => !v)}
                  className="text-xs text-[#2E4762] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <span>原文章出處句</span>
                  <ChevronDownIcon
                    className={`w-3.5 h-3.5 transition-transform ${showOrigin ? 'rotate-180' : ''}`}
                  />
                </button>
                {showOrigin && (
                  <div className="mt-2 p-3 bg-[#F7F6F2] border border-[#1F2A37] rounded text-xs space-y-1">
                    <p className="text-[#1F2A37] leading-relaxed">{currentStudyWord.exampleOrigin.ko}</p>
                    <p className="text-[#5B6775]">{currentStudyWord.exampleOrigin.zh}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleNextStudy}
          className="btn-washi w-full py-3 px-4 bg-[#2E4762] text-[#FAF9F6] text-sm font-medium rounded-md cursor-pointer"
        >
          {studyIndex + 1 < batchWords.length ? '下一個' : '進入小考'}
        </button>
      </div>
    );
  }

  if (phase === 'quiz' && currentQuizWord) {
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-[#5B6775]">
            {currentQuizMode === 'mc' ? '小考：四選一' : '小考：韓文拼寫'}
          </span>
          <span className="text-xs text-[#5B6775] tabular-nums">剩餘 {quizQueue.length} 題</span>
        </div>

        <div className="w-full h-1.5 bg-[#FFFFFF] border border-[#1F2A37] rounded-full overflow-hidden">
          <div
            className="h-full bg-[#2E4762] transition-all"
            style={{ width: `${Math.min(100, (totalPassed / batchWords.length) * 100)}%` }}
          />
        </div>

        {currentQuizMode === 'mc' ? (
          <>
            <div className="card-washi rounded-lg p-6 text-center space-y-3">
              <span className="text-xs text-[#5B6775]">{POS_LABELS[currentQuizWord.partOfSpeech]}</span>
              <h2 className="font-serif-title text-3xl font-semibold text-[#1F2A37]">{currentQuizWord.hangul}</h2>
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => speakKorean(currentQuizWord.hangul, settings.speechRate, currentQuizWord.audioUrl)}
                  className="btn-washi px-3.5 py-1.5 bg-[#FFFFFF] rounded text-xs text-[#1F2A37] flex items-center gap-1.5 cursor-pointer"
                >
                  <SpeakerIcon className="w-4 h-4" />
                  <span>發音</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {mcOptions.map((opt, idx) => {
                const isSelected = selectedChoice === opt.id;
                let styleClass = 'bg-[#FFFFFF] text-[#1F2A37]';
                if (feedback) {
                  if (opt.isCorrect) styleClass = 'bg-[#2E4762] text-[#FAF9F6]';
                  else if (isSelected) styleClass = 'bg-[#FFFFFF] border-[#B91C1C] text-[#B91C1C]';
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={Boolean(feedback)}
                    onClick={() => {
                      setSelectedChoice(opt.id);
                      void handleAnswerResult(opt.isCorrect);
                    }}
                    className={`btn-washi w-full text-left px-4 py-3.5 rounded-lg text-sm cursor-pointer ${styleClass}`}
                  >
                    <span className="tabular-nums opacity-70 mr-2">{idx + 1}.</span>
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div className="card-washi rounded-lg p-6 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5B6775]">
                  {POS_LABELS[currentQuizWord.partOfSpeech]} · 請輸入辭書基本形
                </span>
                <span className="text-xs text-[#2E4762] font-medium tabular-nums">
                  已通過 {currentQuizProgress?.quizPassCount ?? 0} 次
                </span>
              </div>
              <h2 className="font-serif-title text-xl font-semibold text-[#1F2A37]">
                {currentQuizWord.meaningZhTW.join('、')}
              </h2>
            </div>

            <div className="space-y-3">
              <input
                type="text"
                value={typingInput}
                disabled={Boolean(feedback)}
                onChange={(e) => setTypingInput(e.target.value)}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={() => {
                  isComposingRef.current = false;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isComposingRef.current) {
                    handleTypingSubmit();
                  }
                }}
                placeholder="請輸入韓文單字..."
                className="w-full px-4 py-3 bg-[#FFFFFF] border border-[#1F2A37] rounded-lg text-base text-[#1F2A37] focus:outline-none"
              />
              {!feedback && (
                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowHint(true)}
                    className="btn-washi px-4 py-3 bg-[#FFFFFF] rounded-md text-xs font-medium text-[#1F2A37] cursor-pointer"
                  >
                    {showHint ? `首字：${currentQuizWord.hangul.slice(0, 1)}...` : '首字提示'}
                  </button>
                  <button
                    type="button"
                    onClick={handleTypingSubmit}
                    className="btn-washi flex-1 py-3 bg-[#2E4762] text-[#FAF9F6] text-sm font-medium rounded-md cursor-pointer"
                  >
                    送出檢查
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {feedback && (
          <div className="space-y-3">
            <div
              className={`card-washi p-3.5 rounded-lg text-xs leading-relaxed ${
                feedback.correct ? 'text-[#2E4762]' : 'border-[#B91C1C] text-[#B91C1C]'
              }`}
            >
              {feedback.message}
            </div>
            <button
              type="button"
              onClick={handleAdvanceQuiz}
              className="btn-washi w-full py-3 bg-[#2E4762] text-[#FAF9F6] text-sm font-medium rounded-md cursor-pointer"
            >
              繼續
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 pt-4">
      <div>
        <h2 className="font-serif-title text-2xl font-semibold text-[#1F2A37]">本批學習完成</h2>
        <p className="text-xs text-[#5B6775] mt-1">已完成 {batchWords.length} 個單字的記憶與小考</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="card-washi rounded-lg p-4">
          <span className="text-xs text-[#5B6775]">小考通過</span>
          <div className="text-2xl font-semibold text-[#1F2A37] tabular-nums mt-1">{totalPassed}</div>
        </div>
        <div className="card-washi rounded-lg p-4">
          <span className="text-xs text-[#5B6775]">重考次數</span>
          <div className="text-2xl font-semibold text-[#1F2A37] tabular-nums mt-1">{totalWrongAttempts}</div>
        </div>
      </div>

      <div className="space-y-2.5">
        {hasMoreDueAfterBatch && (
          <button
            type="button"
            onClick={() => onFinishSession(true)}
            className="btn-washi w-full py-3 bg-[#2E4762] text-[#FAF9F6] text-sm font-medium rounded-md cursor-pointer"
          >
            繼續下一批
          </button>
        )}
        <button
          type="button"
          onClick={() => onFinishSession(false)}
          className="btn-washi w-full py-3 bg-[#FFFFFF] text-[#1F2A37] text-sm font-medium rounded-md cursor-pointer"
        >
          返回今日學習
        </button>
      </div>
    </div>
  );
};
