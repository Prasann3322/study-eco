import React, { useState, useRef, useLayoutEffect, useCallback } from 'react';
import { Message } from '../../types';
import { Send, ArrowLeft, X, Sparkles, Loader2, Maximize2, Minimize2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import { getApiUrl, fetchWithTimeout, safeReadJson } from '../../lib/api';

interface GeminiAssistantProps {
  onClose: () => void;
  recentMessages: Message[];
}

interface AIChatMessage {
  role: 'user' | 'model';
  text: string;
}

export default function GeminiAssistant({ onClose, recentMessages }: GeminiAssistantProps) {
  const [inputText, setInputText] = useState('');
  const [chatHistory, setChatHistory] = useState<AIChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const wasNearBottomRef = useRef(true);
  const justSentRef = useRef(false);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    wasNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 150;
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (justSentRef.current || wasNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      wasNearBottomRef.current = true;
    }
    justSentRef.current = false;
  }, [chatHistory, loading]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || loading) return;

    const userText = inputText;
    setInputText('');
    justSentRef.current = true;
    setChatHistory((prev) => [...prev, { role: 'user', text: userText }]);
    setLoading(true);

    try {
      const context = recentMessages
        .slice(-10)
        .map((m) => `${m.senderName}: ${m.content}`)
        .join('\n');

      const systemInstruction = `You are a helpful assistant integrated into a team chat application (Study Eco).
      You have access to the recent 20 messages in the current channel for context.

      Current Channel Context:
      ${context}

      Answer the user's question. If they ask about recent discussions, refer to the context provided above.

      FORMATTING GUIDELINES:
      - Use proper line gaps (double newlines) between paragraphs and points.
      - Use standard Markdown for structure (bolding, lists, headers).
      - Be concise but thorough.
      - DO NOT use LaTeX. Use plain text or standard Markdown symbols for any technical notation.`;

      const apiUrl = getApiUrl('/api/gemini');
      const response = await fetchWithTimeout(
        apiUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ systemInstruction, chatHistory, userText }),
        },
        35000
      );

      const data = await safeReadJson<{ text?: string; error?: string }>(response);

      if (!response.ok) {
        const serverErr =
          data?.error || `Request failed (${response.status} ${response.statusText || ''}).`.trim();
        console.error(`[GeminiAssistant] HTTP ${response.status} from ${apiUrl}: ${serverErr}`);
        throw new Error(serverErr);
      }

      if (!data || typeof data.text !== 'string' || !data.text.trim()) {
        console.error(`[GeminiAssistant] Empty or invalid JSON payload from ${apiUrl}`);
        throw new Error('Received an empty response from the assistant. Please try again.');
      }

      setChatHistory((prev) => [...prev, { role: 'model', text: data.text! }]);
    } catch (error: any) {
      const rawMessage = typeof error?.message === 'string' ? error.message : 'Something went wrong.';
      console.error('[GeminiAssistant] Request failed:', {
        name: error?.name,
        message: rawMessage,
      });
      const lower = rawMessage.toLowerCase();
      const displayError =
        lower.includes('quota') || lower.includes('rate limit')
          ? "I'm temporarily busy right now. Please wait a few seconds and try again."
          : lower.includes('unavailable') || lower.includes('high demand')
            ? 'The AI service is experiencing temporary high demand. Please try again in a few seconds.'
            : lower.includes('failed to fetch') || lower.includes('networkerror')
              ? "Couldn't reach the AI server. Please check your internet connection and try again."
              : `Couldn't reply right now: ${rawMessage}`;
      setChatHistory((prev) => [...prev, { role: 'model', text: displayError }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.aside
      layout
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className={`bg-[var(--bg-primary)] flex flex-col h-full overflow-hidden border-l border-[var(--border-subtle)] ${
        isFullScreen ? 'fixed inset-0 z-[200] w-full h-full' : 'w-full md:w-[440px] relative z-40'
      }`}
    >
      <div className="h-14 border-b border-[var(--border-subtle)] flex items-center justify-between px-5 shrink-0 bg-[var(--bg-primary)]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="md:hidden -ml-2 w-9 h-9 flex items-center justify-center rounded-full text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <span className="block text-[15px] font-semibold tracking-tight text-[var(--header-primary)] leading-tight">
              Assistant
            </span>
            <span className="block text-[11px] text-[var(--text-muted)]">Study Eco</span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setIsFullScreen(!isFullScreen)}
            className="w-9 h-9 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--header-primary)] rounded-full hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer"
            title={isFullScreen ? 'Exit full screen' : 'Full screen'}
          >
            {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="hidden md:flex w-9 h-9 items-center justify-center text-[var(--text-muted)] hover:text-[var(--header-primary)] rounded-full hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-6 py-6 custom-scrollbar">
        <AnimatePresence mode="wait">
          {chatHistory.length === 0 ? (
            <motion.div
              key="welcome"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col items-center justify-center min-h-full text-center space-y-5"
            >
              <Sparkles className="w-7 h-7 text-[var(--accent)]" />
              <div className="space-y-1.5">
                <p className="text-[18px] font-semibold tracking-tight text-[var(--header-primary)]">
                  How can I help?
                </p>
                <p className="text-[13px] text-[var(--text-muted)] max-w-[260px] mx-auto leading-relaxed">
                  Ask about recent messages or get quick help with a study topic.
                </p>
              </div>
              <div className="flex flex-col gap-2 w-full max-w-[260px] pt-2">
                {['Summarize the channel', 'What are the main tasks?', 'Explain recent context'].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setInputText(t)}
                    className="eco-btn-soft h-10 px-4 text-[13px]"
                  >
                    {t}
                  </button>
                ))}
              </div>
            </motion.div>
          ) : (
            <div className="space-y-6">
              {chatHistory.map((msg, idx) => (
                <motion.div
                  key={idx}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <span className="text-[11px] text-[var(--text-muted)] mb-1.5 px-1">
                    {msg.role === 'user' ? 'You' : 'Assistant'}
                  </span>
                  <div
                    className={`max-w-[90%] px-4 py-3 text-[14px] leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[var(--chat-bubble-me-bg)] text-[var(--chat-bubble-me-text)] border border-[var(--chat-bubble-me-border)] rounded-2xl rounded-tr-sm'
                        : 'bg-[var(--chat-bubble-bg)] text-[var(--header-primary)] rounded-2xl rounded-tl-sm'
                    }`}
                  >
                    <div className="markdown-body text-[14px] leading-relaxed">
                      <Markdown>{msg.text}</Markdown>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </AnimatePresence>

        {loading && (
          <div className="flex items-center gap-2 text-[13px] text-[var(--text-muted)] mt-6">
            <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" />
            <span>Thinking…</span>
          </div>
        )}
      </div>

      <div className="px-5 py-4 border-t border-[var(--border-subtle)]">
        <form onSubmit={handleSendMessage} className="flex items-center gap-3">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Ask a question..."
            disabled={loading}
            className="eco-field flex-1 min-w-0 text-[14px]"
          />
          <button
            type="submit"
            disabled={loading || !inputText.trim()}
            className="eco-btn-primary h-9 w-9 flex items-center justify-center shrink-0"
            aria-label="Send"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </motion.aside>
  );
}
