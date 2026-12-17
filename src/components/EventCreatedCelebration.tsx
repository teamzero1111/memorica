"use client";

import { useEffect, useRef, useState } from "react";

const CELEBRATION_MS = 7000;
const CONFETTI_MS = 4200;

export default function EventCreatedCelebration({ eventId }: { eventId: string }) {
  const [show, setShow] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const celebratedEvent = useRef<string | null>(null);

  useEffect(() => {
    const key = `memorica-created-${eventId}`;
    let active = false;
    try {
      active = Boolean(sessionStorage.getItem(key));
      if (active) sessionStorage.removeItem(key);
    } catch {
      active = false;
    }
    if (!active && celebratedEvent.current !== eventId) {
      setShow(false); setConfetti(false); return;
    }
    celebratedEvent.current = eventId;
    setShow(true);
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced) setConfetti(true);
    const hideMessage = window.setTimeout(() => setShow(false), CELEBRATION_MS);
    const hideConfetti = window.setTimeout(() => setConfetti(false), CONFETTI_MS);
    return () => {
      window.clearTimeout(hideMessage);
      window.clearTimeout(hideConfetti);
    };
  }, [eventId]);

  if (!show && !confetti) return null;

  return (
    <>
      {confetti && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[100] overflow-hidden"
        >
          {Array.from({ length: 90 }, (_, i) => (
            <span
              key={i}
              className="memorica-confetti"
              style={{
                left: `${(i * 37) % 100}%`,
                backgroundColor: [
                  "#ff007f",
                  "#ffde00",
                  "#00e676",
                  "#00b0ff",
                  "#a100ff",
                  "#ff6d00",
                ][i % 6],
                animationDelay: `${(i % 8) * 0.09}s`,
                transform: `rotate(${i * 23}deg)`,
              }}
            />
          ))}
        </div>
      )}
      {show && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[70] flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-950 shadow-lg sm:bottom-5"
        >
          <span>Event created ✓ Complete setup to start inviting.</span>
          <button
            type="button"
            aria-label="Dismiss event creation confirmation"
            onClick={() => {
              setShow(false);
              setConfetti(false);
            }}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-emerald-800 hover:bg-emerald-50"
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
}
