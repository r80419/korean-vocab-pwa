import { DEFAULT_CATEGORIES, PartOfSpeech, VocabularyItem } from '../types/vocab';

export interface ExtractedRawItem {
  hangul: string;
  partOfSpeech: PartOfSpeech;
  meaningZhTW: string[];
  category?: string;
  sourceTag?: string;
  exampleSimple: { ko: string; zh: string };
  exampleOrigin: { ko: string; zh: string };
  level?: number;
}

const VALID_POS: PartOfSpeech[] = [
  'noun',
  'pronoun',
  'numeral',
  'verb',
  'adj',
  'determiner',
  'adv',
  'interjection',
  'phrase',
];

function normalizePos(pos: string): PartOfSpeech {
  const lower = pos.toLowerCase() as PartOfSpeech;
  return VALID_POS.includes(lower) ? lower : 'noun';
}

const DEFAULT_EXTRACT_TIMEOUT_MS = 45000;
const TEST_TIMEOUT_MS = 15000;
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';

function createTimeoutSignal(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
  wasTimedOut: () => boolean;
} {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    wasTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

function buildThinkingConfig(model: string): Record<string, unknown> {
  if (model.includes('3.8')) {
    return { thinkingConfig: { thinkingLevel: 'LOW' } };
  }
  return {};
}

async function postGeminiWithFallback(params: {
  apiKey: string;
  model: string;
  timeoutMs: number;
  externalSignal?: AbortSignal;
  buildBody: (targetModel: string) => Record<string, unknown>;
}): Promise<{ json: unknown; usedModel: string; fellBack: boolean }> {
  const { apiKey, model, timeoutMs, externalSignal, buildBody } = params;
  const primaryModel = model.trim() || FALLBACK_MODEL;
  const modelsToTry =
    primaryModel !== FALLBACK_MODEL ? [primaryModel, FALLBACK_MODEL] : [primaryModel];

  for (let i = 0; i < modelsToTry.length; i++) {
    const currentModel = modelsToTry[i];
    const isLast = i === modelsToTry.length - 1;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(currentModel)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
    const { signal, wasTimedOut, cleanup } = createTimeoutSignal(timeoutMs, externalSignal);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify(buildBody(currentModel)),
      });

      if ((res.status === 503 || res.status === 429) && !isLast) {
        continue;
      }

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`HTTP ${res.status}: ${errText.slice(0, 160)}`);
      }

      const json = await res.json();
      return { json, usedModel: currentModel, fellBack: i > 0 };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error(
          wasTimedOut()
            ? `請求逾時（超過 ${Math.round(timeoutMs / 1000)} 秒未回應）`
            : '已取消操作',
        );
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  throw new Error('Gemini API 呼叫失敗');
}

/**
 * Send a minimal request to verify Gemini API Key and model responsiveness.
 */
export async function testGeminiConnection(
  apiKey: string,
  model: string,
): Promise<{ latencyMs: number; replyText: string; usedModel: string; fellBack: boolean }> {
  if (!apiKey.trim()) {
    throw new Error('請先填入 Gemini API Key');
  }

  const start = performance.now();
  const { json, usedModel, fellBack } = await postGeminiWithFallback({
    apiKey,
    model,
    timeoutMs: TEST_TIMEOUT_MS,
    buildBody: (targetModel) => ({
      contents: [{ parts: [{ text: 'Reply with OK only.' }] }],
      generationConfig: {
        maxOutputTokens: 256,
        temperature: 0,
        ...buildThinkingConfig(targetModel),
      },
    }),
  });

  const latencyMs = Math.round(performance.now() - start);
  const parsed = json as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const replyText = (parsed?.candidates?.[0]?.content?.parts?.[0]?.text ?? 'OK').trim();
  return { latencyMs, replyText, usedModel, fellBack };
}

/**
 * Call Gemini REST API (v1beta) with Structured Outputs to extract non-duplicate Korean vocabulary.
 */
