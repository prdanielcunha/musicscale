import React from 'react';
import { MusicalChordLine, type MusicalNotation } from '../common/MusicalNote';
import { useTranslation } from 'react-i18next';
import { motion } from 'motion/react';
import { transposeAsciiTab, hasAsciiTabRows, tabSetupKey } from '../../utils/tablatureTranspose';
import type { TablatureSetup } from '../../types';
import { isChordOnlyCandidate, normalizeChordDocumentStructure } from '../../utils/chordDocumentNormalizer';
import { repairChordImportFidelity } from '../../utils/chordImportFidelityRepair';
import { classifyLine, LineType, isChordToken, transposeChordWithPreference, isValidKey, areKeysEnharmonicallyEquivalent, getSignedSemitones } from '../../utils/chordEngine';

export const getNotesArray = () => [
  "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];

export const parseKey = (key: string): string => {
  const noteMap: { [key: string]: string } = {
    Cb: "B", C: "C", "C#": "C#", Db: "C#", D: "D", "D#": "D#", Eb: "D#",
    E: "E", Fb: "E", F: "F", "F#": "F#", Gb: "F#", G: "G", "G#": "G#",
    Ab: "G#", A: "A", "A#": "A#", Bb: "A#", B: "B", "B#": "C",
  };
  const cleanKey = key
    .replace(/m$/, "")
    .replace(/sus.*/, "")
    .replace(/add.*/, "");
  return noteMap[cleanKey] || cleanKey;
};

export const getKeyDifference = (originalKey: string, targetKey: string): number => {
  const notes = getNotesArray();
  const origIndex = notes.indexOf(parseKey(originalKey));
  const targetIndex = notes.indexOf(parseKey(targetKey));
  if (origIndex === -1 || targetIndex === -1) return 0;

  let diff = targetIndex - origIndex;
  if (diff > 6) diff -= 12;
  if (diff < -5) diff += 12;
  return diff;
};

export const transposeChord = (line: string, amount: number): string => {
  const chordRegex = /(?<![\p{L}#b])([A-G][#b]{0,2}(?:m|maj|min|dim|aug|sus|add|M|º|°|\d|7M|M7)*(?:\([^)]*\))?(?:\/[A-G][#b]{0,2})?)(?![\p{L}#b])/gu;
  return line.replace(chordRegex, chord => transposeChordWithPreference(chord, amount, false));
};

export const foldSectionLabel = (value: string): string =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

const cleanSectionLabel = (value: string): string =>
  String(value || "")
    .trim()
    .replace(/^\[|\]$/g, "")
    .replace(/\s*[:.]\s*$/g, "")
    .trim();

export const isRecognizedSongSection = (value: string): boolean => {
  const folded = foldSectionLabel(cleanSectionLabel(value))
    .replace(/^tab(?:latura)?\s*[-:]\s*/, "")
    .replace(/\s*\((?:\d+\s*x|x\s*\d+)\)\s*$/, "")
    .replace(/\s+(?:x\s*)?\d+\s*x\s*$/, "")
    .trim();

  if (!folded) return false;

  const patterns = [
    /^(?:intro|introducao|introduccion|introduction)(?:\s+\d+)?$/,
    /^(?:inicio|abertura|opening|start|comienzo|apertura)$/,
    /^(?:parte|part)\s+(?:inicial|initial)$/,
    /^(?:primeira|segunda|terceira|quarta|quinta|primera|segunda|tercera|cuarta|quinta)\s+(?:parte|estrofe|estrofa)$/,
    /^(?:1|1a|1ª|1o|1º|2|2a|2ª|2o|2º|3|3a|3ª|3o|3º|4|4a|4ª|4o|4º|5|5a|5ª|5o|5º)\s+(?:parte|verso|verse|estrofe|estrofa)$/,
    /^parte\s+(?:\d+|[a-e])$/,
    /^part\s+(?:\d+|[a-e])$/,
    /^(?:v|v\.|verso|verse)\s*\d+$/,
    /^(?:(?:primeiro|segundo|terceiro|cuarto|quinto|primer|segundo|tercer|cuarto|quinto)\s+)?(?:verso|verse|estrofe|estrofa)(?:\s+\d+)?$/,
    /^(?:pre[- ]?refrao|pre[- ]?coro|pre[- ]?chorus|prechorus)(?:\s+\d+)?$/,
    /^(?:pos[- ]?refrao|post[- ]?chorus|postchorus)(?:\s+\d+)?$/,
    /^(?:refrao|coro|chorus)(?:\s+\d+)?$/,
    /^(?:ponte|puente|bridge)(?:\s+\d+)?$/,
    /^(?:instrumental|interludio|interlude|turnaround)(?:\s+\d+)?$/,
    /^(?:solo|riff)(?:\s+(?:intro|introducao|introduccion|guitarra|violao|baixo|teclado|instrumental))?(?:\s+\d+)?$/,
    /^(?:ministracao|ministracion|espontaneo|spontaneous|vamp|tag|break)(?:\s+\d+)?$/,
    /^(?:final|fim|encerramento|cierre|outro|ending|coda)(?:\s+\d+)?$/,
  ];

  return patterns.some((pattern) => pattern.test(folded));
};

interface SectionPrefixMatch {
  label: string;
  remainder: string;
}

export const splitSongSectionPrefix = (line: string): SectionPrefixMatch | null => {
  const rawLine = String(line || "").replace(/\r/g, "");
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  // When a source puts chords on the same row as a bracketed section
  // (e.g. "[Intro] G#m7 E9"), Performance renders the section label on its
  // own row. Preserve the chord's ORIGINAL horizontal column by replacing
  // the removed prefix with spaces instead of trimming it away. This keeps
  // the first inline Intro row aligned with indented continuation rows.
  const bracketed = rawLine.match(/^(\s*)\[([^\]]+)\](\s*)(.*)$/);
  if (bracketed) {
    const bracketLabel = cleanSectionLabel(bracketed[2]);
    const foldedBracketLabel = foldSectionLabel(bracketLabel);
    const trailingContent = bracketed[4].trimEnd();
    const isKnownSection = isRecognizedSongSection(bracketLabel);
    const isSafeCustomSection =
      !!bracketLabel &&
      bracketLabel.length <= 80 &&
      !isChordToken(bracketLabel) &&
      !/^(?:tom|tono|key|capo|capotraste|cejilla|bpm)\b/.test(
        foldedBracketLabel,
      ) &&
      !/^(?:\d+|x\s*\d+|\d+\s*x)$/.test(foldedBracketLabel) &&
      (!trailingContent || isChordOnlyCandidate(trailingContent.trim()));

    if (isKnownSection || isSafeCustomSection) {
      const chordColumnPrefix =
        " ".repeat(
          bracketed[1].length +
            bracketed[2].length +
            2 +
            bracketed[3].length,
        );

      return {
        label: bracketLabel,
        remainder: trailingContent
          ? chordColumnPrefix + trailingContent
          : "",
      };
    }
  }

  const wholeLabel = trimmed.replace(/\s*[:.]\s*$/, "");
  if (isRecognizedSongSection(wholeLabel)) {
    return {
      label: cleanSectionLabel(wholeLabel),
      remainder: "",
    };
  }

  const colonSeparated = trimmed.match(/^(.{1,48}?)\s*[:]\s*(.+)$/);
  if (
    colonSeparated &&
    isRecognizedSongSection(colonSeparated[1]) &&
    colonSeparated[2].trim()
  ) {
    return {
      label: cleanSectionLabel(colonSeparated[1]),
      remainder: colonSeparated[2].trim(),
    };
  }

  // Preserve legacy chord sources such as "Intro C G Am" while still
  // refusing normal lyric sentences. We only split an undelimited prefix
  // when the remainder is independently a chord line.
  const parts = trimmed.split(/\s+/);
  const maxPrefixWords = Math.min(parts.length - 1, 5);
  for (let prefixSize = maxPrefixWords; prefixSize >= 1; prefixSize -= 1) {
    const prefix = parts.slice(0, prefixSize).join(" ");
    const remainder = parts.slice(prefixSize).join(" ");
    if (
      remainder &&
      isRecognizedSongSection(prefix) &&
      isChordLine(remainder)
    ) {
      return {
        label: cleanSectionLabel(prefix),
        remainder,
      };
    }
  }

  return null;
};

export const isChordLine = (line: string): boolean => {
  const trimmedLine = line.trim();
  if (trimmedLine === "") return false;

  const sectionPrefix = splitSongSectionPrefix(trimmedLine);
  const chordCandidate =
    sectionPrefix && sectionPrefix.remainder
      ? sectionPrefix.remainder
      : trimmedLine;

  return isChordOnlyCandidate(chordCandidate);
};

export type ParsedSongLine = {
  type: "section" | "chord" | "lyric" | "technical";
  content: string;
  unplaced?: boolean;
  referenceKey?: string;
  setup?: TablatureSetup;
};

// Keep each run of chord rows and its following lyric in one responsive
// monospaced coordinate system. Independent soft wraps destroy chord/lyric
// alignment. Fit normal rows; exceptionally long rows retain readable text
// and can be scrolled together rather than clipping or splitting an accord.
export function renderAlignedChartRows(
  lines: ParsedSongLine[],
  renderLine: (line: ParsedSongLine, index: number) => React.ReactNode,
): React.ReactNode[] {
  const result: React.ReactNode[] = [];
  for (let index = 0; index < lines.length;) {
    const start = index;
    if (lines[index].type !== "chord") {
      result.push(renderLine(lines[index], index));
      index++;
      continue;
    }
    while (index < lines.length && lines[index].type === "chord") index++;
    if (index < lines.length && lines[index].type === "lyric" && lines[index].content.trim()) index++;
    const group = lines.slice(start, index);
    const columns = Math.max(1, ...group.map(line => {
      let count = 0;
      for (const char of line.content) count += char === "\t" ? 8 - count % 8 : 1;
      return count;
    }));
    // Tailwind monospace fonts occupy about .6em per column; reserve a small
    // margin for platform font metrics and keep the user's chosen size as cap.
    const fit = `min(1em, max(min(12px, 1em), calc(100cqw / ${Math.max(1, columns * 0.63)})))`;
    result.push(
      <div key={start} data-aligned-chart-row className="min-w-0 overflow-x-auto" style={{ containerType: "inline-size" }}>
        <div style={{ fontSize: fit, whiteSpace: "pre", width: "max-content", minWidth: "100%" }}>
          {group.map((line, offset) => renderLine(line, start + offset))}
        </div>
      </div>,
    );
  }
  return result;
}

export const parseChordsAndLyrics = (
  text: string,
  tabs: Array<{ section?: string | null; content?: string | null; referenceKey?: string; setup?: TablatureSetup }> = [],
): ParsedSongLine[] => {
  if (typeof text !== "string" || (!text && !tabs.length)) return [];

  const parsed: ParsedSongLine[] = [];
  // Reconstruct proven legacy rich-paste corruption before stripping its
  // marker. Otherwise duplicated lyrics and displaced chord rows survive.
  const sourceLines = normalizeChordDocumentStructure(repairChordImportFidelity(text)).split("\n");

  const technicalLines = new Set<number>();
  const numberedPart = (line: string) => /^\[?(?:parte|part)\s+\d+(?:\s+(?:de|of)\s+\d+)?\]?$/i.test(line.trim());
  // Keep tablature and its local helper labels together. Never infer a solo
  // merely from an instrumental chord progression or a numbered vocal verse.
  sourceLines.forEach((line, index) => {
    if (classifyLine(line, index, sourceLines).type !== LineType.TAB_LINE) return;
    technicalLines.add(index);
    const helpers: number[] = [];
    for (let j = index - 1; j >= 0; j--) {
      if (numberedPart(sourceLines[j])) {
        helpers.push(j);
        helpers.forEach(helper => technicalLines.add(helper));
        break;
      }
      if (!sourceLines[j].trim() || isChordLine(sourceLines[j])) helpers.push(j);
      else break;
    }
  });
  let inSolo = false;
  sourceLines.forEach((line, index) => {
    const section = splitSongSectionPrefix(line);
    if (section && !numberedPart(line)) {
      inSolo = /^(?:solo|riff|tab(?:latura)?|dedilhado|punteo)\b/i.test(cleanSectionLabel(section.label));
    }
    // A vocal line after a riff can resume without a new section header.
    // Keep ambiguous text visible rather than hiding a sung passage.
    if (inSolo && !section && !numberedPart(line) && line.trim() &&
        !technicalLines.has(index) && !isChordLine(line) &&
        !/^\s*(?:\([^)]*\)\s*$|\[?(?:capo(?:traste)?|tuning|afinac[aã]o)\b)/i.test(line)) {
      const kind = classifyLine(line, index, sourceLines).type;
      if (kind === LineType.LYRIC_LINE || kind === LineType.CHORD_AND_LYRIC_LINE) {
        inSolo = false;
        // Keep the chord row immediately preceding resumed vocals aligned
        // with that lyric, not in the technical passage.
        if (index > 0 && isChordLine(sourceLines[index - 1])) {
          technicalLines.delete(index - 1);
        }
      }
    }
    if (inSolo) technicalLines.add(index);
  });

  const pushTechnical = (content: string) => {
    const previous = parsed[parsed.length - 1];
    if (previous?.type === 'technical') previous.content += '\n' + content;
    else parsed.push({ type: 'technical', content });
  };

  sourceLines.forEach((line, index) => {
    if (technicalLines.has(index)) {
      pushTechnical(line);
      return;
    }
    const section = splitSongSectionPrefix(line);

    if (section) {
      parsed.push({
        type: "section",
        content: `[${section.label}]`,
      });

      if (section.remainder) {
        parsed.push({
          type: isChordLine(section.remainder) ? "chord" : "lyric",
          content: section.remainder,
        });
      }
      return;
    }

    parsed.push({
      type: isChordLine(line) ? "chord" : "lyric",
      content: line,
    });
  });

  // Older imports already extracted the tab rows, leaving numbered labels
  // behind. Reattach stored tabs without changing the saved chart.
  for (let i = parsed.length - 1; i >= 0; i--) {
    if (numberedPart(parsed[i].content) && tabs.some(tab => tab.content?.trim())) {
      let end = i + 1;
      while (end < parsed.length && parsed[end].type !== 'section' &&
        (parsed[end].type === 'chord' || !parsed[end].content.trim())) end++;
      if (end === parsed.length || parsed[end].type === 'section' || parsed[end].type === 'technical') {
        const content = parsed.slice(i, end).map(line => line.content).join('\n');
        parsed.splice(i, end - i, { type: 'technical', content });
      }
    }
  }
  // Remove empty technical-only section headings from the section navigator.
  for (let i = parsed.length - 1; i >= 0; i--) {
    if (parsed[i].type !== 'section') continue;
    let end = i + 1;
    while (end < parsed.length && parsed[end].type !== 'section') end++;
    const body = parsed.slice(i + 1, end);
    if (body.some(line => line.type === 'technical') &&
        body.every(line => line.type === 'technical' || !line.content.trim())) {
      const content = [parsed[i].content, ...body.map(line => line.content)].join('\n');
      parsed.splice(i, end - i, { type: 'technical', content });
    }
  }
  // Some legacy imports retained a chord-only helper under a duplicate vocal
  // heading after extracting its tab. Old imports sometimes attached all tabs
  // to Intro, so require a duplicate heading and stored tabs rather than a
  // reliable legacy tab section label. Keep the helper accessible.
  for (let i = parsed.length - 1; i >= 0; i--) {
    if (parsed[i].type !== 'section') continue;
    const key = foldSectionLabel(cleanSectionLabel(parsed[i].content));
    let end = i + 1;
    while (end < parsed.length && parsed[end].type !== 'section') end++;
    if (end < parsed.length && foldSectionLabel(cleanSectionLabel(parsed[end].content)) === key &&
        tabs.some(tab => tab.content?.trim()) &&
        parsed.slice(i + 1, end).every(line => line.type === 'chord' || !line.content.trim())) {
      const content = parsed.slice(i, end).map(line => line.content).join('\n');
      parsed.splice(i, end - i, { type: 'technical', content });
    }
  }
  const groupedTabs = new Map<string, {section: string; referenceKey?: string; setup?: TablatureSetup; contents: string[]}>();
  tabs.forEach(tab => {
    if (!tab.content?.trim()) return;
    const label = tab.section?.trim() || '';
    const section = foldSectionLabel(label);
    const referenceKey = tab.referenceKey && isValidKey(tab.referenceKey) ? tab.referenceKey : undefined;
    const setup = tab.setup;
    const groupId = JSON.stringify([section, referenceKey ?? null, tabSetupKey(setup)]);
    const group = groupedTabs.get(groupId) || {section, referenceKey, setup, contents: []};
    group.contents.push(tab.content);
    groupedTabs.set(groupId, group);
  });
  groupedTabs.forEach(({contents, section: key, referenceKey, setup}) => {
    const content = contents.join('\n\n');
    // Prefer the complete label. An explicit occurrence can also match repeated
    // headings such as "Refrão" when the saved tab is labeled "Refrão 2".
    const findSections = (label: string) => parsed.flatMap((line, index) =>
      line.type === 'section' && foldSectionLabel(cleanSectionLabel(line.content)) === label ? [index] : []
    );
    const exactMatches = findSections(key);
    const occurrence = key.match(/^(.+) ([1-9]\d*)$/);
    const sectionIndex = exactMatches.length === 1 ? exactMatches[0] :
      exactMatches.length === 0 && occurrence ? (findSections(occurrence[1])[Number(occurrence[2]) - 1] ?? -1) : -1;
    let insertAt = sectionIndex < 0 ? parsed.length : sectionIndex + 1;
    if (sectionIndex >= 0) {
      while (insertAt < parsed.length && parsed[insertAt].type !== 'section') insertAt++;
    }
    const scope = sectionIndex < 0 ? parsed : parsed.slice(sectionIndex + 1, insertAt);
    if (!scope.some(line => line.type === 'technical' && line.content === content && line.referenceKey === referenceKey && tabSetupKey(line.setup) === tabSetupKey(setup))) {
      parsed.splice(insertAt, 0, { type: 'technical', content, ...(referenceKey ? {referenceKey} : {}), ...(setup ? {setup} : {}), ...(sectionIndex < 0 ? { unplaced: true } : {}) });
    }
  });
  // Blank separators inside multipart tabs must not create extra controls.
  for (let i = parsed.length - 1; i >= 0; i--) {
    if (parsed[i].type !== 'technical') continue;
    let next = i + 1;
    while (next < parsed.length && !parsed[next].content.trim()) next++;
    if (parsed[next]?.type === 'technical' && parsed[next].unplaced === parsed[i].unplaced && parsed[next].referenceKey === parsed[i].referenceKey && tabSetupKey(parsed[next].setup) === tabSetupKey(parsed[i].setup)) {
      parsed[i].content += '\n\n' + parsed[next].content;
      parsed.splice(i + 1, next - i);
    }
  }
  return parsed;
};

export const TechnicalPassage: React.FC<{
  content: string;
  color: string;
  showByDefault?: boolean;
  section?: string;
  unplaced?: boolean;
  referenceKey?: string;
  performanceKey?: string;
  baseKey?: string;
  transpose?: number;
  setup?: TablatureSetup;
  notation?: MusicalNotation;
}> = ({ content, color, showByDefault, section, unplaced, referenceKey, performanceKey, baseKey, transpose, setup, notation = 'musical' }) => {
  const { t } = useTranslation();
  const lines = content.split('\n');
  const isTabRow = (line: string, index: number) =>
    classifyLine(line, index, lines).type === LineType.TAB_LINE || (!!setup?.tuning && hasAsciiTabRows(line));
  const isTab = lines.some(isTabRow);
  const accompaniment = lines.flatMap((line, index) => {
    if (!line.trim() || isTabRow(line, index)) return [];
    const section = splitSongSectionPrefix(line);
    if (section && (!section.remainder || isChordLine(section.remainder))) {
      return [{ index, label: section.label, chords: section.remainder.trim() }];
    }
    if (/^\[?(?:parte|part)\s+\d+\s+(?:de|of)\s+\d+\]?$/i.test(line.trim())) {
      return [{ index, label: line.trim(), chords: '' }];
    }
    return isChordLine(line) ? [{ index, label: '', chords: line }] : [];
  });
  const hasSoloContent = isTab || accompaniment.length < lines.filter(line => line.trim()).length;
  const hasReference = !!referenceKey && isValidKey(referenceKey);
  const semitones = hasReference && referenceKey
    ? baseKey && isValidKey(baseKey) && transpose !== undefined
      ? getSignedSemitones(referenceKey,baseKey).signedSemitones + transpose
      : performanceKey && isValidKey(performanceKey) ? getSignedSemitones(referenceKey,performanceKey).signedSemitones : transpose ?? 0
    : transpose ?? 0;
  const result = React.useMemo(()=>isTab ? transposeAsciiTab(content,semitones,setup) : null,[isTab,content,semitones,setup]);
  const [original,setOriginal]=React.useState(false);
  const converted=result?.status==='transposed';
  const unavailable=result?.status==='unsupported'||result?.status==='unplayable';
  // Keep the accompaniment outside the disclosure in both states. Only
  // positively identified chord rows are removed from the technical display;
  // part labels, fingering, annotations and original whitespace are retained.
  const selectedTechnicalContent = converted && !original ? result.content : content;
  const technicalRows = selectedTechnicalContent.split('\n');
  const accompanimentByIndex = new Map<number, { index: number; label: string; chords: string }>(accompaniment.map(row => [row.index, row]));
  const technicalDisplay = technicalRows.length === lines.length
    ? technicalRows.flatMap((line, index) => {
        const row = accompanimentByIndex.get(index);
        if (!row?.chords) return [line];
        return row.label ? [row.label] : [];
      }).join('\n')
    : selectedTechnicalContent;
  return (
    <div className="group/passage my-3 min-w-0 max-w-full" style={{ color }} onClick={event => event.stopPropagation()}>
      {accompaniment.length > 0 && (
        <div data-testid="technical-accompaniment" className="space-y-1 border-l-2 border-current/35 pl-3">
          {accompaniment.some(row => row.chords) && <div className="font-sans text-[0.68em] font-medium tracking-wide opacity-80">{t('technicalParts.harmonic_base')}</div>}
          {accompaniment.map(({ index, label, chords }) => (
            <div key={index} className="flex flex-wrap items-baseline gap-x-3">
              {label && <span className="font-sans text-[0.75em] font-semibold">{label}</span>}
              {chords && <span className="font-mono font-semibold"><MusicalChordLine value={chords} notation={notation === 'ascii' ? 'ascii' : 'musical'} /></span>}
            </div>
          ))}
        </div>
      )}
      {hasSoloContent && <details open={isTab && showByDefault} className="group mt-2 min-w-0 max-w-full rounded-xl border border-current/15 bg-current/5 px-3 text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none select-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg border border-current/20 text-lg leading-none transition-transform group-open:rotate-90 motion-reduce:transition-none">›</span>
          <span className="group-open:hidden">
            {unplaced ? t('technicalParts.view_unplaced_tab') :
              isTab && section ? t('technicalParts.view_tab_in_section', { section }) :
                isTab ? t('technicalParts.view_tab') : t('technicalParts.view_solo')}
          </span>
          <span className="hidden group-open:inline">{isTab ? t('technicalParts.hide_tab') : t('technicalParts.hide_solo')}</span>
        </summary>
        {isTab && (
          <div className="whitespace-normal py-2 text-xs opacity-80 space-y-1">
            {converted && !original ? <p className="font-medium">{t('technicalParts.tab_transposed',{shift:semitones>0?'+'+semitones:String(semitones)})}</p>
              : <p>{t('technicalParts.key_notice')}</p>}
            {converted && !original && result.relocated && <p>{t('technicalParts.tab_relocated')}</p>}
            {converted && !original && !hasReference && <p>{t('technicalParts.tab_relative')}</p>}
            {unavailable && <p role="alert" className="font-medium">{t(result.status==='unplayable'?'technicalParts.tab_unplayable':'technicalParts.tab_unsupported')}</p>}
            {converted && <button type="button" className="min-h-11 underline" onClick={()=>setOriginal(value=>!value)}>{t(original?'technicalParts.tab_show_transposed':'technicalParts.tab_show_original')}</button>}
            {setup && <p>{t('technicalParts.tab_setup_summary',{tuning:setup.tuning?.join(' ') || t('technicalParts.tab_tuning_auto'),capo:setup.capo??0,frets:setup.maxFret??24})}</p>}
            <p>{referenceKey && isValidKey(referenceKey)
              ? t('technicalParts.tab_reference', {key:referenceKey})
              : t('technicalParts.tab_reference_unknown')}</p>
            {(!converted || original) && referenceKey && performanceKey && isValidKey(referenceKey) && isValidKey(performanceKey) &&
              !areKeysEnharmonicallyEquivalent(referenceKey, performanceKey) &&
              <p className="font-medium">{t('technicalParts.tab_key_mismatch',{reference:referenceKey, current:performanceKey})}</p>}
          </div>
        )}
        <pre className="mb-2 overflow-x-auto whitespace-pre rounded-lg border border-current/10 bg-black/20 p-2.5 font-mono text-[0.95em] leading-relaxed focus-visible:outline-2 focus-visible:outline-current" tabIndex={0}>
          {technicalDisplay.replace(/^\n+|\n+$/g, '')}
        </pre>
      </details>}
    </div>
  );
};

export const parseLyricsAndSections = (text: string): ParsedSongLine[] => {
  if (!text || typeof text !== "string") return [];

  const parsed: ParsedSongLine[] = [];
  text
    .replace(/\r/g, "")
    .split("\n")
    .forEach((line) => {
      const section = splitSongSectionPrefix(line);
      if (section) {
        parsed.push({
          type: "section",
          content: `[${section.label}]`,
        });
        if (section.remainder) {
          parsed.push({ type: "lyric", content: section.remainder });
        }
      } else {
        parsed.push({ type: "lyric", content: line });
      }
    });

  return parsed;
};

export interface SongSectionNavigatorItem {
  index: number;
  label: string;
  displayLabel: string;
  occurrence: number;
  totalOccurrences: number;
}

export const buildSongSectionNavigatorItems = (
  parsedContent: ParsedSongLine[],
): SongSectionNavigatorItem[] => {
  const sections = parsedContent
    .map((line, index) =>
      line.type === "section"
        ? {
            index,
            label: cleanSectionLabel(line.content),
          }
        : null,
    )
    .filter(
      (section): section is { index: number; label: string } =>
        !!section && !!section.label,
    );

  const totals = new Map<string, number>();
  sections.forEach((section) => {
    const key = foldSectionLabel(section.label);
    totals.set(key, (totals.get(key) || 0) + 1);
  });

  const seen = new Map<string, number>();
  return sections.map((section) => {
    const key = foldSectionLabel(section.label);
    const occurrence = (seen.get(key) || 0) + 1;
    seen.set(key, occurrence);
    const totalOccurrences = totals.get(key) || 1;

    return {
      ...section,
      occurrence,
      totalOccurrences,
      displayLabel:
        totalOccurrences > 1
          ? `${section.label} ${occurrence}`
          : section.label,
    };
  });
};

export const lightThemeColors = {
  lyrics: ["#0f172a", "#334155", "#1e3a8a", "#881337", "#166534", "#701a75"],
  chords: [
    "#2563EB", "#DC2626", "#16a34a", "#d97706", "#9333ea", "#be185d", "#0d9488", "#57534e",
  ],
};

export const darkThemeColors = {
  lyrics: ["#f8fafc", "#cbd5e1", "#93c5fd", "#fef08a", "#86efac", "#f5d0fe"],
  chords: [
    "#fbbf24", "#facc15", "#60a5fa", "#34d399", "#f472b6", "#a78bfa", "#22d3ee", "#fb923c",
  ],
};

interface ChordsRendererProps {
  parsedContent: ReturnType<typeof parseChordsAndLyrics>;
  transpose: number;
  isPowerSave?: boolean;
  activeChordsColor: string;
  activeLyricsColor: string;
  baseKey?: string;
  performanceKey?: string;
  sectionRefs?: React.MutableRefObject<Map<number, HTMLDivElement | null>>;
  className?: string;
  style?: React.CSSProperties;
}

export const ChordsRenderer: React.FC<ChordsRendererProps> = ({
  parsedContent,
  transpose,
  isPowerSave = false,
  activeChordsColor,
  activeLyricsColor,
  baseKey,
  performanceKey,
  sectionRefs,
  className,
  style
}) => {
  if (parsedContent.length === 0) {
    return (
      <div className="text-center text-slate-400 py-24 font-medium">
        Nenhuma cifra disponível.
      </div>
    );
  }

  return (
    <div className={`whitespace-pre-wrap ${className || ""}`} style={style}>
      {renderAlignedChartRows(parsedContent, (line, index) => {
        const isPrevChord = index > 0 && parsedContent[index - 1]?.type === "chord";
        const isPrevSection = index > 0 && parsedContent[index - 1]?.type === "section";
        const isNextLyric = index < parsedContent.length - 1 && parsedContent[index + 1]?.type === "lyric";

        if (line.type === "technical") {
          return <TechnicalPassage key={index} content={line.content} color={activeChordsColor} unplaced={line.unplaced} referenceKey={line.referenceKey} baseKey={baseKey} performanceKey={performanceKey} transpose={transpose} setup={line.setup} />;
        }
        if (line.type === "section") {
          return (
            <div
              key={index}
              ref={(el) => {
                if (sectionRefs) {
                  if (el) sectionRefs.current.set(index, el);
                  else sectionRefs.current.delete(index);
                }
              }}
              className={`inline-flex items-center gap-2 px-3 py-1.5 ${index === 0 ? "mt-1" : "mt-5"} mb-2 text-[0.75em] font-black tracking-[0.1em] uppercase rounded-xl border border-black/10 dark:border-white/[0.08] bg-black/5 dark:bg-white/5 backdrop-blur-md shadow-sm`}
              style={{ color: activeChordsColor }}
            >
              {line.content.replace(/^\[?|\]?:?$/g, "")}
            </div>
          );
        } else if (line.type === "chord") {
          return (
            <div
              key={index}
              className="font-mono font-bold tracking-normal"
              style={{
                color: activeChordsColor,
                marginBottom: isNextLyric ? "-0.1em" : "0",
                marginTop: isPrevChord ? "0" : isPrevSection ? "0.15em" : "0.8em",
                textShadow: "0 1px 2px rgba(0,0,0,0.1)",
              }}
            >
              <motion.div
                key={transpose}
                initial={{ opacity: 0.5, y: isPowerSave ? 0 : -2 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: isPowerSave ? 0 : 0.2, ease: "easeOut" }}
              >
                <MusicalChordLine value={line.content || " "} preserveRow />
              </motion.div>
            </div>
          );
        } else if (line.content.trim() === "") {
          return (
            <div
              key={index}
              aria-hidden="true"
              style={{ height: "0.55em" }}
            />
          );
        } else {
          return (
            <div
              key={index}
              className="font-mono font-semibold tracking-normal"
              style={{
                color: activeLyricsColor,
                marginBottom: "0",
                paddingBottom: isNextLyric ? "0" : "0",
              }}
            >
              {line.content}
            </div>
          );
        }
      })}
    </div>
  );
};