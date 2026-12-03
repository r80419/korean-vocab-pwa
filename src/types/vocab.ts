export type PartOfSpeech =
  | 'noun'
  | 'pronoun'
  | 'numeral'
  | 'verb'
  | 'adj'
  | 'determiner'
  | 'adv'
  | 'interjection'
  | 'phrase';

export const POS_LABELS: Record<PartOfSpeech, string> = {
  noun: '名詞',
  pronoun: '代名詞',
  numeral: '數詞',
  verb: '動詞',
  adj: '形容詞',
  determiner: '冠形詞',
  adv: '副詞',
  interjection: '感嘆詞',
  phrase: '慣用語',
};

export interface ExampleSentence {
  ko: string;
  zh: string;
}

export const DEFAULT_CATEGORIES = [
  '日常對話',
  '飲食餐廳',
  '旅遊交通',
  '職場商業',
  '購物消費',
  '情感描述',
  '新聞時事',
  '未分類',
] as const;

export interface VocabularyItem {
  id: string;
  hangul: string;
  partOfSpeech: PartOfSpeech;
  meaningZhTW: string[];
  exampleSimple: ExampleSentence;
  exampleOrigin?: ExampleSentence;
  category?: string;
  audioUrl?: string;
  sourceTag?: string;
  level?: number;
  createdAt: number;
  updatedAt: number;
}

export interface UserProgress {
  vocabId: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: number;
  quizPassCount: number;
  quizFailCount: number;
  isFavorite?: boolean;
  updatedAt: number;
}

export interface StudyStats {
  streakDays: number;
  lastStudyDate: string | null; // YYYY-MM-DD in local timezone
}

export interface AppSettings {
  batchSize: number;
  upgradeThreshold: number;
  speechRate: number;
  customCategories: string[];
  geminiApiKey: string;
  geminiModel: string;
  githubToken: string;
  gistId: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  batchSize: 3,
  upgradeThreshold: 3,
  speechRate: 1.0,
  customCategories: [],
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  githubToken: '',
  gistId: '',
};

export type SyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncPayload {
  version: number;
  exportedAt: number;
  vocabularies: VocabularyItem[];
  progress: UserProgress[];
  stats: StudyStats;
}
