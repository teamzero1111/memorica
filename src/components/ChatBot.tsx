"use client";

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

type ChatbotStep = "couple" | "ceremonies" | "invitation" | "guests" | "budget" | "family" | "social";

export default function ChatBot({
  weddingId: weddingIdProp,
}: {
  weddingId: string;
}) {
  const [weddingId, setWeddingId] = useState(weddingIdProp);
  const [user, setUser] = useState<any>(null);
  const [messages, setMessages] = useState<BotMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [showActionSheet, setShowActionSheet] = useState<McpAction | null>(null);
  const [actionSheetData, setActionSheetData] = useState<Record<string, unknown>>({});
  const inputRef = useRef<HTMLTextAreaElement>(null);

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
        text: "👋 Hello! I'm Memorica's celebration assistant. I can help you with event setup, guests, budget, family planning, and more. What would you like to do?",
        timestamp: new Date().toISOString(),
      },
    ]);
    fetch(`/api/mcp/message`, {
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
    setIsLoading(true);

    try {
      const res = await fetch("/api/mcp/message", {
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
      const res = await fetch("/api/mcp/message", {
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
    <div className="fixed bottom-6 right-6 sm:bottom-10 sm:right-6 z-[999] flex flex-col gap-2">
      {/* Chat toggle button */}
      <button
        onClick={() => setIsConnected((prev) => !prev)}
        className={`rounded-2xl bg-rose-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-rose-800 transition ${
          isConnected ? "bg-emerald-600 text-white" : "bg-rose-700 text-white"
        }`}
        aria-label={isConnected ? "Minimize chat" : "Open chat assistant"}
      >
        {isConnected ? "↤" : "💬"}
        <span className="hidden sm:inline">Memorica Assistant</span>
      </button>

      {/* Chat panel */}
      {isConnected && (
        <div
          className="fixed bottom-0 right-6 sm:right-8 w-80 sm:w-[360px] max-h-[80vh] bg-white rounded-3xl border border-rose-100 shadow-2xl overflow-hidden z-[99] flex flex-col"
        >
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-rose-100">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-bold text-stone-900">
                Memorica Assistant
              </h3>
              <button
                onClick={() => setIsConnected(false)}
                className="rounded-lg p-1.5 text-stone-400 hover:text-stone-600 transition"
                aria-label="Close assistant"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Messages area */}
          <div
            className="flex-1 overflow-y-auto p-4 sm:p-5 scrollbar-thin scrollbar-emerald-400"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === "user" ? "items-end" : "items-start"} gap-3 mb-3`}
              >
                <div
                  className={`max-w-70 px-3 py-1.5 rounded-xl ${
                    msg.role === "user"
                      ? "bg-rose-700 text-white"
                      : "bg-stone-100 text-stone-900"
                  }`}
                >
                  <p className="text-sm line-clamp-4">{msg.text}</p>
                  <span className="text-[10px] text-stone-400">
                    {new Intl.DateTimeFormat(undefined, {
                      hour: "2-digit",
                      minute: "2-digit",
                    }).format(new Date(msg.timestamp))}
                  </span>
                </div>
                {msg.role === "bot" && (
                  <MessageCircle
                    className="h-5 w-5 mt-0.5 self-start rounded-bg bg-emerald-100 text-emerald-600"
                  />
                )}
                {msg.role === "user" && (
                  <MessageSquare
                    className="h-5 w-5 mt-0.5 self-end rounded-bg bg-rose-600 text-rose-200"
                  />
                )}
              </div>
            ))}
            {isLoading && (
              <div className="flex items-end pt-3">
                <div className="flex gap-2">
      <Loader2 className="h-4 w-4 animate-spin" />
      <span className="text-[10px] text-stone-400">Assistant thinking...</span>
                </div>
              </div>
            )}
          </div>

          {/* Action sheet - appears when MCP suggests an action */}
          {showActionSheet && (
            <div
              className="p-4 sm:p-5 border-t border-rose-100 bg-rose-50/50"
            >
              <h4 className="font-semibold text-stone-900 mb-3">
                {getActionLabel(showActionSheet)}
              </h4>
              <p className="text-xs text-stone-500 mb-4">
                {getActionDescription(showActionSheet)}
              </p>
              <div className="grid grid-cols-2 gap-3">
                {/* Cancel button */}
                <button
                  type="button"
                  onClick={() => setShowActionSheet(null)}
                  className="col-span-2 rounded-xl bg-stone-200 px-4 py-2 text-sm text-stone-700 hover:bg-stone-300 transition"
                >
                  Cancel
                </button>
                {/* Execute button - varies by action type */}
                {showActionSheet === "add_guest" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAction(
                        "add_guest",
                        actionSheetData as Record<string, unknown>
                      )
                    }
                    className="col-span-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 transition"
                  >
                    Add Guest
                  </button>
                )}
                {showActionSheet === "update_setup" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAction(
                        "update_setup",
                        actionSheetData as Record<string, unknown>
                      )
                    }
                    className="col-span-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 transition"
                  >
                    Update Setup
                  </button>
                )}
                {showActionSheet === "send_whatsapp" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAction(
                        "send_whatsapp",
                        actionSheetData as Record<string, unknown>
                      )
                    }
                    className="col-span-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 transition"
                  >
                    Send WhatsApp Invitation
                  </button>
                )}
                {showActionSheet === "resolve_conflict" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAction(
                        "resolve_conflict",
                        actionSheetData as Record<string, unknown>
                      )
                    }
                    className="col-span-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 transition"
                  >
                    Resolve Conflict
                  </button>
                )}
                {showActionSheet === "budget_item" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAction(
                        "budget_item",
                        actionSheetData as Record<string, unknown>
                      )
                    }
                    className="col-span-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 transition"
                  >
                    Add Budget Item
                  </button>
                )}
                {showActionSheet === "family_poll" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAction(
                        "family_poll",
                        actionSheetData as Record<string, unknown>
                      )
                    }
                    className="col-span-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 transition"
                  >
                    Create Family Poll
                  </button>
                )}
                {showActionSheet === "family_task" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAction(
                        "family_task",
                        actionSheetData as Record<string, unknown>
                      )
                    }
                    className="col-span-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 transition"
                  >
                    Create Family Task
                  </button>
                )}
                {showActionSheet === "social_post" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAction(
                        "social_post",
                        actionSheetData as Record<string, unknown>
                      )
                    }
                    className="col-span-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 transition"
                  >
                    Create Post
                  </button>
                )}
                {showActionSheet === "rsvp" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAction(
                        "rsvp",
                        actionSheetData as Record<string, unknown>
                      )
                    }
                    className="col-span-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 transition"
                  >
                    Submit RSVP
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Input area */}
          <form
            onSubmit={sendMessage}
            className="p-4 sm:p-5 border-t border-rose-100 bg-white/50"
          >
            <div className="flex gap-2">
              <textarea
                onChange={(e) => setInput(e.target.value)}
                value={input}
                placeholder="Type a message..."
                rows={1}
                disabled={isLoading}
                className={`w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-rose-600 focus:outline-none resize-none ${
                  isLoading ? "opacity-50 cursor-not-allowed" : ""
                }`}
                ref={inputRef}
                aria-label="Message assistant"
                required
              />
              <button
                type="submit"
                disabled={isLoading || !input.trim()}
                className={`rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-800 transition ${
                  isLoading ? "opacity-50 cursor-not-allowed" : ""
                }`}
                aria-disabled={isLoading}
              >
                Send
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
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
    update_setup: "Update event details, mood, or invitation card",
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