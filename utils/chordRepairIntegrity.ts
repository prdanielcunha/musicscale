import { isChordToken } from './chordEngine';
import { getRecognizedSectionKey } from './chordDocumentNormalizer';

// Harmony can change; non-harmonic content, order and repetitions cannot.
function protectedLines(document: string): string[] {
  return document.replace(/\r\n?/g, '\n').split('\n').flatMap(raw => {
    const line = raw.trim();
    if (!line) return [];
    const section = getRecognizedSectionKey(line);
    if (section) return ['section:' + section];
    const normalized = line.replace(/♭/g, 'b').replace(/♯/g, '#');
    const tokens = normalized.split(/[\s|]+/).filter(Boolean);
    // Lowercase words such as "em" may be sung; preserve ambiguous text.
    if (tokens.length && tokens.every(token => /^[([]*[A-G]/.test(token) && isChordToken(token))) return [];
    const content = line.replace(/\[([^\]\r\n]+)\]/g, (match, token: string) =>
      /^[A-G]/.test(token) && isChordToken(token.replace(/♭/g, 'b').replace(/♯/g, '#')) ? '' : match
    ).trim().replace(/\s+/g, ' ').normalize('NFC');
    return content ? ['text:' + content] : [];
  });
}

export function preservesChordRepairContent(source: string, candidate: string): boolean {
  const before = protectedLines(source);
  const after = protectedLines(candidate);
  return before.length === after.length && before.every((line, index) => line === after[index]);
}
