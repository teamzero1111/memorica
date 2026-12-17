"use client";

import { useRef } from "react";
import Link from "next/link";
import {
  ChartNoAxesCombined,
  ClipboardList,
  Ellipsis,
  House,
  MessagesSquare,
  Settings2,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";

export type HostTab =
  | "feed"
  | "setup"
  | "guests"
  | "share"
  | "social"
  | "family"
  | "budget"
  | "bookings"
  | "team"
  | "updates"
  | "overview"
  | "analytics";

const MORE_TABS: HostTab[] = [
  "setup",
  "team",
  "overview",
  "analytics",
];

export default function MobileEventNav({
  active,
  ready,
  onSelect,
  assistantOpen = false,
  onAssistantOpen,
  assistantAvailable = true,
}: {
  active: HostTab;
  ready: boolean;
  onSelect: (tab: HostTab) => void;
  assistantOpen?: boolean;
  onAssistantOpen?: () => void;
  assistantAvailable?: boolean;
}) {
  const menu = useRef<HTMLDialogElement>(null);
  function select(tab: HostTab) {
    menu.current?.close();
    onSelect(tab);
  }

  return (
    <>
      <nav aria-label="Event navigation" className="mobile-event-nav sm:hidden">
        {(
          [
            { id: "feed", label: "Feed", icon: MessagesSquare, needsReady: false },
            { id: "guests", label: "Guests", icon: Users, needsReady: true },
            { id: "share", label: "Cards", icon: Share2, needsReady: false },
          ] as const
        ).map(({ id, label, icon: Icon, needsReady }) => (
          <button
            key={id}
            type="button"
            aria-current={!assistantOpen && active === id ? "page" : undefined}
            disabled={needsReady && !ready}
            title={needsReady && !ready ? "Complete event details first" : label}
            onClick={() => select(id)}
            className={!assistantOpen && active === id ? "is-active" : ""}
          >
            <Icon size={20} />
            <span>{label}</span>
          </button>
        ))}
        <button
          type="button"
          aria-current={assistantOpen ? "page" : undefined}
          disabled={!assistantAvailable}
          title={!assistantAvailable ? "Assistant unavailable" : "Assistant"}
          onClick={() => {
            if (!assistantAvailable) return;
            if (onAssistantOpen) onAssistantOpen();
            else window.dispatchEvent(new Event("memorica:open-assistant"));
          }}
          className={assistantOpen ? "is-active" : ""}
        >
          <Sparkles size={20} />
          <span>Assistant</span>
        </button>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => menu.current?.showModal()}
          className={!assistantOpen && MORE_TABS.includes(active) ? "is-active" : ""}
        >
          <Ellipsis size={20} />
          <span>More</span>
        </button>
      </nav>
      <dialog
        ref={menu}
        aria-label="More event options"
        className="event-more-sheet sm:hidden"
      >
        <div className="flex items-center justify-between border-b border-rose-100 pb-4">
          <h2 className="font-serif text-2xl">Event options</h2>
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => menu.current?.close()}
            className="rounded-full bg-rose-50 p-3"
          >
            <X size={18} />
          </button>
        </div>
        <button type="button" onClick={() => select("setup")} className="more-option">
          <ClipboardList size={20} />
          Setup
        </button>
        <button type="button" onClick={() => select("team")} className="more-option">
          <ShieldCheck size={20} />
          Co-admin access
        </button>
        <button type="button" onClick={() => select("overview")} className="more-option">
          <Settings2 size={20} />
          Event settings
        </button>
        <button
          type="button"
          disabled={!ready}
          onClick={() => select("analytics")}
          className="more-option disabled:opacity-40"
        >
          <ChartNoAxesCombined size={20} />
          Insights &amp; activity
        </button>
        <Link href="/" className="more-option">
          <House size={20} />
          All my celebrations
        </Link>
      </dialog>
    </>
  );
}
