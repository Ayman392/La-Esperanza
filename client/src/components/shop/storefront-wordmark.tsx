"use client";

export interface StorefrontWordmarkProps {
  stamp?: string;
}

const BRAND_WORD = "ESPERANZA";

export function StorefrontWordmark({ stamp }: StorefrontWordmarkProps) {
  return (
    <span aria-hidden="true" className="cutline-word">
      {Array.from(BRAND_WORD, (letter, index) => (
        <span className="cutline-glyph" key={`${letter}-${index}`}>
          <span className="cutline-glyph-ink">{letter}</span>
        </span>
      ))}
      {stamp ? <span className="cutline-word-stamp">{stamp}</span> : null}
    </span>
  );
}
