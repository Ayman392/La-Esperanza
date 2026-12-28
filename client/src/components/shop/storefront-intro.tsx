"use client";

import { ArrowDown, ArrowUpRight } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, type CSSProperties } from "react";
import { StorefrontWordmark } from "./storefront-wordmark";
import { useStorefrontIntroMotion } from "./use-storefront-motion";

export interface IntroBottleSlide {
  src: string;
  x: number;
  y: number;
}

const INTRO_OFFSETS: readonly { x: number; y: number }[] = [
  { x: -0.08, y: 0.03 },
  { x: 0.06, y: 0.05 },
  { x: 0.09, y: -0.07 },
  { x: -0.07, y: 0.02 },
  { x: 0.04, y: 0.06 },
  { x: 0.08, y: 0.02 },
  { x: 0.05, y: -0.06 },
  { x: -0.05, y: 0.06 },
  { x: -0.06, y: -0.04 },
  { x: 0, y: 0 },
];

export function buildIntroBottleSlides(photoUrls: string[]): IntroBottleSlide[] {
  const unique = Array.from(new Set(photoUrls)).slice(0, INTRO_OFFSETS.length);
  return unique.map((src, index) => {
    // Anchor the final slide at center (0, 0) just like the original lockup
    const offset =
      index === unique.length - 1
        ? { x: 0, y: 0 }
        : (INTRO_OFFSETS[index] ?? { x: 0, y: 0 });
    return {
      src,
      x: offset.x,
      y: offset.y,
    };
  });
}

interface StorefrontIntroProps {
  slides: IntroBottleSlide[];
  focusSkip: boolean;
  onEnter: () => void;
  onComplete: () => void;
  onSkip: () => void;
}

export function StorefrontIntro({
  slides,
  focusSkip,
  onEnter,
  onComplete,
  onSkip,
}: StorefrontIntroProps) {
  const curtain = useRef<HTMLElement>(null);
  const skipButton = useRef<HTMLButtonElement>(null);

  useStorefrontIntroMotion(curtain, onEnter, onComplete);

  useEffect(() => {
    if (focusSkip) {
      skipButton.current?.focus({ preventScroll: true });
    }
  }, [focusSkip]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onSkip();
      }
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onSkip]);

  return (
    <section
      aria-label="Collection introduction"
      className="cutline-intro"
      data-replay={focusSkip || undefined}
      ref={curtain}
    >
      <button
        className="cutline-intro-skip"
        onClick={onSkip}
        ref={skipButton}
        type="button"
      >
        Skip intro <ArrowUpRight aria-hidden="true" />
      </button>

      <div className="cutline-intro-lockup">
        <div className="cutline-intro-word">
          <StorefrontWordmark />
        </div>

        <div aria-hidden="true" className="cutline-intro-art">
          {slides.map(({ src, x, y }, index) => (
            <span
              className="cutline-intro-layer"
              key={src}
              style={
                {
                  "--layer-x": `${x}em`,
                  "--layer-y": `${y}em`,
                  zIndex: index + 1,
                } as CSSProperties
              }
            >
              <span className="cutline-intro-face">
                <Image
                  alt=""
                  fill
                  priority={index === 0}
                  sizes="(max-width: 570px) 40vw, 220px"
                  src={src}
                />
              </span>
            </span>
          ))}
        </div>

        <span aria-hidden="true" className="cutline-intro-count">
          000
        </span>
      </div>

      <span className="cutline-intro-cue">
        Scroll to enter <ArrowDown aria-hidden="true" />
      </span>
    </section>
  );
}
