import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { ArrowRight, RotateCcw, Send, Sparkles } from "lucide-react";
import { api } from "../lib/api";
import { formatDuration, toLocalDateKey } from "../lib/date";
import type { ChatMessage } from "../types";
import type { OutletContextData } from "../components/layout/AppShell";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { PriorityBadge } from "../components/tasks/PriorityBadge";
import { useToast } from "../components/ui/Toast";

const SUGGESTIONS = [
  "What should I focus on today?",
  "Add a task to complete my Python assignment by Friday",
  "Reschedule my unfinished tasks",
  "Which tasks are most urgent?",
  "I have two free hours. What can I complete?",
];

function renderFormattedText(content: string) {
  return content.split("\n").map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <p key={i} className={i > 0 ? "mt-1.5" : ""}>
        {parts.map((part, j) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return (
              <strong key={j} className="font-semibold text-ink">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith("`") && part.endsWith("`")) {
            return (
              <code
                key={j}
                className="rounded bg-canvas px-1 py-0.5 text-[11px] font-medium text-ink tabular-nums"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <span key={j}>{part}</span>;
        })}
      </p>
    );
  });
}

export function AssistantPage() {
  const { toast } = useToast();
  const { bumpTasksVersion, refreshNotifications } =
    useOutletContext<OutletContextData>();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [aiStatus, setAiStatus] = useState<{ ai_mode: string; ai_provider: string }>({
    ai_mode: "demo",
    ai_provider: "demo-rule-engine",
  });
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const [msgs, status] = await Promise.all([
        api.get<ChatMessage[]>("/api/assistant/messages"),
        api.get<{ ai_mode: string; ai_provider: string }>("/api/assistant/status"),
      ]);
      setMessages(msgs);
      setAiStatus(status);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load assistant", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setInput("");
    setSending(true);

    const optimisticUser: ChatMessage = {
      id: `temp-${Date.now()}`,
      role: "user",
      content: trimmed,
      metadata: {},
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const res = await api.post<{
        user_message: ChatMessage;
        assistant_message: ChatMessage;
      }>("/api/assistant/chat", {
        message: trimmed,
        local_date: toLocalDateKey(),
      });

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUser.id),
        res.user_message,
        res.assistant_message,
      ]);

      const action = res.assistant_message.metadata?.action;
      if (action === "task_created" || action === "rescheduled") {
        bumpTasksVersion();
        refreshNotifications();
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      toast(err instanceof Error ? err.message : "Assistant error", "error");
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const clearHistory = async () => {
    await api.delete("/api/assistant/messages");
    setMessages([]);
    toast("Conversation cleared", "info");
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-7.5rem)] max-w-4xl flex-col gap-4">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-ink tracking-[-0.02em]">
              AI Productivity Assistant
            </h1>
            <span
              className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                aiStatus.ai_mode === "live"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-border bg-surface text-ink-secondary"
              }`}
            >
              {aiStatus.ai_mode === "live"
                ? `Live AI · ${aiStatus.ai_provider}`
                : "Demo AI Mode · Rule-Grounded"}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            Reads your real tasks, deadlines, and schedule to create tasks, explain urgencies, and replan your day.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={clearHistory}>
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Clear Chat</span>
        </Button>
      </div>

      {/* Suggestion Chips */}
      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={sending}
            onClick={() => sendMessage(prompt)}
            className="rounded-md border border-border bg-surface px-2.5 py-1 text-xs text-ink-secondary transition-colors hover:border-border-strong hover:bg-canvas hover:text-ink disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Chat Thread */}
      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <div className="py-8 text-center text-xs text-ink-muted">
              Loading conversation...
            </div>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-canvas text-accent">
                <Sparkles className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium text-ink">
                Ask Cadence about your tasks or schedule
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                Try clicking one of the prompts above or typing a natural request below.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[78%] rounded-lg border px-4 py-3 text-[13px] leading-5 ${
                    msg.role === "user"
                      ? "border-accent bg-accent text-white"
                      : "border-border bg-canvas/70 text-ink-secondary"
                  }`}
                >
                  <div className={msg.role === "user" ? "text-white" : ""}>
                    {msg.role === "user" ? msg.content : renderFormattedText(msg.content)}
                  </div>

                  {/* Structured Task Cards returned by Assistant */}
                  {msg.role === "assistant" &&
                    msg.metadata?.tasks &&
                    msg.metadata.tasks.length > 0 && (
                      <div className="mt-3 space-y-1.5 border-t border-border pt-2.5">
                        {msg.metadata.tasks.map((t) => (
                          <Link
                            key={t.id}
                            to={`/tasks/${t.id}/edit`}
                            className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface px-2.5 py-2 text-xs hover:border-border-strong"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium text-ink">
                                {t.title}
                              </div>
                              <div className="text-[11px] text-ink-muted">
                                {t.category} · {formatDuration(t.estimated_minutes)}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <PriorityBadge level={t.priority_level} />
                              <ArrowRight className="h-3 w-3 text-ink-muted" />
                            </div>
                          </Link>
                        ))}
                      </div>
                    )}

                  {/* Quick link to schedule if assistant rescheduled */}
                  {msg.role === "assistant" && msg.metadata?.action === "rescheduled" && (
                    <div className="mt-2.5 border-t border-border pt-2">
                      <Link
                        to="/schedule"
                        className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                      >
                        <span>Open Today&apos;s Schedule</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="rounded-lg border border-border bg-canvas/70 px-4 py-2.5 text-xs text-ink-muted">
                Evaluating your tasks and schedule...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 border-t border-border bg-surface p-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about priorities, add a task, or plan free time..."
            className="h-9 flex-1 rounded-md border border-border bg-canvas px-3 text-[13px] text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none"
          />
          <Button type="submit" variant="primary" loading={sending} disabled={!input.trim()}>
            <Send className="h-3.5 w-3.5" />
            <span>Send</span>
          </Button>
        </form>
      </Card>
    </div>
  );
}
