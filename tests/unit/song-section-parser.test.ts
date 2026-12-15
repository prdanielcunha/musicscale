import { classifyLine, extractTabs } from "../../utils/chordEngine";
import { describe, expect, it } from "vitest";
import {
  buildSongSectionNavigatorItems,
  isRecognizedSongSection,
  parseChordsAndLyrics,
  parseLyricsAndSections,
} from "../../components/songs/ChordsRenderer";

describe("worship song section parser", () => {
  it("splits an inline Intro heading while preserving the original chord column", () => {
    const parsed = parseChordsAndLyrics("[Intro] C Am F7M Am F7M\n[Primeira Parte]\nC\nFoi por amor");

    expect(parsed.slice(0, 4)).toEqual([
      { type: "section", content: "[Intro]" },
      { type: "chord", content: "        C Am F7M Am F7M" },
      { type: "section", content: "[Primeira Parte]" },
      { type: "chord", content: "C" },
    ]);
  });

  it("recognizes common Portuguese, English and Spanish-style worship structure labels", () => {
    [
      "Intro",
      "Introdução",
      "Introducción",
      "Início",
      "Abertura",
      "Parte Inicial",
      "Primeira Parte",
      "Primeira Estrofe",
      "1ª Parte",
      "1º Verso",
      "V1",
      "V2",
      "Primera Parte",
      "2ª Parte",
      "Parte 3",
      "Verso 1",
      "Pré-Refrão",
      "Pre-Refrão",
      "Pré-Coro",
      "Pre-Chorus",
      "Refrão",
      "Coro",
      "Chorus",
      "Ponte",
      "Puente",
      "Bridge",
      "Instrumental",
      "Interlúdio",
      "Solo",
      "Tab - Solo Intro",
      "Ministração",
      "Espontâneo",
      "Final",
      "Fim",
      "Outro",
      "Ending",
      "Coda",
    ].forEach((label) => {
      expect(isRecognizedSongSection(label), label).toBe(true);
    });
  });

  it("preserves legacy undelimited section + chord lines", () => {
    const parsed = parseChordsAndLyrics("Intro C G Am F\nPrimeira Parte C\nExiste um nome");

    expect(parsed.slice(0, 5)).toEqual([
      { type: "section", content: "[Intro]" },
      { type: "chord", content: "C G Am F" },
      { type: "section", content: "[Primeira Parte]" },
      { type: "chord", content: "C" },
      { type: "lyric", content: "Existe um nome" },
    ]);
  });

  it("accepts safe custom bracketed section names for personalized Performance navigation", () => {
    const parsed = parseChordsAndLyrics(
      "[Verso]\nC\nGraça sem fim\n[Lead Guitar]\nAm F C G\n[Keys Atmosphere] Dm G",
    );
    const items = buildSongSectionNavigatorItems(parsed);

    expect(items.map((item) => item.label)).toEqual([
      "Verso",
      "Lead Guitar",
      "Keys Atmosphere",
    ]);
    expect(
      parsed.some(
        (line) => line.type === "chord" && line.content.trim() === "Dm G",
      ),
    ).toBe(true);
  });

  it("does not mistake ChordPro chords, key metadata, or numeric markers for custom sections", () => {
    const parsed = parseChordsAndLyrics(
      "[C]Graça que me alcançou\n[Am]Hoje eu vivo\n[Key G]\n[Capo 2]\n[2]\nC G Am F",
    );
    const sectionLabels = buildSongSectionNavigatorItems(parsed).map(
      (item) => item.label,
    );

    expect(sectionLabels).toEqual([]);
    expect(
      parsed.some(
        (line) => line.type === "section" && line.content.includes("Key"),
      ),
    ).toBe(false);
    expect(
      parsed.some(
        (line) => line.type === "section" && line.content.includes("Capo"),
      ),
    ).toBe(false);
  });

  it("keeps technical solo headings inside a collapsed passage without adding navigation items", () => {
    const parsed = parseChordsAndLyrics(
      "[Tab - Solo Intro]\n(sem capotraste)\n[Capotraste 2]\nC G Am F",
    );

    expect(parsed[0].type).toBe("technical");
    expect(parsed[0].content).toContain("[Tab - Solo Intro]");
    expect(buildSongSectionNavigatorItems(parsed)).toEqual([]);
    expect(parsed.some((line) => line.type === "section" && line.content.includes("Capotraste"))).toBe(false);
  });

  it("keeps resumed vocals and their chord row visible after a riff without a new heading", () => {
    const chart = [
      "[Refrão]", "A B", "Primeira linha cantada",
      "[Riff]", "F#m G#m", "e|--3-5--|", "B|-------|",
      "    C#m       A", "Segunda linha cantada",
      "B", "Terceira linha cantada", "[Ponte]", "G", "Outra linha",
    ].join("\n");
    const parsed = parseChordsAndLyrics(chart);
    const resumed = parsed.findIndex(line => line.content === "Segunda linha cantada");
    expect(resumed).toBeGreaterThan(0);
    expect(parsed[resumed]).toEqual({ type: "lyric", content: "Segunda linha cantada" });
    expect(parsed[resumed - 1]).toEqual({ type: "chord", content: "    C#m       A" });
    expect(parsed).toContainEqual({ type: "lyric", content: "Terceira linha cantada" });
    const technical = parsed.filter(line => line.type === "technical").map(line => line.content).join("\n");
    expect(technical).toContain("e|--3-5--|");
    expect(technical).toContain("F#m G#m");
    expect(technical).not.toContain("Segunda linha cantada");
  });

  it("numbers repeated sections so a conductor can choose the exact occurrence", () => {
    const parsed = parseChordsAndLyrics(
      "[Intro]\nC\n[Refrão]\nF\n[Refrão]\nG\n[Ponte]\nAm\n[Final]\nC",
    );
    const items = buildSongSectionNavigatorItems(parsed);

    expect(items.map((item) => item.displayLabel)).toEqual([
      "Intro",
      "Refrão 1",
      "Refrão 2",
      "Ponte",
      "Final",
    ]);
    expect(items[1].index).not.toBe(items[2].index);
  });

  it("places a stored tab at the explicit occurrence of a repeated section", () => {
    const parsed = parseChordsAndLyrics(
      "[Refrão]\nC\nPrimeira letra\n[Refrão]\nG\nSegunda letra\n[Final]\nC",
      [{ section: "Refrão 2", content: "e|--3-5--|\nB|-------|" }],
    );

    const headings = buildSongSectionNavigatorItems(parsed);
    const tab = parsed.findIndex(line => line.type === "technical");
    expect(tab).toBeGreaterThan(headings[1].index);
    expect(tab).toBeLessThan(headings[2].index);
    expect(parsed[tab].unplaced).toBeUndefined();
  });

  it("extracts tabs into the previous section before changing the heading", () => {
    const text = [
      "[Refrão]", "C", "Primeira letra", "  e|--3-5--|",
      "[Refrão]", "G", "Segunda letra", "e|--5-7--|",
      "[Final]", "C",
    ];
    const { tabs, cleanCls } = extractTabs(text.map((line, index) => classifyLine(line, index, text)));

    expect(tabs).toEqual([
      { section: "Refrão 1", content: "  e|--3-5--|" },
      { section: "Refrão 2", content: "e|--5-7--|" },
    ]);
    const parsed = parseChordsAndLyrics(cleanCls.map(line => line.originalText).join("\n"), tabs);
    const headings = buildSongSectionNavigatorItems(parsed);
    const blocks = parsed.map((line, index) => ({ ...line, index })).filter(line => line.type === "technical");
    expect(blocks[0].index).toBeLessThan(headings[1].index);
    expect(blocks[1].index).toBeGreaterThan(headings[1].index);
    expect(blocks[1].index).toBeLessThan(headings[2].index);
  });

  it("preserves an ordinary song heading that starts with Tab", () => {
    const text = ["[Tabernáculo]", "C", "Cantamos juntos", "e|--3-5--|"];
    const { tabs, cleanCls } = extractTabs(text.map((line, index) => classifyLine(line, index, text)));
    expect(cleanCls[0].originalText).toBe("[Tabernáculo]");
    expect(tabs[0].section).toBe("Tabernáculo");
  });

  it("keeps a tab with an ambiguous heading accessible without guessing the occurrence", () => {
    const parsed = parseChordsAndLyrics(
      "[Refrão]\nC\nPrimeira letra\n[Refrão]\nG\nSegunda letra",
      [{ section: "Refrão", content: "e|--3-5--|\nB|-------|" }],
    );

    expect(parsed.at(-1)).toEqual({
      type: "technical",
      content: "e|--3-5--|\nB|-------|",
      unplaced: true,
    });
  });

  it("uses the same section recognition in lyrics", () => {
    const parsed = parseLyricsAndSections(
      "[Introdução]\nOh oh\n[Primeira Parte]\nExiste um nome\n[Pré-Refrão]\nE esse nome\n[Final]\nAmém",
    );
    const labels = buildSongSectionNavigatorItems(parsed).map((item) => item.label);

    expect(labels).toEqual(["Introdução", "Primeira Parte", "Pré-Refrão", "Final"]);
  });
});
