import { useEffect, useRef, useState } from "react";

interface AnimatedNumberProps {
  value: number;
  format?: (n: number) => string;
  className?: string;
  durationMs?: number;
}

export function AnimatedNumber({ value, format, className, durationMs = 420 }: AnimatedNumberProps) {
  const [display, setDisplay] = useState<number>(value);
  const [popping, setPopping] = useState(false);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    const startVal = prevRef.current;
    prevRef.current = value;
    if (startVal === value) {
      setDisplay(value);
      return;
    }

    const reducedMotion =
      typeof window === "undefined" ||
      typeof requestAnimationFrame === "undefined" ||
      (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    if (reducedMotion || durationMs <= 0) {
      setDisplay(value);
      return;
    }

    setPopping(true);
    const popTimer = window.setTimeout(() => setPopping(false), 260);
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(startVal + (value - startVal) * eased);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplay(value);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(popTimer);
    };
  }, [value, durationMs]);

  return (
    <span className={`inline-block tabular-nums ${popping ? "animate-value-pop" : ""} ${className ?? ""}`}>
      {format ? format(display) : Math.round(display)}
    </span>
  );
}
