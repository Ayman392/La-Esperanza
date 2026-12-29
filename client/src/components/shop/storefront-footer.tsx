"use client";

import { ArrowUpRight, RotateCcw } from "lucide-react";
import Link from "next/link";

interface StorefrontFooterProps {
  canReplayIntro: boolean;
  onReplayIntro: () => void;
}

export function StorefrontFooter({
  canReplayIntro,
  onReplayIntro,
}: StorefrontFooterProps) {
  return (
    <footer className="cutline-footer cutline-wrap">
      <div aria-hidden="true" className="cutline-footer-rule" />

      <div className="cutline-footer-main">
        <h2>
          <span className="cutline-footer-line">
            <span>Inspired scents.</span>
          </span>
          <span className="cutline-footer-line cutline-footer-muted">
            <span>Bottled for everyday wear.</span>
          </span>
        </h2>

        <div className="cutline-copyright-mask">
          <span aria-label="Copyright 2026" className="cutline-copyright">
            ©26
          </span>
        </div>
      </div>

      <p className="cutline-footer-disclaimer">
        LA ESPERANZA is an independent perfume brand and is not affiliated with,
        endorsed by, or sponsored by any referenced brands.
      </p>

      <div className="cutline-footer-bottom">
        <span>LA ESPERANZA</span>
        <a href="#collection">
          Explore the collection <ArrowUpRight aria-hidden="true" />
        </a>
        <Link href="/track">
          Track order <ArrowUpRight aria-hidden="true" />
        </Link>
        {canReplayIntro ? (
          <button
            className="cutline-replay"
            onClick={onReplayIntro}
            type="button"
          >
            <RotateCcw aria-hidden="true" /> Replay intro
          </button>
        ) : null}
      </div>
    </footer>
  );
}
