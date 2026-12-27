export interface SpeechTranscriptParts {
  interim: string;
  final: string;
}

export interface SpeechResultListLike {
  length: number;
  [index: number]: {
    isFinal?: boolean;
    0?: { transcript?: string };
  };
}

/**
 * Extracts combined interim and finalized speech transcripts from a Web Speech API result list.
 */
export function extractSpeechTranscript(results: SpeechResultListLike): SpeechTranscriptParts {
  let final = '';
  let interim = '';

  for (let i = 0; i < results.length; i += 1) {
    const result = results[i];
    const chunk = result?.[0]?.transcript?.trim();
    if (!chunk) continue;
    if (result.isFinal) {
      final = final ? `${final} ${chunk}` : chunk;
    } else {
      interim = interim ? `${interim} ${chunk}` : chunk;
    }
  }

  return { interim: interim.trim(), final: final.trim() };
}

/**
 * Maps Web Speech API error codes to clear, actionable messages for users.
 */
export function mapSpeechErrorMessage(errorCode?: string): string {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. Enable mic access in browser settings or type your question.';
    case 'audio-capture':
      return 'No microphone detected. Check your audio input or type your question.';
    case 'no-speech':
      return 'No speech detected. Try speaking clearly closer to your microphone.';
    case 'network':
      return 'Voice recognition requires an active internet connection.';
    case 'aborted':
      return '';
    default:
      return 'Voice input could not complete. Try again or type your question.';
  }
}

export const QUICK_ASK_PROMPTS = [
  'Current score?',
  'Why did RR drop?',
  'How can batting improve?',
  'Why is RR calculated as Runs/Overs?',
  'Win probability?',
] as const;
