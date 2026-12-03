/**
 * Pronounce Korean text using audioUrl fallback or browser Web Speech API (ko-KR).
 * Must be invoked directly inside a user gesture handler for iOS Safari compatibility.
 */
export function speakKorean(text: string, rate = 1.0, audioUrl?: string): { ok: boolean; reason?: string } {
  if (audioUrl) {
    try {
      const audio = new Audio(audioUrl);
      void audio.play();
      return { ok: true };
    } catch {
      // Fall through to Web Speech API
    }
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { ok: false, reason: '此瀏覽器不支援語音合成功能' };
  }

  const synth = window.speechSynthesis;
  synth.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'ko-KR';
  utterance.rate = Math.min(1.5, Math.max(0.5, rate));

  const voices = synth.getVoices();
  const koVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ko'));
  if (koVoice) {
    utterance.voice = koVoice;
  }

  synth.speak(utterance);
  return { ok: true };
}

export function hasKoreanSpeechSupport(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) {
    // Voices may load asynchronously on first paint; assume supported if API exists
    return true;
  }
  return voices.some((v) => v.lang.toLowerCase().startsWith('ko'));
}
