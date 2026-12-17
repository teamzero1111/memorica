"use client";

import { isVisibleHostTab } from "@/lib/event-navigation";
import React, { useState, useEffect, useRef } from "react";
import {
  MessageCircle,
  MessageSquare,
  X,
  Loader2,
  ChevronDown,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  UserPlus,
  ShieldCheck,
  Wallet,
  Calendar,
  Palette,
  Mail,
  Heart,
  Sparkles,
} from "lucide-react";

type BotMessage = {
  id: string;
  role: "user" | "bot";
  text: string;
  timestamp: string;
};

type McpAction =
  | "add_guest"
  | "update_setup"
  | "send_whatsapp"
  | "resolve_conflict"
  | "budget_item"
  | "family_poll"
  | "family_task"
  | "social_post"
  | "rsvp"
  | "delete_wedding";

type McpActionResult = {
  type: McpAction;
  payload: Record<string, unknown>;
};

type McpResponse = {
  text: string;
  type: "guidance" | "status" | "action";
  action?: McpAction;
  error?: string;
};

type ChatbotStep = "setup" | "guests" | "share" | "social" | "family" | "budget" | "bookings" | "team" | "updates" | "overview" | "analytics";

type ChatEvent = { id: string; eventTitle: string; eventType: string };

export default function ChatBot({
  weddingId: weddingIdProp,
  onCreateEvent,
  hostedEvents: hostedEventsProp = [],
  onOpenEvent,
  onNavigateTab,
  launcherHidden = false,
  mobileOpen,
  onMobileOpenChange,
}: {
  weddingId?: string;
  launcherHidden?: boolean;
  onCreateEvent?: () => void;
  hostedEvents?: ChatEvent[];
  onOpenEvent?: (eventId: string) => void;
  onNavigateTab?: (tab: ChatbotStep) => void;
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
}) {
  const [weddingId, setWeddingId] = useState(weddingIdProp || "");
  const [hostedEvents, setHostedEvents] = useState<ChatEvent[]>(hostedEventsProp);
  const [user, setUser] = useState<any>(null);
  const [messages, setMessages] = useState<BotMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [showActionSheet, setShowActionSheet] = useState<McpAction | null>(null);
  const [actionSheetData, setActionSheetData] = useState<Record<string, unknown>>({});
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const assistantDialog = useRef<HTMLDialogElement>(null);

  const isOpen = isConnected || Boolean(mobileOpen);
  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    assistantDialog.current?.showModal();
    return () => {
      document.body.style.overflow = overflow;
      previousFocus?.focus({ preventScroll: true });
    };
  }, [isOpen]);
  function closeAssistant() {
    setIsConnected(false);
    if (mobileOpen) onMobileOpenChange?.(false);
  }
  useEffect(() => {
    // Closing the mobile panel from the workspace (tab change or back/close)
    // must also clear the desktop-style connection state.
    if (mobileOpen === false) setIsConnected(false);
  }, [mobileOpen]);
  useEffect(() => {
    const open = () => {
      setIsConnected(true);
      if (mobileOpen !== undefined) onMobileOpenChange?.(true);
    };
    window.addEventListener("memorica:open-assistant", open);
    return () => window.removeEventListener("memorica:open-assistant", open);
  }, [onMobileOpenChange, mobileOpen]);

  // Resolve weddingId from URL param if not provided
  useEffect(() => {
    if (!weddingId) {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("weddingId");
      if (id) setWeddingId(id);
    }
  }, [weddingId]);

  // fetch user from session cookie
  useEffect(() => {
    async function loadUser() {
      try {
        const res = await fetch("/api/auth/session", {
          credentials: "same-origin",
        });
        const data = await res.json();
        if (data.user) setUser(data.user);
      } catch {
        // no session
      }
    }
    loadUser();
  }, []);

  // load initial guidance when weddingId changes
  useEffect(() => {
    if (!weddingId || !user) return;
    setMessages((prev) => [
      ...prev,
      {
        id: "1",
        role: "bot",
        text: "👋 Hello! I'm Memorica's celebration assistant. I can help you with event setup, guests, invitations, and RSVPs. What would you like to do?",
        timestamp: new Date().toISOString(),
      },
    ]);
    fetch(`/api/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ weddingId, message: "start" }),
    })
      .then((r) => r.json())
      .then((data: any) => {
        if (data.text) {
          setMessages((prev) => [
            ...prev,
            {
              id: "2",
              role: "bot",
              text: data.text,
              timestamp: new Date().toISOString(),
            },
          ]);
        }
      })
      .catch(() => {});
  }, [weddingId, user]);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || isLoading) return;

    setMessages((prev) => [
      ...prev,
      {
        id: String(Date.now()),
        role: "user",
        text,
        timestamp: new Date().toISOString(),
      },
    ]);
    setInput("");

    const lowerText = text.toLowerCase();

    if (/\b(my events|list events|all events|switch event|change event)\b/.test(lowerText) && hostedEvents.length) {
      setMessages((prev) => [...prev, {
        id: String(Date.now()),
        role: "bot",
        text: `Choose an event: ${hostedEvents.map((event, index) => `${index + 1}. ${event.eventTitle || event.eventType}`).join(" • ")}`,
        timestamp: new Date().toISOString(),
      }]);
      return;
    }

    const matchingEvent = hostedEvents.find((event) => lowerText.includes((event.eventTitle || event.eventType).toLowerCase()));
    if (/\b(open|switch|edit|manage)\b/.test(lowerText) && matchingEvent) {
      setWeddingId(matchingEvent.id);
      onOpenEvent?.(matchingEvent.id);
      setMessages((prev) => [...prev, {
        id: String(Date.now()),
        role: "bot",
        text: `Opening ${matchingEvent.eventTitle || matchingEvent.eventType}. What would you like to edit?`,
        timestamp: new Date().toISOString(),
      }]);
      return;
    }

    const tabMatches: Array<[RegExp, ChatbotStep]> = [
      [/setup|event details|couple|ceremony|invitation card|invitation message/, "setup"],
      [/guest|invite|rsvp|conflict/, "guests"],
      [/whatsapp|share|send invitation/, "share"],
      [/social|photo|moment|post/, "social"],
      [/family|poll|task/, "family"],
      [/budget|finance|payment|rupee|₹/, "budget"],
      [/booking|vendor|receipt/, "bookings"],
      [/admin|co-admin|team|role|access/, "team"],
      [/live update|announcement/, "updates"],
      [/insight|analytics|report|activity/, "analytics"],
      [/overview/, "overview"],
    ];
    const tabMatch = tabMatches.find(([pattern]) => pattern.test(lowerText));
    if (tabMatch && isVisibleHostTab(tabMatch[1]) && /\b(open|go to|show|take me|navigate|manage|edit)\b/.test(lowerText)) {
      onNavigateTab?.(tabMatch[1]);
      setMessages((prev) => [...prev, {
        id: String(Date.now()),
        role: "bot",
        text: `Opening ${tabMatch[1] === "share" ? "Share & WhatsApp" : tabMatch[1]} area.`,
        timestamp: new Date().toISOString(),
      }]);
      return;
    }

    if (!weddingId) {
      setMessages((prev) => [
        ...prev,
        {
          id: String(Date.now()),
          role: "bot",
          text: "Let’s create your celebration event first. I’ll open the event setup for you.",
          timestamp: new Date().toISOString(),
        },
      ]);
      onCreateEvent?.();
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch("/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ weddingId, message: text }),
      });
      const data = await res.json() as McpResponse;

      if (data.error) {
        setMessages((prev) => [
          ...prev,
          {
            id: String(Date.now()),
            role: "bot",
            text: "⚠️ Sorry, I encountered an error. Please make sure you're the event host.",
            timestamp: new Date().toISOString(),
          },
        ]);
      } else if (data.type === "guidance") {
        setMessages((prev) => [
          ...prev,
          {
            id: String(Date.now()),
            role: "bot",
            text: data.text,
            timestamp: new Date().toISOString(),
          },
        ]);
      } else if (data.type === "status") {
        setMessages((prev) => [
          ...prev,
          {
            id: String(Date.now()),
            role: "bot",
            text: data.text,
            timestamp: new Date().toISOString(),
          },
        ]);
      }

      // If MCP suggests an action, show action sheet
      if (data.action) {
        setShowActionSheet(data.action);
        setActionSheetData({});
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: String(Date.now()),
          role: "bot",
          text: "⚠️ Network error. Please try again.",
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleAction = async (action: McpAction, data: Record<string, unknown>) => {
    setIsLoading(true);
    setMessages((prev) => [
      ...prev,
      {
        id: String(Date.now()),
        role: "bot",
        text: `⏳ ${action.replace(/_/g, " ")}...`,
        timestamp: new Date().toISOString(),
      },
    ]);

    try {
      const res = await fetch("/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ weddingId, message: "action", action }),
      });
      const result = await res.json() as { success: boolean; data: any; error?: string };

      if (!result.success) {
        setMessages((prev) => [
          ...prev,
          {
            id: String(Date.now()),
            role: "bot",
            text: `❌ ${result.error || "Action failed"}`,
            timestamp: new Date().toISOString(),
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: String(Date.now()),
            role: "bot",
            text: `✅ ${action.replace(/_/g, " ")} complete!`,
            timestamp: new Date().toISOString(),
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: String(Date.now()),
          role: "bot",
          text: "❌ Action failed. Please try again.",
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsLoading(false);
      setShowActionSheet(null);
      setActionSheetData({});
    }
  };

  const navigateToStep = (stepId: ChatbotStep) => {
    setMessages((prev) => [
      ...prev,
      {
        id: String(Date.now()),
        role: "bot",
        text: `📍 Navigating to ${stepId}... (use the stepper above to jump)`,
        timestamp: new Date().toISOString(),
      },
    ]);
  };

  return (
    <>
      {isOpen && (
        <dialog
          ref={assistantDialog}
          aria-label="Memorica celebration assistant"
          onCancel={(event) => { event.preventDefault(); closeAssistant(); }}
          className="fixed inset-0 z-[998] m-0 flex h-[100dvh] max-h-none w-screen max-w-none border-0 bg-transparent p-0 backdrop:bg-stone-950/20 backdrop:backdrop-blur-[2px] sm:items-end sm:justify-end sm:p-5"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target) closeAssistant();
          }}
        >
          <section
            className="flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden border-0 bg-white shadow-[0_-12px_50px_rgba(6,78,59,0.16)] sm:mb-16 sm:h-auto sm:max-h-[680px] sm:w-[390px] sm:max-w-[390px] sm:rounded-[28px] sm:border sm:border-emerald-100"
          >
            <header className="relative overflow-hidden border-b border-emerald-100 bg-gradient-to-br from-emerald-950 via-emerald-900 to-emerald-700 px-5 pb-4 pt-[calc(16px+env(safe-area-inset-top))] text-white sm:pt-5">
              <div className="mb-4 h-1 w-10 rounded-full bg-white/35 sm:hidden mx-auto" />
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/20 bg-white/10">
                    <Sparkles className="h-5 w-5 text-amber-300" />
                  </span>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-100">Planning copilot</p>
                    <h3 className="font-serif text-xl font-bold">Memorica Assistant</h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeAssistant}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20"
                  aria-label="Close assistant"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </header>

            {!weddingId && (
              <div className="border-b border-emerald-100 bg-emerald-50/70 p-3">
                <button
                  type="button"
                  onClick={onCreateEvent}
                  className="flex w-full items-center justify-between rounded-2xl bg-white px-4 py-3 text-left shadow-sm border border-emerald-100"
                >
                  <span>
                    <span className="block text-xs font-bold text-emerald-900">Start planning</span>
                    <span className="block text-[11px] text-stone-500">Create a celebration event</span>
                  </span>
                  <Plus className="h-5 w-5 text-emerald-700" />
                </button>
              </div>
            )}

            <div className="min-h-[210px] flex-1 overflow-y-auto bg-[#fcfdfb] p-4 sm:p-5">
              {messages.length === 0 && (
                <div className="rounded-2xl border border-emerald-100 bg-white p-4 text-sm leading-relaxed text-stone-700 shadow-sm">
                  <span className="mb-2 flex items-center gap-2 text-xs font-bold text-emerald-800">
                    <Sparkles className="h-4 w-4" /> Your celebration copilot
                  </span>
                  {weddingId
                    ? "Ask me about event setup, guests, invitations, RSVPs, or the next step."
                    : "Create an event first, then I can guide setup, guests, invitations, and RSVPs."}
                </div>
              )}
              {messages.map((msg) => (
                <div key={msg.id} className={`mb-3 flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 ${msg.role === "user" ? "rounded-br-md bg-emerald-700 text-white" : "rounded-bl-md border border-stone-200 bg-white text-stone-800 shadow-sm"}`}>
                    <p className="text-sm leading-relaxed">{msg.text}</p>
                    <span className={`mt-1 block text-[9px] ${msg.role === "user" ? "text-emerald-100" : "text-stone-400"}`}>
                      {new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(new Date(msg.timestamp))}
                    </span>
                  </div>
                </div>
              ))}
              {isLoading && (
                <div className="flex items-center gap-2 rounded-xl text-xs text-stone-500">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-700" /> Preparing your next step...
                </div>
              )}
            </div>

            {showActionSheet && (
              <div className="border-t border-emerald-100 bg-emerald-50/70 p-4">
                <h4 className="mb-1 font-serif text-base font-bold text-stone-900">{getActionLabel(showActionSheet)}</h4>
                <p className="hidden">{getActionDescription(showActionSheet)}</p>
                <p className="mb-3 text-xs text-stone-600">Review and confirm this event action.</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setShowActionSheet(null)} className="flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs font-semibold text-stone-700">Cancel</button>
                  <button type="button" onClick={() => handleAction(showActionSheet, actionSheetData)} className="flex-1 rounded-xl bg-emerald-700 px-3 py-2.5 text-xs font-semibold text-white">Confirm</button>
                </div>
              </div>
            )}

            {hostedEvents.length > 0 && (
              <div className="border-b border-emerald-100 bg-white px-3 py-2">
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-stone-500">Your events</p>
                <div className="no-scrollbar flex gap-2 overflow-x-auto">
                  {hostedEvents.slice(0, 8).map((event) => (
                    <button
                      type="button"
                      key={event.id}
                      onClick={() => {
                        setWeddingId(event.id);
                        onOpenEvent?.(event.id);
                        setMessages((prev) => [...prev, {
                          id: String(Date.now()), role: "bot",
                          text: `Opening ${event.eventTitle || event.eventType}. What would you like to edit?`,
                          timestamp: new Date().toISOString(),
                        }]);
                      }}
                      className={`min-h-10 shrink-0 rounded-full border px-3 py-2 text-xs font-semibold ${weddingId === event.id ? "border-emerald-700 bg-emerald-700 text-white" : "border-emerald-100 bg-emerald-50 text-emerald-900"}`}
                    >
                      {event.eventTitle || event.eventType}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {weddingId && (
              <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-emerald-100 bg-white px-3 py-2">
                {([["setup", "Setup"], ["guests", "Guests & Invitations"], ["share", "Cards"], ["budget", "Budget"], ["social", "Social"], ["family", "Family"], ["bookings", "Bookings"], ["team", "Team"], ["updates", "Updates"], ["analytics", "Insights"]] as Array<[ChatbotStep, string]>).filter(([tab]) => isVisibleHostTab(tab)).map(([tab, label]) => (
                  <button
                    type="button"
                    key={tab}
                    onClick={() => {
                      onNavigateTab?.(tab);
                      setMessages((prev) => [...prev, {
                        id: String(Date.now()), role: "bot",
                        text: `Opening ${label}.`,
                        timestamp: new Date().toISOString(),
                      }]);
                    }}
                    className="min-h-10 shrink-0 rounded-full border border-stone-200 bg-stone-50 px-3 text-xs font-semibold text-stone-700"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={sendMessage} className="border-t border-stone-200 bg-white px-3 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] sm:p-4">
              <div className="flex items-end gap-2 rounded-2xl border border-stone-200 bg-stone-50 p-1.5 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-100">
                <textarea
                  onChange={(e) => setInput(e.target.value)}
                  value={input}
                  placeholder={weddingId ? "Ask about your event..." : "Type create event to begin..."}
                  rows={1}
                  disabled={isLoading}
                  className="max-h-28 min-h-11 flex-1 resize-none border-0 bg-transparent px-3 py-2 text-sm leading-6 outline-none"
                  ref={inputRef}
                  aria-label="Message assistant"
                />
                <button type="submit" disabled={isLoading || !input.trim() || (!weddingId && !onCreateEvent)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm disabled:opacity-40" aria-label="Send message">
                  <Mail className="h-4 w-4 rotate-[-25deg]" />
                </button>
              </div>
            </form>
          </section>
        </dialog>
      )}

      {(!launcherHidden || isOpen) && <button
        type="button"
        onClick={() => {
          if (isConnected || mobileOpen) closeAssistant();
          else setIsConnected(true);
        }}
        className="fixed bottom-[calc(78px+env(safe-area-inset-bottom))] right-4 z-30 hidden sm:flex min-h-14 items-center gap-2.5 rounded-full border border-emerald-200 bg-emerald-950 px-4 py-3 text-white shadow-[0_12px_30px_rgba(6,78,59,0.28)] sm:bottom-5 sm:right-5"
        aria-label={isOpen ? "Close Memorica Assistant" : "Open Memorica Assistant"}
        aria-expanded={isOpen}
      >
        <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-white/10">
          {isOpen ? <X className="h-4 w-4" /> : <Sparkles className="h-4 w-4 text-amber-300" />}
        </span>
        <span className="text-left">
          <span className="block text-[9px] font-bold uppercase tracking-[0.16em] text-emerald-200">Memorica</span>
          <span className="block text-xs font-bold">Ask Assistant</span>
        </span>
      </button>}
    </>
  );
}

/** Get human-readable label for MCP action */
function getActionLabel(action: McpAction): string {
  const labels: Record<McpAction, string> = {
    add_guest: "Add Guest",
    update_setup: "Update Event Setup",
    send_whatsapp: "Send WhatsApp Invitation",
    resolve_conflict: "Resolve Guest Conflict",
    budget_item: "Add Budget Item",
    family_poll: "Create Family Poll",
    family_task: "Create Family Task",
    social_post: "Create Social Post",
    rsvp: "Submit RSVP",
    delete_wedding: "Delete Wedding",
  };
  return labels[action] || action;
}

/** Get description for MCP action */
function getActionDescription(action: McpAction): string {
  const descriptions: Record<McpAction, string> = {
    add_guest: "Enter guest name, mobile (+91), and optional email",
    update_setup: "Update event details or invitation cards",
    send_whatsapp: "Select guests and confirm consent to send invitations",
    resolve_conflict: "Select conflict resolution: accept incoming, keep original, or split",
    budget_item: "Select budget category and enter amount in ₹ INR",
    family_poll: "Enter poll question, select category, and add options",
    family_task: "Enter task title, assignee, and due date",
    social_post: "Enter post content, select kind (moment/wish/plan/photo)",
    rsvp: "Enter RSVP response (yes/maybe/no), party size, and optional planned dates",
    delete_wedding: "Confirm deletion of this event",
  };
  return descriptions[action] || "";
}
