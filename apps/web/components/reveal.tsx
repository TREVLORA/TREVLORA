"use client";

import { useEffect, useRef, useState, type ElementType, type ReactNode } from "react";

/**
 * Fades and lifts its children in the first time they scroll into view.
 * The hidden starting state lives in CSS (see .reveal in globals.css) and only
 * applies when the visitor hasn't asked for reduced motion, so content is never
 * stuck invisible. Sets `data-in` so children can react to it in CSS.
 */
export function Reveal({
  as: Tag = "div",
  className,
  threshold = 0.3,
  delay = 0,
  "aria-labelledby": labelledBy,
  children,
}: {
  as?: ElementType;
  className?: string;
  threshold?: number;
  /** Milliseconds to wait after becoming visible. Stagger siblings with index * 100. */
  delay?: number;
  /** Forwarded, so a revealed <section> keeps its accessible name. */
  "aria-labelledby"?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      // Very old browsers: skip the animation.
      const t = setTimeout(() => setShown(true), 0);
      return () => clearTimeout(t);
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect(); // animate once
        }
      },
      { threshold, rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);

  return (
    <Tag
      ref={ref}
      className={className ? `reveal ${className}` : "reveal"}
      aria-labelledby={labelledBy}
      data-in={shown ? "" : undefined}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </Tag>
  );
}
