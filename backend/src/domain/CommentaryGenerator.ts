/**
 * Domain rules sanitizing and bounding AI commentary output strictly under 20 words.
 */
export class CommentaryGenerator {
  enforceSingleLine(rawText: string, maxWords = 19): string {
    const collapsed = rawText
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^["']|["']$/g, '');
    if (!collapsed) return '';

    const words = collapsed.split(' ').filter(Boolean);
    if (words.length <= maxWords) {
      return collapsed;
    }

    return `${words
      .slice(0, maxWords)
      .join(' ')
      .replace(/[.,;:!?-]+$/, '')}.`;
  }

  countWords(text: string): number {
    return text.trim().split(/\s+/).filter(Boolean).length;
  }
}
