// Keep a module-level reference so iOS Safari does not garbage-collect active utterances.
let activeUtterance: SpeechSynthesisUtterance | null = null;

function findKoreanVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | undefined {
  const voices = synth.getVoices();
  return voices.find((v) => {
    const lang = v.lang.toLowerCase().replace('_', '-');
    return lang === 'ko-kr' || lang.startsWith('ko');
  });
}

export function getKoreanVoiceStatus(): {
  supported: boolean;
  voiceCount: number;
  koreanVoiceName: string | null;
} {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { supported: false, voiceCount: 0, koreanVoiceName: null };
  }
  const voices = window.speechSynthesis.getVoices();
  const ko = findKoreanVoice(window.speechSynthesis);
  return {
    supported: true,
    voiceCount: voices.length,
    koreanVoiceName: ko ? `${ko.name} (${ko.lang})` : null,
  };
}

/**
 * Pronounce Korean text using audioUrl fallback or browser Web Speech API (ko-KR).
 * Handles iOS Safari/PWA quirks: avoids cancelling when idle and prevents GC of utterance.
 */
export function speakKorean(
  text: string,
  rate = 1.0,
  audioUrl?: string,
  callbacks?: { onStart?: () => void; onError?: (msg: string) => void },
): { ok: boolean; reason?: string } {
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
    const reason = '此瀏覽器不支援語音合成功能';
    callbacks?.onError?.(reason);
    return { ok: false, reason };
  }

  const synth = window.speechSynthesis;

  const triggerSpeak = () => {
    if (synth.paused) {
      synth.resume();
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ko-KR';
    utterance.rate = Math.min(1.5, Math.max(0.5, rate));
    utterance.volume = 1.0;

    const koVoice = findKoreanVoice(synth);
    if (koVoice) {
      utterance.voice = koVoice;
    }

    utterance.onstart = () => {
      callbacks?.onStart?.();
    };
    utterance.onerror = (ev) => {
      callbacks?.onError?.(`語音錯誤：${ev.error || 'unknown'}`);
    };
    utterance.onend = () => {
      if (activeUtterance === utterance) {
        activeUtterance = null;
      }
    };

    activeUtterance = utterance;
    synth.speak(utterance);
  };

  // On iOS Safari, calling cancel() synchronously right before speak() when idle cancels the new utterance.
  if (synth.speaking || synth.pending) {
    synth.cancel();
    setTimeout(triggerSpeak, 60);
  } else {
    triggerSpeak();
  }

  return { ok: true };
}
