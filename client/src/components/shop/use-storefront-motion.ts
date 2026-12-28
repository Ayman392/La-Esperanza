"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollSmoother } from "gsap/ScrollSmoother";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useEffect, useRef, type RefObject } from "react";

gsap.registerPlugin(useGSAP, ScrollTrigger, ScrollSmoother);

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useStorefrontIntroMotion(
  curtain: RefObject<HTMLElement | null>,
  enter: () => void,
  complete: () => void,
) {
  const events = useRef({ enter, complete });
  useEffect(() => {
    events.current = { enter, complete };
  }, [enter, complete]);

  useGSAP(
    () => {
      const element = curtain.current;
      const stage = element?.closest(".cutline");
      const outer = stage?.querySelector(".cutline-shop-outer");
      const inner = stage?.querySelector(".cutline-shop-inner");
      const shop = stage?.querySelector(".cutline-shop");
      if (!element || !outer || !inner || !shop) return;

      const word = element.querySelector(".cutline-intro-word");
      const glyphs = element.querySelectorAll(".cutline-glyph-ink");
      const layers = element.querySelectorAll(".cutline-intro-face");
      const count = element.querySelector(".cutline-intro-count");
      const counter = { value: 0 };
      let requested = false;
      let finished = false;

      const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
      const finish = () => {
        if (finished) return;
        finished = true;
        events.current.complete();
      };

      if (motion.matches) {
        finish();
        return;
      }

      const motionChange = (event: MediaQueryListEvent) => {
        if (event.matches) finish();
      };
      motion.addEventListener("change", motionChange);

      const arrival = gsap
        .timeline({
          paused: true,
          defaults: { duration: 1.05, ease: "power1.inOut" },
          onStart: () => events.current.enter(),
          onComplete: finish,
        })
        .set(outer, { autoAlpha: 1 }, 0)
        .fromTo(
          [outer, inner],
          { yPercent: (index: number) => (index ? -100 : 100) },
          { yPercent: 0, immediateRender: false },
          0,
        )
        .fromTo(
          shop,
          { y: () => window.innerHeight * 0.15 },
          { y: 0, immediateRender: false },
          0,
        )
        .to(element, { yPercent: -15 }, 0);

      const stack = gsap.timeline({
        paused: true,
        onComplete: () => {
          if (requested) stack.reverse();
        },
        onReverseComplete: () => {
          arrival.play();
        },
      });

      if (layers.length > 0) {
        stack.fromTo(
          layers,
          { autoAlpha: 0, scale: 0.96 },
          {
            autoAlpha: 1,
            scale: 1,
            duration: 0.04,
            stagger: 0.13,
            ease: "steps(1)",
          },
          0.16,
        );
      }

      stack
        .fromTo(
          glyphs,
          { yPercent: 112 },
          {
            yPercent: 0,
            stagger: { amount: 1.04 },
            duration: 0.42,
            ease: "expo.out",
          },
          0,
        )
        .set(word, { zIndex: 2 }, 1.08)
        .set(word, { zIndex: 0 }, 1.3);

      gsap.set(word, { visibility: "visible" });
      gsap.to(counter, {
        value: 100,
        duration: 1.5,
        ease: "power2.out",
        onUpdate: () => {
          if (count) {
            count.textContent = String(Math.floor(counter.value)).padStart(
              3,
              "0",
            );
          }
        },
      });

      function enterShop() {
        if (requested || finished) return;
        requested = true;
        if (stack.progress() === 1) stack.reverse();
      }

      const observer = ScrollTrigger.observe({
        target: element,
        type: "wheel,touch,pointer",
        wheelSpeed: -1,
        onUp: enterShop,
        tolerance: 10,
        lockAxis: true,
        preventDefault: true,
        allowClicks: true,
        ignore: element.querySelectorAll("button"),
      });

      const keyDown = (event: KeyboardEvent) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
          return;
        }
        if (
          event.target instanceof Element &&
          event.target.closest("button, a, input, textarea")
        ) {
          return;
        }
        if (["ArrowDown", "PageDown", " ", "End"].includes(event.key)) {
          event.preventDefault();
          enterShop();
        }
      };

      window.addEventListener("keydown", keyDown);
      stack.play();

      return () => {
        observer.kill();
        window.removeEventListener("keydown", keyDown);
        motion.removeEventListener("change", motionChange);
      };
    },
    { scope: curtain },
  );
}

