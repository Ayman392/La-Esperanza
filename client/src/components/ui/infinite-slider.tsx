"use client";

import { animate, motion, useMotionValue } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import useMeasure from "react-use-measure";
import { cn } from "@/lib/utils";

export type InfiniteSliderProps = {
  children: ReactNode;
  gap?: number;
  speed?: number;
  speedOnHover?: number;
  duration?: number;
  durationOnHover?: number;
  direction?: "horizontal" | "vertical";
  reverse?: boolean;
  className?: string;
};

export function InfiniteSlider({
  children,
  gap = 16,
  speed,
  speedOnHover,
  duration = 25,
  durationOnHover,
  direction = "horizontal",
  reverse = false,
  className,
}: InfiniteSliderProps) {
  const [ref, { width, height }] = useMeasure();
  const translation = useMotionValue(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [key, setKey] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPreference = () => {
      setReducedMotion(mediaQuery.matches);
    };
    const frame = window.requestAnimationFrame(syncPreference);
    mediaQuery.addEventListener("change", syncPreference);
    return () => {
      window.cancelAnimationFrame(frame);
      mediaQuery.removeEventListener("change", syncPreference);
    };
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      translation.set(0);
      return;
    }

    const trackSize = direction === "horizontal" ? width : height;
    if (trackSize <= 0) {
      return;
    }

    const loopDistance = trackSize + gap;
    const from = reverse ? -loopDistance : 0;
    const to = reverse ? 0 : -loopDistance;

    let loopDuration: number;
    if (speed !== undefined && speed > 0) {
      const activeSpeed =
        isHovered && speedOnHover !== undefined && speedOnHover > 0
          ? speedOnHover
          : speed;
      loopDuration = loopDistance / activeSpeed;
    } else {
      loopDuration =
        isHovered && durationOnHover !== undefined && durationOnHover > 0
          ? durationOnHover
          : duration;
    }

    let controls: ReturnType<typeof animate>;

    if (isTransitioning) {
      const remainingFraction = Math.abs(
        (translation.get() - to) / loopDistance,
      );
      controls = animate(translation, [translation.get(), to], {
        ease: "linear",
        duration: Math.max(0.01, loopDuration * remainingFraction),
        onComplete: () => {
          setIsTransitioning(false);
          setKey((prevKey) => prevKey + 1);
        },
      });
    } else {
      controls = animate(translation, [from, to], {
        ease: "linear",
        duration: loopDuration,
        repeat: Infinity,
        repeatType: "loop",
        repeatDelay: 0,
        onRepeat: () => {
          translation.set(from);
        },
      });
    }

    return () => {
      controls.stop();
    };
  }, [
    key,
    translation,
    speed,
    speedOnHover,
    duration,
    durationOnHover,
    isHovered,
    width,
    height,
    gap,
    isTransitioning,
    direction,
    reverse,
    reducedMotion,
  ]);

  const hasHoverSlowdown =
    !reducedMotion &&
    ((speed !== undefined && speedOnHover !== undefined) ||
      durationOnHover !== undefined);

  const hoverProps = hasHoverSlowdown
    ? {
        onHoverStart: () => {
          setIsTransitioning(true);
          setIsHovered(true);
        },
        onHoverEnd: () => {
          setIsTransitioning(true);
          setIsHovered(false);
        },
      }
    : {};

  const flexDirection = direction === "horizontal" ? "row" : "column";
  const trackStyle = {
    gap: `${gap}px`,
    flexDirection,
  } as const;

  return (
    <div className={cn("overflow-hidden", className)}>
      <motion.div
        className={cn(
          "flex",
          direction === "horizontal" ? "w-max" : "w-full",
        )}
        style={{
          ...(direction === "horizontal"
            ? { x: translation }
            : { y: translation }),
          gap: `${gap}px`,
          flexDirection,
        }}
        {...hoverProps}
      >
        <div className="flex shrink-0" ref={ref} style={trackStyle}>
          {children}
        </div>
        {!reducedMotion ? (
          <div
            aria-hidden="true"
            className="flex shrink-0"
            inert
            style={trackStyle}
          >
            {children}
          </div>
        ) : null}
      </motion.div>
    </div>
  );
}
