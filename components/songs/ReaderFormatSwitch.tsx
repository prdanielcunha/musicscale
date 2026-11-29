import React from "react";
import { AlignLeft, Music2 } from "lucide-react";
import { useTranslation } from "react-i18next";

export function ReaderFormatSwitch({ format, onSwitch }: {
  format: "lyrics" | "chords";
  onSwitch: () => void;
}) {
  const { t } = useTranslation();
  const options = [
    { value: "lyrics", icon: AlignLeft },
    { value: "chords", icon: Music2 },
  ] as const;

  return (
    <div role="group" aria-label={t("rehearsalClip.readerFormat")}
      className="inline-flex w-fit shrink-0 gap-0.5 rounded-xl border border-white/10 bg-white/[0.04] p-1 font-sans"
      onClick={event => event.stopPropagation()}>
      {options.map(({ value, icon: Icon }) => (
        <button key={value} type="button" aria-pressed={format === value}
          onClick={format === value ? undefined : onSwitch}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-slate-300 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300 aria-pressed:bg-[#32304b] aria-pressed:text-white sm:text-sm">
          <Icon size={15} aria-hidden />
          {t(`rehearsalClip.${value}`)}
        </button>
      ))}
    </div>
  );
}