export function useStorefrontShopMotion(
  root: RefObject<HTMLDivElement | null>,
  ready: boolean,
  visible: boolean,
  dialogOpen: boolean,
) {
  const smoother = useRef<ScrollSmoother | null>(null);

  useGSAP(
    () => {
      if (!visible || !root.current) return;
      const media = gsap.matchMedia();
      media.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
        tl.from(
          ".cutline-title-frame .cutline-glyph-ink",
          { yPercent: 115, stagger: 0.036, duration: 0.76 },
          0.16,
        )
          .from(".cutline-hero-rule", { scaleX: 0, duration: 0.7 }, 0.38)
          .from(
            ".cutline-hero-note > *",
            { opacity: 0, y: 7, stagger: 0.048, duration: 0.46 },
            0.46,
          );

        if (root.current?.querySelector(".cutline-products-lead")) {
          tl.from(
            ".cutline-products-lead .cutline-product-media",
            {
              y: 38,
              opacity: 0.2,
              duration: 0.56,
              stagger: 0.075,
              ease: "power3.out",
              clearProps: "transform,opacity",
            },
            0.28,
          ).from(
            ".cutline-products-lead .cutline-product-art",
            {
              clipPath: "inset(0 100% 0 0)",
              duration: 0.51,
              stagger: 0.075,
              ease: "power2.inOut",
              clearProps: "clipPath",
            },
            0.42,
          );
        }
      });
      return () => media.revert();
    },
    { scope: root, dependencies: [visible], revertOnUpdate: true },
  );

  useGSAP(
    () => {
      const stage = root.current;
      if (!ready || !stage) return;
      const media = gsap.matchMedia();

      media.add(
        "(min-width: 781px) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
        () => {
          const wrapper = stage.querySelector<HTMLElement>(
            ".cutline-scroll-frame",
          );
          const content = stage.querySelector<HTMLElement>(
            ".cutline-scroll-content",
          );
          if (!wrapper || !content) return;

          const instance = ScrollSmoother.create({
            wrapper,
            content,
            smooth: 0.38,
            smoothTouch: false,
          });
          wrapper.dataset.smoothed = "";
          smoother.current = instance;

          const collection = content.querySelector<HTMLElement>("#collection");
          function positionCollection(smooth: boolean) {
            if (!collection) return;
            const inset =
              parseFloat(getComputedStyle(collection).scrollMarginTop) || 0;
            instance.scrollTo(
              Math.max(0, instance.offset(collection, "top top") - inset),
              smooth,
            );
          }

          function followCollection(event: MouseEvent) {
            if (
              event.defaultPrevented ||
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            ) {
              return;
            }
            if (
              !(event.target instanceof Element) ||
              !event.target.closest('a[href="#collection"]') ||
              !collection
            ) {
              return;
            }
            event.preventDefault();
            if (window.location.hash !== "#collection") {
              window.history.pushState(null, "", "#collection");
            }
            collection.focus({ preventScroll: true });
            positionCollection(true);
          }

          stage.addEventListener("click", followCollection);
          const deepLink =
            window.location.hash === "#collection"
              ? requestAnimationFrame(() => positionCollection(false))
              : 0;
          const onHashChange = () => {
            if (window.location.hash === "#collection") {
              positionCollection(false);
            }
          };
          window.addEventListener("hashchange", onHashChange);

          let refreshFrame = 0;
          const scheduleRefresh = () => {
            if (refreshFrame) return;
            refreshFrame = window.requestAnimationFrame(() => {
              refreshFrame = 0;
              ScrollTrigger.refresh();
            });
          };
          const resizeObserver = new ResizeObserver(scheduleRefresh);
          resizeObserver.observe(content);

          return () => {
            cancelAnimationFrame(deepLink);
            if (refreshFrame) cancelAnimationFrame(refreshFrame);
            resizeObserver.disconnect();
            window.removeEventListener("hashchange", onHashChange);
            stage.removeEventListener("click", followCollection);
            delete wrapper.dataset.smoothed;
            instance.kill();
            smoother.current = null;
          };
        },
      );

      media.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.utils
          .toArray<HTMLElement>(".cutline-spread", root.current)
          .forEach((group) => {
            const mediaFrames = group.querySelectorAll(
              ".cutline-product-media",
            );
            const images = group.querySelectorAll(".cutline-product-art");
            gsap
              .timeline({
                scrollTrigger: { trigger: group, start: "top 92%", once: true },
              })
              .from(
                mediaFrames,
                {
                  y: 38,
                  opacity: 0.2,
                  duration: 0.56,
                  stagger: 0.075,
                  ease: "power3.out",
                  clearProps: "transform,opacity",
                },
                0,
              )
              .from(
                images,
                {
                  clipPath: "inset(0 100% 0 0)",
                  duration: 0.51,
                  stagger: 0.075,
                  ease: "power2.inOut",
                  clearProps: "clipPath",
                },
                0.15,
              );
          });

        if (root.current?.querySelector(".cutline-footer")) {
          gsap
            .timeline({
              scrollTrigger: {
                trigger: ".cutline-footer",
                start: "top 86%",
                once: true,
              },
            })
            .from(
              ".cutline-footer-rule",
              { scaleX: 0, duration: 0.72, ease: "power3.out" },
              0,
            )
            .from(
              ".cutline-footer-line > span, .cutline-copyright",
              { yPercent: 104, duration: 0.67, stagger: 0.064, ease: "expo.out" },
              0.17,
            );
        }
      });

      return () => media.revert();
    },
    { scope: root, dependencies: [ready], revertOnUpdate: true },
  );

  useGSAP(
    () => {
      if (!ready || !smoother.current) return;
      smoother.current.paused(dialogOpen);
    },
    { scope: root, dependencies: [ready, dialogOpen] },
  );
}

