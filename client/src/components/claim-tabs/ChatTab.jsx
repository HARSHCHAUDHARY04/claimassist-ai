import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Send, MessageSquareText, Loader2, BookOpen, ClipboardCheck } from "lucide-react";
import api, { errorMessage } from "../../services/api";

const SUGGESTIONS = [
  "What does the policy require before this procedure is covered?",
  "Which requirements are we missing evidence for?",
  "How long must symptoms last to meet the criteria?",
  "Is physical therapy required first?",
];

// Q&A over this claim's policy and analysis. Every answer cites the policy
// passages or analysis rows it came from; the conversation isn't saved.
export default function ChatTab({ claimId }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [messages, sending]);

  async function ask(question) {
    const q = question.trim();
    if (!q || sending) return;
    const history = messages
      .filter((m) => !m.error)
      .map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: "user", content: q }]);
    setInput("");
    setSending(true);
    try {
      const res = await api.post(`/claims/${claimId}/chat`, { question: q, history });
      const { answer, citations, mode, grounded } = res.data.data;
      setMessages((prev) => [...prev, { role: "assistant", content: answer, citations, mode, grounded }]);
    } catch (err) {
      setMessages((prev) => [...prev, { role: "assistant", content: errorMessage(err), error: true }]);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="card flex flex-col h-[36rem]">
      <div className="px-5 py-3 border-b border-surface-border dark:border-slate-800">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
          <MessageSquareText size={16} /> Ask about this claim
        </h3>
        <p className="text-xs text-ink-500 dark:text-slate-400 mt-0.5">
          Answers come only from this claim's indexed policy and analysis, with citations. Not legal or medical advice.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4" aria-live="polite">
        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center">
            <MessageSquareText size={28} className="text-ink-400/50 dark:text-slate-600 mb-3" />
            <p className="text-sm text-ink-500 dark:text-slate-400 mb-4">Try one of these:</p>
            <div className="flex flex-wrap justify-center gap-2 max-w-xl">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => ask(s)} className="btn-secondary text-xs px-3 py-1.5">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        <AnimatePresence initial={false}>
          {messages.map((m, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm ${
                  m.role === "user"
                    ? "bg-brand-600 text-white"
                    : m.error
                      ? "bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900"
                      : "bg-surface-muted text-ink-900 dark:bg-slate-800 dark:text-slate-100"
                }`}
              >
                <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                {m.citations?.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-surface-border dark:border-slate-700 space-y-1.5">
                    {m.citations.map((c) => (
                      <details key={c.id} className="text-xs group">
                        <summary className="cursor-pointer list-none flex items-center gap-1.5 text-ink-500 dark:text-slate-400 hover:text-ink-900 dark:hover:text-white">
                          <span className="mono font-medium text-brand-700 dark:text-brand-400">[{c.id}]</span>
                          {c.kind === "policy" ? <BookOpen size={12} /> : <ClipboardCheck size={12} />}
                          {c.label}
                        </summary>
                        <p className="mt-1 ml-6 text-ink-700 dark:text-slate-300 leading-relaxed">{c.text}</p>
                      </details>
                    ))}
                  </div>
                )}
                {m.role === "assistant" && !m.error && m.mode === "extractive" && (
                  <p className="mt-2 text-[11px] text-ink-400 dark:text-slate-500">
                    Offline mode: showing matching passages. Configure an LLM provider for conversational answers.
                  </p>
                )}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {sending && (
          <div className="flex items-center gap-2 text-xs text-ink-400 dark:text-slate-500">
            <Loader2 size={14} className="animate-spin" /> Searching the policy…
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); ask(input); }}
        className="p-3 border-t border-surface-border dark:border-slate-800 flex gap-2"
      >
        <input
          className="input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="e.g. Does the policy cover surgery without prior physiotherapy?"
          maxLength={1000}
          aria-label="Question about this claim"
        />
        <button type="submit" disabled={sending || !input.trim()} className="btn-primary shrink-0" aria-label="Send question">
          <Send size={15} />
        </button>
      </form>
    </div>
  );
}
