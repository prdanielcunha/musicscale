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

// Count identifiable harmonic tokens within each recognized section. A repair
// may correct chord names, but silently dropping a progression is not safe.
function sectionChordCounts(document: string): number[] {
  const counts = [0];
  const isMusicalToken = (token: string) =>
    /^[([]*[A-G]/.test(token) && isChordToken(token);
  for (const raw of document.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim().replace(/♭/g, 'b').replace(/♯/g, '#');
    if (!line) continue;
    if (getRecognizedSectionKey(line)) {
      counts.push(0);
      continue;
    }
    const tokens = line.split(/[\s|]+/).filter(Boolean);
    const chordRow = tokens.length > 0 && tokens.every(isMusicalToken);
    if (chordRow) {
      counts[counts.length - 1] += tokens.length;
    } else {
      for (const match of line.matchAll(/\[([^\]\r\n]+)\]/g)) {
        if (isMusicalToken(match[1])) counts[counts.length - 1]++;
      }
    }
  }
  return counts;
}

export function preservesChordRepairContent(source: string, candidate: string): boolean {
  const before = protectedLines(source);
  const after = protectedLines(candidate);
  if (before.length !== after.length || !before.every((line, index) => line === after[index])) return false;
  const beforeChords = sectionChordCounts(source);
  const afterChords = sectionChordCounts(candidate);
  return beforeChords.length === afterChords.length &&
    beforeChords.every((count, index) => afterChords[index] >= count);
}
