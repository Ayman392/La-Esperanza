"use client";

import { Star } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { InfiniteSlider } from "@/components/ui/infinite-slider";
import {
  getAuthorInitials,
  type PublicReview,
} from "@/lib/public-reviews";
import { cn } from "@/lib/utils";

export interface TestimonialsSectionProps {
  reviews: PublicReview[];
  className?: string;
}

function splitIntoColumns(
  reviews: PublicReview[],
  columnCount: number,
): PublicReview[][] {
  const columns: PublicReview[][] = Array.from(
    { length: columnCount },
    () => [],
  );
  reviews.forEach((review, index) => {
    columns[index % columnCount]?.push(review);
  });
  return columns.filter((col) => col.length > 0);
}

function TestimonialCard({
  review,
  className,
}: {
  review: PublicReview;
  className?: string;
}) {
  const metaText = review.authorMeta ?? review.productName ?? null;
  const rating =
    typeof review.rating === "number" &&
    review.rating >= 1 &&
    review.rating <= 5
      ? review.rating
      : null;

  return (
    <figure
      className={cn(
        "w-full max-w-xs rounded-3xl border border-brand-rose-gold/28 bg-brand-ivory/[0.04] p-8 text-brand-ivory shadow-lg shadow-black/30",
        className,
      )}
    >
      {rating !== null ? (
        <div
          aria-label={`${rating} out of 5 stars`}
          className="mb-3 flex items-center gap-1 text-brand-rose-gold"
          role="img"
        >
          {Array.from({ length: 5 }, (_, index) => (
            <Star
              aria-hidden="true"
              className={cn(
                "size-3.5",
                index < rating
                  ? "fill-brand-rose-gold text-brand-rose-gold"
                  : "text-brand-rose-gold/30",
              )}
              key={index}
            />
          ))}
        </div>
      ) : null}

      <blockquote className="font-sans text-sm leading-relaxed text-brand-ivory/90">
        {review.quote}
      </blockquote>

      <figcaption className="mt-5 flex items-center gap-2.5">
        <Avatar className="size-8 rounded-full border border-brand-rose-gold/45 bg-shop-brown">
          {review.imageUrl ? (
            <AvatarImage
              alt={`${review.authorName}'s profile picture`}
              src={review.imageUrl}
            />
          ) : null}
          <AvatarFallback className="bg-brand-rose-gold/18 font-sans text-xs font-semibold text-brand-ivory">
            {getAuthorInitials(review.authorName)}
          </AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-col">
          <cite className="font-sans text-sm font-medium not-italic leading-5 tracking-tight text-brand-ivory">
            {review.authorName}
          </cite>
          {metaText ? (
            <span className="font-sans text-xs leading-5 tracking-tight text-brand-ivory/80">
              {metaText}
            </span>
          ) : null}
        </div>
      </figcaption>
    </figure>
  );
}

export function TestimonialsSection({
  reviews,
  className,
}: TestimonialsSectionProps) {
  if (reviews.length === 0) {
    return null;
  }

  // With 1–2 published reviews, render centered static cards instead of empty columns.
  if (reviews.length < 3) {
    return (
      <section
        aria-labelledby="testimonials-heading"
        className={cn(
          "relative bg-shop-brown py-16 md:py-24 text-brand-ivory",
          className,
        )}
        id="testimonials"
        style={{ paddingInline: "var(--edge, clamp(14px, 2.35vw, 44px))" }}
      >
        <div className="mx-auto max-w-5xl">
          <SectionHeader />
          <div className="mt-10 flex flex-wrap justify-center gap-6">
            {reviews.map((review) => (
              <TestimonialCard key={review.id} review={review} />
            ))}
          </div>
        </div>
      </section>
    );
  }

  const columns =
    reviews.length >= 6
      ? splitIntoColumns(reviews, 3)
      : splitIntoColumns(reviews, 2);

  const [col1 = [], col2 = [], col3 = []] = columns;

  return (
    <section
      aria-labelledby="testimonials-heading"
      className={cn(
        "relative bg-shop-brown py-16 md:py-24 text-brand-ivory",
        className,
      )}
      id="testimonials"
      style={{ paddingInline: "var(--edge, clamp(14px, 2.35vw, 44px))" }}
    >
      <div className="mx-auto max-w-5xl">
        <SectionHeader />

        <div
          className={cn(
            "mt-10 flex max-h-160 justify-center gap-6 overflow-hidden",
            "mask-[linear-gradient(to_bottom,transparent,black_25%,black_75%,transparent)]",
          )}
        >
          <InfiniteSlider
            direction="vertical"
            gap={20}
            speed={30}
            speedOnHover={15}
          >
            {col1.map((review) => (
              <TestimonialCard key={review.id} review={review} />
            ))}
          </InfiniteSlider>

          {col2.length > 0 ? (
            <InfiniteSlider
              className="hidden md:block"
              direction="vertical"
              gap={20}
              speed={50}
              speedOnHover={25}
            >
              {col2.map((review) => (
                <TestimonialCard key={review.id} review={review} />
              ))}
            </InfiniteSlider>
          ) : null}

          {col3.length > 0 ? (
            <InfiniteSlider
              className="hidden lg:block"
              direction="vertical"
              gap={20}
              speed={35}
              speedOnHover={17}
            >
              {col3.map((review) => (
                <TestimonialCard key={review.id} review={review} />
              ))}
            </InfiniteSlider>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function SectionHeader() {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center justify-center gap-4 text-center">
      <div className="flex justify-center">
        <div className="rounded-lg border border-brand-rose-gold/45 bg-brand-rose-gold/10 px-4 py-1 font-sans text-xs font-semibold uppercase tracking-[0.16em] text-brand-rose-gold">
          Testimonials
        </div>
      </div>

      <h2
        className="font-serif text-3xl font-bold tracking-tight text-brand-ivory lg:text-4xl"
        id="testimonials-heading"
      >
        What our customers say
      </h2>
      <p className="text-center font-sans text-sm text-brand-ivory/75">
        See what our customers have to say about our fragrances.
      </p>
    </div>
  );
}

export default TestimonialsSection;