export function useStorefrontCursor(
  root: RefObject<HTMLDivElement | null>,
  enabled: boolean,
) {
  useGSAP(
    () => {
      if (!enabled || !root.current) return;
      const stage = root.current;
      const cursor = stage.querySelector<HTMLElement>(".cutline-cursor");
      if (!cursor) return;
      const dot = cursor;

      const media = gsap.matchMedia();
      media.add(
        "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
        () => {
          let x = 0;
          let y = 0;
          let targetX = 0;
          let targetY = 0;
          let vx = 0;
          let vy = 0;
          let frame = 0;
          let last = 0;

          const paint = () => {
            dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
          };

          function tick(now: number) {
            const dt = Math.min((now - last) / 1000, 0.024);
            last = now;
            vx += (220 * (targetX - x) - 25 * vx) * dt;
            vy += (220 * (targetY - y) - 25 * vy) * dt;
            x += vx * dt;
            y += vy * dt;
            paint();
            if (Math.hypot(targetX - x, targetY - y) + Math.hypot(vx, vy) > 0.35) {
              frame = requestAnimationFrame(tick);
            } else {
              frame = 0;
            }
          }

          function move(event: PointerEvent) {
            if (event.pointerType !== "mouse") return;
            targetX = event.clientX;
            targetY = event.clientY;
            if (!dot.hasAttribute("data-visible")) {
              x = targetX;
              y = targetY;
              vx = 0;
              vy = 0;
              paint();
            }
            dot.setAttribute("data-visible", "");
            dot.toggleAttribute(
              "data-on-item",
              event.target instanceof Element &&
                Boolean(event.target.closest(".cutline-product-media")),
            );
            if (!frame) {
              last = performance.now();
              frame = requestAnimationFrame(tick);
            }
          }

          function hide() {
            cancelAnimationFrame(frame);
            frame = 0;
            dot.removeAttribute("data-visible");
            dot.removeAttribute("data-on-item");
          }

          stage.addEventListener("pointermove", move);
          stage.addEventListener("pointerleave", hide);
          window.addEventListener("blur", hide);
          window.addEventListener("scroll", hide, { passive: true });
          return () => {
            hide();
            stage.removeEventListener("pointermove", move);
            stage.removeEventListener("pointerleave", hide);
            window.removeEventListener("blur", hide);
            window.removeEventListener("scroll", hide);
          };
        },
      );

      return () => media.revert();
    },
    { scope: root, dependencies: [enabled], revertOnUpdate: true },
  );
}
