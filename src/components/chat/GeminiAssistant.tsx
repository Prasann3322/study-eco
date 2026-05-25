import React, { useState, useRef, useEffect } from 'react';
import { Message } from '../../types';
import { Send, X, Bot, Sparkles, User, Loader2, Maximize2, Minimize2, AlertCircle, Key, ExternalLink } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';

interface GeminiAssistantProps {
  onClose: () => void;
  recentMessages: Message[];
}

interface AIChatMessage {
  role: 'user' | 'model';
  text: string;
}

const BASE_URL = (import.meta as any).env?.PROD ? 'https://study-eco.onrender.com' : '';

export default function GeminiAssistant({ onClose, recentMessages }: GeminiAssistantProps) {
  const [inputText, setInputText] = useState('');
  const [chatHistory, setChatHistory] = useState<AIChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isApiKeyMissing, setIsApiKeyMissing] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [chatHistory]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || loading) return;

    const userText = inputText;
    setInputText('');
    setChatHistory(prev => [...prev, { role: 'user', text: userText }]);
    setLoading(true);
    setIsApiKeyMissing(false);

    try {
      const context = recentMessages
        .slice(-20)
        .map(m => `${m.senderName}: ${m.content}`)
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

      const response = await fetch(`${BASE_URL}/api/gemini`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction,
          chatHistory: chatHistory,
          userText: userText
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const errorMessage = errorData.error || `API Error: ${response.status}`;
        
        if (errorMessage.toLowerCase().includes('configured') || errorMessage.toLowerCase().includes('api key')) {
          setIsApiKeyMissing(true);
          throw new Error('API key missing');
        }
        throw new Error(errorMessage);
      }
      
      const data = await response.json();
      const aiText = data.text || "I'm sorry, I couldn't generate a response.";
      setChatHistory(prev => [...prev, { role: 'model', text: aiText }]);
    } catch (error: any) {
      console.error('Gemini Error:', error);
      if (error.message !== 'API key missing') {
        const displayError = error.message.includes('Quota') 
          ? "I've reached my daily limit for responses. Please try again later!"
          : `Brain Fog: ${error.message}. Please try again.`;
        setChatHistory(prev => [...prev, { role: 'model', text: displayError }]);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.aside 
      layout
      transition={{ type: "spring", stiffness: 400, damping: 40 }}
      className={`bg-[var(--bg-primary)] flex flex-col h-full overflow-hidden border-l border-[var(--border-subtle)] shadow-2xl ${
      isFullScreen 
        ? 'fixed inset-0 z-[200] w-full h-full' 
        : 'w-full md:w-[450px] relative z-40'
    }`}>
      {/* Precision Header - Recipe 1 Style */}
      <motion.div 
        layout="position"
        className="h-14 border-b border-[var(--border-subtle)] flex items-center justify-between px-4 shrink-0 bg-[var(--bg-primary)]/80 backdrop-blur-md"
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[rgba(88,101,242,0.1)] border border-[#5865F2]/20 flex items-center justify-center">
            <Sparkles className="w-4 h-4 text-[#5865F2]" />
          </div>
          <div className="flex flex-col">
            <span className="text-[11px] font-mono italic opacity-50 uppercase tracking-widest leading-none mb-1 text-[var(--text-muted)]">Mission Control</span>
            <span className="text-[var(--header-primary)] font-medium text-sm tracking-tight leading-none">GEMINI ASSISTANT</span>
          </div>
        </div>
        <div className="flex items-center gap-1 md:gap-2">
          <button 
            onClick={() => setIsFullScreen(!isFullScreen)}
            className="w-10 h-10 md:w-8 md:h-8 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-all rounded-md hover:bg-[var(--bg-modifier-selected)] border border-transparent hover:border-[var(--border-subtle)]"
            title={isFullScreen ? "Exit Full Screen" : "Full Screen"}
          >
            {isFullScreen ? <Minimize2 className="w-5 h-5 md:w-4 md:h-4" /> : <Maximize2 className="w-5 h-5 md:w-4 md:h-4" />}
          </button>
          <button 
            onClick={onClose}
            className="w-10 h-10 md:w-8 md:h-8 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-all rounded-md hover:bg-[var(--bg-modifier-selected)] border border-transparent hover:border-[var(--border-subtle)]"
            title="Close Assistant"
          >
            <X className="w-6 h-6 md:w-5 md:h-5" />
          </button>
        </div>
      </motion.div>

      <div 
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-6 space-y-8 custom-scrollbar bg-[var(--bg-primary)]"
      >
        <AnimatePresence mode="wait">
          {isApiKeyMissing ? (
            <motion.div 
              key="api-error"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="h-full flex flex-col items-center justify-center text-center p-4"
            >
              <div className="w-20 h-20 bg-orange-500/10 rounded-2xl flex items-center justify-center border border-orange-500/20 mb-6 group">
                <Key className="w-10 h-10 text-orange-500 group-hover:scale-110 transition-transform" />
              </div>
              <h2 className="text-[var(--header-primary)] font-medium text-xl mb-3 tracking-tight">API Key Not Configured</h2>
              <p className="text-[var(--text-muted)] text-sm max-w-[280px] mb-8 leading-relaxed">
                Gemini requires an API key to function. Please configure it in your AI Studio Project Secrets.
              </p>
              
              <div className="w-full max-w-sm bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-xl p-5 text-left space-y-4">
                <div className="flex gap-3">
                  <div className="w-6 h-6 rounded-full bg-[#5865F2]/20 flex items-center justify-center shrink-0">
                    <span className="text-[10px] font-bold text-[#5865F2]">1</span>
                  </div>
                  <p className="text-sm text-[var(--text-normal)] leading-snug">Open <b>Settings</b> (gear icon) in AI Studio</p>
                </div>
                <div className="flex gap-3">
                  <div className="w-6 h-6 rounded-full bg-[#5865F2]/20 flex items-center justify-center shrink-0">
                    <span className="text-[10px] font-bold text-[#5865F2]">2</span>
                  </div>
                  <p className="text-sm text-[var(--text-normal)] leading-snug">Go to <b>Secrets</b> and ensure a Gemini API key is active</p>
                </div>
                <div className="flex gap-3">
                  <div className="w-6 h-6 rounded-full bg-[#5865F2]/20 flex items-center justify-center shrink-0">
                    <span className="text-[10px] font-bold text-[#5865F2]">3</span>
                  </div>
                  <p className="text-sm text-[var(--text-normal)] leading-snug">Restart the dev server to apply changes</p>
                </div>
              </div>
              
              <button 
                onClick={() => window.open('https://ai.studio', '_blank')}
                className="mt-8 flex items-center gap-2 px-6 py-3 bg-[#5865F2] hover:bg-[#4752C4] text-white rounded-lg font-medium transition-all shadow-lg shadow-[#5865F2]/20"
              >
                Go to AI Studio <ExternalLink className="w-4 h-4" />
              </button>
            </motion.div>
          ) : chatHistory.length === 0 ? (
            <motion.div 
              key="welcome"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col items-center justify-center min-h-full text-center p-6 space-y-6"
            >
              <div className="relative">
                <motion.div 
                  animate={{ scale: [1, 1.1, 1] }}
                  transition={{ duration: 4, repeat: Infinity }}
                  className="w-16 h-16 bg-[#5865F2]/10 rounded-full flex items-center justify-center border border-[#5865F2]/20 blur-xl absolute inset-0" 
                />
                <div className="w-16 h-16 bg-[var(--bg-secondary)] rounded-full flex items-center justify-center border border-[var(--border-subtle)] relative z-10">
                  <Bot className="w-8 h-8 text-[#5865F2]" />
                </div>
              </div>
              <div>
                <p className="text-[var(--header-primary)] font-medium text-lg tracking-tight mb-2">Hello! I'm Gemini</p>
                <p className="text-[var(--text-muted)] text-sm max-w-[240px] mx-auto leading-relaxed">
                  I can analyze your team's discussions and help you stay productive. What's on your mind?
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {[
                  "Summarize the channel", 
                  "What are the main tasks?", 
                  "Explain recent project context"
                ].map((t, idx) => (
                  <motion.button 
                    key={t}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.1 }}
                    onClick={() => setInputText(t)}
                    className="px-4 py-2 rounded-lg bg-[var(--bg-modifier-selected)] text-[var(--text-muted)] text-xs hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-normal)] transition-all border border-[var(--border-subtle)]"
                  >
                    {t}
                  </motion.button>
                ))}
              </div>
            </motion.div>
          ) : (
            <div className="space-y-10">
              {chatHistory.map((msg, idx) => (
                <motion.div 
                  key={idx}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div className={`flex gap-4 max-w-[92%] ${msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
                    <div className={`w-8 h-8 rounded-lg shrink-0 flex items-center justify-center mt-1 ${msg.role === 'user' ? 'bg-[#5865F2]' : 'bg-[var(--bg-secondary)] border border-[var(--border-subtle)]'}`}>
                      {msg.role === 'user' ? <User className="w-4 h-4 text-white" /> : <Bot className="w-4 h-4 text-[#5865F2]" />}
                    </div>
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2 px-1">
                        <span className="text-[10px] font-mono italic opacity-40 uppercase tracking-widest text-[var(--text-muted)]">
                          {msg.role === 'user' ? 'User_Entry' : 'System_Res'}
                        </span>
                        <div className="h-[1px] w-4 bg-[var(--border-subtle)]" />
                      </div>
                      <div className={`px-5 py-4 rounded-2xl text-[14px] leading-relaxed shadow-sm ${
                        msg.role === 'user' 
                          ? 'bg-[#5865F2]/10 text-[var(--text-normal)] rounded-tr-none border border-[#5865F2]/20' 
                          : 'bg-[var(--bg-tertiary)] text-[var(--text-normal)] rounded-tl-none border border-[var(--border-subtle)]'
                      }`}>
                        <div className="markdown-body prose prose-invert prose-sm max-w-none prose-p:my-2 prose-headings:mb-2 prose-headings:mt-4 first:prose-p:mt-0 last:prose-p:mb-0">
                          <Markdown>{msg.text}</Markdown>
                        </div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </AnimatePresence>

        {loading && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex items-start gap-4"
          >
            <div className="w-8 h-8 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-center justify-center mt-1">
              <Bot className="w-4 h-4 text-[#5865F2] animate-pulse" />
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 px-1">
                <span className="text-[10px] font-mono italic opacity-40 uppercase tracking-widest text-[var(--text-muted)]">Processing</span>
                <div className="h-[1px] w-4 bg-[var(--border-subtle)]" />
              </div>
              <div className="bg-[var(--bg-tertiary)] px-5 py-4 rounded-2xl rounded-tl-none border border-[var(--border-subtle)] flex items-center gap-3">
                <Loader2 className="w-4 h-4 text-[#5865F2] animate-spin" />
                <span className="text-[var(--text-muted)] text-xs font-mono">ENCRYPTING_NEURONS...</span>
              </div>
            </div>
          </motion.div>
        )}
      </div>

      {/* Input Area */}
      <motion.div 
        layout="position"
        className="p-6 bg-[var(--bg-primary)] border-t border-[var(--border-subtle)]"
      >
        <form onSubmit={handleSendMessage} className="relative group">
          <input 
            type="text" 
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="TYPE_MESSAGE..."
            disabled={loading}
            className="w-full bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-normal)] p-4 pr-12 rounded-xl outline-none focus:ring-1 focus:ring-[#5865F2]/50 focus:border-[#5865F2]/30 transition-all disabled:opacity-50 font-mono text-sm placeholder:opacity-20"
          />
          <button 
            type="submit"
            disabled={loading || !inputText.trim()}
            className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-[var(--text-muted)] opacity-40 hover:opacity-100 hover:text-[#5865F2] hover:bg-[#5865F2]/10 rounded-lg transition-all disabled:opacity-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
        <div className="mt-3 flex justify-between items-center px-1">
          <span className="text-[9px] font-mono opacity-20 uppercase tracking-tighter">SECURE_CHANNEL_ACTIVE</span>
          <div className="flex gap-1">
            <div className="w-1 h-1 rounded-full bg-[#5865F2] animate-pulse" />
            <div className="w-1 h-1 rounded-full bg-[#5865F2] animate-pulse delay-75" />
            <div className="w-1 h-1 rounded-full bg-[#5865F2] animate-pulse delay-150" />
          </div>
        </div>
      </motion.div>
    </motion.aside>
  );
}
