import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

describe('past scale card responsive clone action', () => {
  it('wraps the action footer and keeps the clone button compact and accessible', () => {
    const page = read('pages/ScalesPage.tsx');
    const footer = page.slice(page.indexOf('{/* Actions / Meta Block */}'), page.indexOf('{showAddPopover && (', page.indexOf('{/* Actions / Meta Block */}')));
    expect(footer).toContain('flex-row flex-wrap sm:flex-nowrap sm:flex-col');
    expect(footer).toContain('flex max-w-full flex-wrap items-center justify-end');
    expect(footer).toContain('size-11 shrink-0');
    expect(footer).toContain('hidden xl:inline whitespace-nowrap');
    expect(footer).toContain('aria-label={t("scaleModal.cloneTitle")}');
    expect(footer).toContain('title={t("scaleModal.cloneTitle")}');
    expect(footer).toContain('e.stopPropagation(); onClone(scale);');
    expect(footer).toContain('{isPast && onClone && (');
    expect(footer).toContain('<Can I="musicscale.scales.manage">');
    expect(footer).not.toContain('<div className="ml-1" onClick');
  });

  it.each([['pt', 'Clonar'], ['en', 'Clone'], ['es', 'Clonar']])('localizes the compact action in %s', (locale, expected) => {
    const dictionary = JSON.parse(read(`locales/${locale}.json`));
    expect(dictionary.scaleModal.cloneAction).toBe(expected);
    expect(dictionary.scaleModal.cloneTitle).toBeTruthy();
  });
});