export async function extractVocabWithGemini(params: {
  articleText: string;
  existingVocabs: VocabularyItem[];
  apiKey: string;
  model: string;
  availableCategories?: string[];
  manualSourceTag?: string;
  signal?: AbortSignal;
}): Promise<VocabularyItem[]> {
  const {
    articleText,
    existingVocabs,
    apiKey,
    model,
    availableCategories,
    manualSourceTag,
    signal: externalSignal,
  } = params;

  if (!apiKey.trim()) {
    throw new Error('請先於設定頁填入 Gemini API Key');
  }
  if (!articleText.trim()) {
    throw new Error('請輸入要解析的韓文文章或句子');
  }

  const categoryList =
    availableCategories && availableCategories.length > 0
      ? availableCategories
      : [...DEFAULT_CATEGORIES];
  const existingList = existingVocabs.map((v) => `${v.hangul}(${v.partOfSpeech})`).join(', ');
  const sourceTagRule = manualSourceTag?.trim()
    ? `5. sourceTag 請統一填寫為「${manualSourceTag.trim()}」。`
    : `5. sourceTag 請根據文章主旨自動歸納一個 2~6 字的繁體中文簡短標籤（例如「咖啡廳日常」、「職場會議」），整批單字使用相同標籤。`;

  const prompt = `你是一位專業的韓文教學編輯。請從以下韓文文章中萃取出「所有實詞」（名詞 noun、代名詞 pronoun、數詞 numeral、動詞 verb、形容詞 adj、冠形詞 determiner、副詞 adv、感嘆詞 interjection，以及固定慣用語 phrase），排除純文法助詞、語尾、人名與單純阿拉伯數字。

嚴格規則：
1. 動詞與形容詞必須還原為「-다」結尾的辭書基本形（例如 먹었어요 -> 먹다）。
2. 請比對以下「已收錄單字清單」，若已存在則絕對不要重複輸出：
[${existingList || '無'}]
3. 釋義請使用「繁體中文 (台灣慣用語)」，優先符合該文章上下文語境的意思。
4. category 必須從以下清單擇一最適合該單字的分類：[${categoryList.join('、')}]。
${sourceTagRule}
6. 每個單字必須提供兩個例句：
   - exampleSimple：由你生成的一句簡短、適合日常口說記憶的韓文例句與繁中翻譯。
   - exampleOrigin：直接擷取該單字在下方原文章中出現的原句與繁中翻譯。

待解析韓文文章：
"""
${articleText.trim()}
"""`;

  const responseSchema = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        hangul: { type: 'STRING' },
        partOfSpeech: { type: 'STRING', enum: VALID_POS },
        meaningZhTW: { type: 'ARRAY', items: { type: 'STRING' } },
        category: { type: 'STRING', enum: categoryList },
        sourceTag: { type: 'STRING' },
        exampleSimple: {
          type: 'OBJECT',
          properties: {
            ko: { type: 'STRING' },
            zh: { type: 'STRING' },
          },
          required: ['ko', 'zh'],
        },
        exampleOrigin: {
          type: 'OBJECT',
          properties: {
            ko: { type: 'STRING' },
            zh: { type: 'STRING' },
          },
          required: ['ko', 'zh'],
        },
        level: { type: 'INTEGER' },
      },
      required: ['hangul', 'partOfSpeech', 'meaningZhTW', 'category', 'sourceTag', 'exampleSimple', 'exampleOrigin'],
    },
  };

  const { json } = await postGeminiWithFallback({
    apiKey,
    model,
    timeoutMs: DEFAULT_EXTRACT_TIMEOUT_MS,
    externalSignal,
    buildBody: (targetModel) => ({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema,
        ...buildThinkingConfig(targetModel),
      },
    }),
  });

  const typedJson = json as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const rawText = typedJson?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error('Gemini 未回傳有效內容');
  }

  const parsed = JSON.parse(rawText) as ExtractedRawItem[];
  const existingIds = new Set(existingVocabs.map((v) => v.id));
  const now = Date.now();

  const seenInBatch = new Set<string>();
  const results: VocabularyItem[] = [];

  for (const item of parsed) {
    const hangul = item.hangul.trim();
    const pos = normalizePos(item.partOfSpeech);
    const id = `${hangul}_${pos}`;

    if (!hangul || existingIds.has(id) || seenInBatch.has(id)) {
      continue;
    }
    seenInBatch.add(id);

    results.push({
      id,
      hangul,
      partOfSpeech: pos,
      meaningZhTW: item.meaningZhTW.length > 0 ? item.meaningZhTW : ['（無釋義）'],
      category: item.category?.trim() || '未分類',
      sourceTag: manualSourceTag?.trim() || item.sourceTag?.trim() || undefined,
      exampleSimple: item.exampleSimple,
      exampleOrigin: item.exampleOrigin,
      level: item.level,
      createdAt: now,
      updatedAt: now,
    });
  }

  return results;
}

/**
 * Parse manually pasted JSON array (from desktop Antigravity Skill output).
 */
export function parseVocabJsonInput(
  rawJson: string,
  existingVocabs: VocabularyItem[],
): VocabularyItem[] {
  const cleaned = rawJson.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned) as ExtractedRawItem[];
  if (!Array.isArray(parsed)) {
    throw new Error('JSON 格式必須為陣列 [...]');
  }

  const existingIds = new Set(existingVocabs.map((v) => v.id));
  const now = Date.now();
  const results: VocabularyItem[] = [];

  for (const item of parsed) {
    const hangul = item.hangul?.trim();
    if (!hangul) continue;
    const pos = normalizePos(item.partOfSpeech || 'noun');
    const id = `${hangul}_${pos}`;
    if (existingIds.has(id)) continue;

    results.push({
      id,
      hangul,
      partOfSpeech: pos,
      meaningZhTW: Array.isArray(item.meaningZhTW) ? item.meaningZhTW : [String(item.meaningZhTW || '')],
      category: item.category?.trim() || '未分類',
      sourceTag: item.sourceTag?.trim() || undefined,
      exampleSimple: item.exampleSimple,
      exampleOrigin: item.exampleOrigin,
      level: item.level,
      createdAt: now,
      updatedAt: now,
    });
  }

  return results;
}
