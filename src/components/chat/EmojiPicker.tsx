import React, { useState, useMemo, useRef, useEffect } from 'react';
import { motion } from 'motion/react';
import { Search, Clock, Smile, ThumbsUp, BookOpen, Heart, Sparkles, X } from 'lucide-react';

interface EmojiItem {
  emoji: string;
  name: string;
}

interface EmojiCategory {
  id: string;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  emojis: EmojiItem[];
}

const RECENT_STORAGE_KEY = 'study_eco_recent_emojis';
const MAX_RECENT = 16;

const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    label: 'Smileys',
    Icon: Smile,
    emojis: [
      { emoji: '😀', name: 'grinning happy smile' },
      { emoji: '😃', name: 'smiley happy' },
      { emoji: '😄', name: 'smile joy' },
      { emoji: '😁', name: 'grin beam' },
      { emoji: '😆', name: 'laughing haha' },
      { emoji: '😅', name: 'sweat smile relief' },
      { emoji: '🤣', name: 'rofl laugh floor' },
      { emoji: '😂', name: 'joy tears laugh lol' },
      { emoji: '🙂', name: 'slight smile' },
      { emoji: '😉', name: 'wink' },
      { emoji: '😊', name: 'blush smile warm' },
      { emoji: '😇', name: 'angel innocent' },
      { emoji: '🥰', name: 'love hearts smiling' },
      { emoji: '😍', name: 'heart eyes love' },
      { emoji: '🤩', name: 'star struck amazed' },
      { emoji: '😘', name: 'kiss' },
      { emoji: '😋', name: 'yum delicious' },
      { emoji: '😎', name: 'cool sunglasses' },
      { emoji: '🤓', name: 'nerd study glasses' },
      { emoji: '🧐', name: 'monocle inspect' },
      { emoji: '🤔', name: 'thinking hmm' },
      { emoji: '🤨', name: 'raised eyebrow' },
      { emoji: '😐', name: 'neutral' },
      { emoji: '😑', name: 'expressionless' },
      { emoji: '🙄', name: 'eye roll' },
      { emoji: '😏', name: 'smirk' },
      { emoji: '😮', name: 'open mouth wow' },
      { emoji: '😲', name: 'astonished shocked' },
      { emoji: '🤯', name: 'mind blown' },
      { emoji: '😴', name: 'sleepy tired zzz' },
      { emoji: '🥱', name: 'yawn tired' },
      { emoji: '😌', name: 'relieved calm' },
      { emoji: '😔', name: 'sad pensive' },
      { emoji: '😕', name: 'confused' },
      { emoji: '😟', name: 'worried' },
      { emoji: '😢', name: 'cry tear sad' },
      { emoji: '😭', name: 'sob crying loud' },
      { emoji: '😤', name: 'triumph huff determined' },
      { emoji: '😠', name: 'angry mad' },
      { emoji: '😡', name: 'rage furious' },
      { emoji: '🫠', name: 'melting' },
      { emoji: '🫡', name: 'salute respect' },
      { emoji: '🤫', name: 'shush quiet' },
      { emoji: '🫣', name: 'peeking shy' },
      { emoji: '😬', name: 'grimace awkward' },
      { emoji: '🥳', name: 'party celebrate' },
      { emoji: '😵‍💫', name: 'dizzy confused' },
      { emoji: '🤗', name: 'hug warm' },
    ],
  },
  {
    id: 'gestures',
    label: 'Hands',
    Icon: ThumbsUp,
    emojis: [
      { emoji: '👍', name: 'thumbs up yes good ok' },
      { emoji: '👎', name: 'thumbs down no bad' },
      { emoji: '👌', name: 'ok hand perfect' },
      { emoji: '✌️', name: 'peace victory two' },
      { emoji: '🤞', name: 'fingers crossed luck' },
      { emoji: '🤟', name: 'love you hand' },
      { emoji: '🤘', name: 'rock on' },
      { emoji: '🤙', name: 'call me' },
      { emoji: '👏', name: 'clap applause bravo' },
      { emoji: '🙌', name: 'raised hands hooray' },
      { emoji: '🙏', name: 'pray please thanks' },
      { emoji: '🤝', name: 'handshake deal agree' },
      { emoji: '💪', name: 'strong muscle power gym' },
      { emoji: '✍️', name: 'writing notes' },
      { emoji: '👋', name: 'wave hello hi bye' },
      { emoji: '🫶', name: 'heart hands love' },
      { emoji: '☝️', name: 'point up one' },
      { emoji: '👆', name: 'point up' },
      { emoji: '👇', name: 'point down' },
      { emoji: '👈', name: 'point left' },
      { emoji: '👉', name: 'point right' },
      { emoji: '✊', name: 'fist raised' },
      { emoji: '👊', name: 'fist bump' },
      { emoji: '🧠', name: 'brain smart think' },
    ],
  },
  {
    id: 'study',
    label: 'Study',
    Icon: BookOpen,
    emojis: [
      { emoji: '📚', name: 'books study library' },
      { emoji: '📖', name: 'book open read' },
      { emoji: '📝', name: 'memo notes write' },
      { emoji: '✏️', name: 'pencil write' },
      { emoji: '🖊️', name: 'pen write' },
      { emoji: '📓', name: 'notebook' },
      { emoji: '📒', name: 'ledger notes' },
      { emoji: '📑', name: 'bookmark tabs' },
      { emoji: '📊', name: 'chart graph stats' },
      { emoji: '📈', name: 'chart up progress growth' },
      { emoji: '🎯', name: 'target goal focus' },
      { emoji: '⏱️', name: 'timer stopwatch focus' },
      { emoji: '⏰', name: 'alarm clock time' },
      { emoji: '📅', name: 'calendar schedule date' },
      { emoji: '✅', name: 'check done complete' },
      { emoji: '☑️', name: 'checkbox done' },
      { emoji: '❌', name: 'cross wrong cancel' },
      { emoji: '💡', name: 'idea lightbulb tip' },
      { emoji: '🔬', name: 'microscope science' },
      { emoji: '🧪', name: 'test tube chemistry' },
      { emoji: '🧮', name: 'abacus math' },
      { emoji: '📐', name: 'ruler math geometry' },
      { emoji: '💻', name: 'laptop code computer' },
      { emoji: '☕', name: 'coffee focus drink' },
      { emoji: '🎓', name: 'graduation cap study' },
      { emoji: '🏆', name: 'trophy win rank' },
      { emoji: '🥇', name: 'gold medal first' },
      { emoji: '📌', name: 'pin important' },
      { emoji: '🚀', name: 'rocket launch fast' },
      { emoji: '⚡', name: 'lightning energy fast' },
      { emoji: '🔍', name: 'search inspect' },
      { emoji: '💬', name: 'speech chat message' },
    ],
  },
  {
    id: 'hearts',
    label: 'Hearts',
    Icon: Heart,
    emojis: [
      { emoji: '💚', name: 'green heart study eco' },
      { emoji: '❤️', name: 'red heart love' },
      { emoji: '🧡', name: 'orange heart' },
      { emoji: '💛', name: 'yellow heart' },
      { emoji: '💙', name: 'blue heart' },
      { emoji: '💜', name: 'purple heart' },
      { emoji: '🖤', name: 'black heart' },
      { emoji: '🤍', name: 'white heart' },
      { emoji: '💖', name: 'sparkling heart' },
      { emoji: '💗', name: 'growing heart' },
      { emoji: '💓', name: 'beating heart' },
      { emoji: '💞', name: 'revolving hearts' },
      { emoji: '💯', name: 'hundred perfect score' },
      { emoji: '🔥', name: 'fire lit streak hot' },
      { emoji: '✨', name: 'sparkles shine magic' },
      { emoji: '🌟', name: 'glowing star' },
      { emoji: '⭐', name: 'star favorite' },
      { emoji: '🎉', name: 'party popper celebrate' },
      { emoji: '🎊', name: 'confetti ball celebrate' },
      { emoji: '🎈', name: 'balloon party' },
      { emoji: '🎵', name: 'music note' },
      { emoji: '🎧', name: 'headphones music focus' },
      { emoji: '🫶', name: 'heart hands' },
      { emoji: '👑', name: 'crown king queen' },
    ],
  },
  {
    id: 'misc',
    label: 'More',
    Icon: Sparkles,
    emojis: [
      { emoji: '☀️', name: 'sun morning bright' },
      { emoji: '🌙', name: 'moon night' },
      { emoji: '🌈', name: 'rainbow' },
      { emoji: '🌊', name: 'wave water calm' },
      { emoji: '🍀', name: 'clover luck green' },
      { emoji: '🌱', name: 'seedling grow green' },
      { emoji: '🌿', name: 'herb leaf eco' },
      { emoji: '🍃', name: 'leaves wind' },
      { emoji: '🐱', name: 'cat' },
      { emoji: '🐶', name: 'dog' },
      { emoji: '🦉', name: 'owl night study' },
      { emoji: '🦋', name: 'butterfly' },
      { emoji: '🍕', name: 'pizza food' },
      { emoji: '🍔', name: 'burger food' },
      { emoji: '🍜', name: 'noodles ramen food' },
      { emoji: '🍵', name: 'tea matcha green' },
      { emoji: '🎮', name: 'game controller' },
      { emoji: '⚽', name: 'soccer football' },
      { emoji: '🏀', name: 'basketball' },
      { emoji: '🔔', name: 'bell notify' },
      { emoji: '⚠️', name: 'warning alert' },
      { emoji: '❓', name: 'question help' },
      { emoji: '❗', name: 'exclamation important' },
      { emoji: '💤', name: 'sleep zzz' },
    ],
  },
];

const ALL_EMOJIS: EmojiItem[] = EMOJI_CATEGORIES.flatMap((c) => c.emojis);

function readRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveRecentEmoji(emoji: string): string[] {
  const next = [emoji, ...readRecentEmojis().filter((e) => e !== emoji)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues
  }
  return next;
}

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
}

export default function EmojiPicker({ onSelect, onClose, triggerRef }: EmojiPickerProps) {
  const [activeCategory, setActiveCategory] = useState<string>('smileys');
  const [search, setSearch] = useState('');
  const [recent, setRecent] = useState<string[]>(() => readRecentEmojis());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (triggerRef?.current?.contains(target)) return;
      onClose();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, triggerRef]);

  const filteredEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    const seen = new Set<string>();
    return ALL_EMOJIS.filter((item) => {
      if (!item.name.includes(q) && !item.emoji.includes(q)) return false;
      if (seen.has(item.emoji)) return false;
      seen.add(item.emoji);
      return true;
    });
  }, [search]);

  const currentCategory = useMemo(
    () => EMOJI_CATEGORIES.find((c) => c.id === activeCategory) || EMOJI_CATEGORIES[0],
    [activeCategory]
  );

  const handlePick = (emoji: string) => {
    setRecent(saveRecentEmoji(emoji));
    onSelect(emoji);
  };

  return (
    <motion.div
      ref={containerRef}
      initial={{ opacity: 0, y: 8, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.96 }}
      transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
      className="absolute bottom-full right-0 mb-2.5 z-[80] w-[min(320px,calc(100vw-24px))] rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] shadow-xl overflow-hidden flex flex-col"
      role="dialog"
      aria-label="Emoji picker"
    >
      {/* Search bar */}
      <div className="p-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-tertiary)]/60">
        <div className="flex items-center gap-2 px-2.5 h-8 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-subtle)] focus-within:border-[var(--accent)]/60 transition-colors">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search emojis..."
            className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-normal)] placeholder:text-[var(--text-muted)] outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="text-[var(--text-muted)] hover:text-[var(--header-primary)] cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Category tabs */}
      {!search.trim() && (
        <div className="flex items-center justify-between px-2 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-tertiary)]/40">
          {recent.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveCategory('recent')}
              className={`flex-1 flex items-center justify-center h-7 rounded-lg transition-colors cursor-pointer ${
                activeCategory === 'recent'
                  ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--bg-modifier-selected)]'
              }`}
              title="Recent"
              aria-label="Recent emojis"
            >
              <Clock className="w-4 h-4" />
            </button>
          )}
          {EMOJI_CATEGORIES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveCategory(id)}
              className={`flex-1 flex items-center justify-center h-7 rounded-lg transition-colors cursor-pointer ${
                activeCategory === id
                  ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--bg-modifier-selected)]'
              }`}
              title={label}
              aria-label={label}
            >
              <Icon className="w-4 h-4" />
            </button>
          ))}
        </div>
      )}

      {/* Emoji grid */}
      <div className="h-[224px] overflow-y-auto custom-scrollbar p-2">
        {filteredEmojis ? (
          filteredEmojis.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
              No matching emojis found.
            </div>
          ) : (
            <div className="grid grid-cols-8 gap-0.5">
              {filteredEmojis.map((item) => (
                <button
                  key={item.emoji}
                  type="button"
                  onClick={() => handlePick(item.emoji)}
                  title={item.name}
                  className="h-9 w-full flex items-center justify-center text-xl rounded-lg hover:bg-[var(--bg-modifier-selected)] active:scale-90 transition-transform cursor-pointer"
                >
                  {item.emoji}
                </button>
              ))}
            </div>
          )
        ) : activeCategory === 'recent' && recent.length > 0 ? (
          <>
            <p className="px-1.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Recently Used
            </p>
            <div className="grid grid-cols-8 gap-0.5">
              {recent.map((emoji) => (
                <button
                  key={`recent-${emoji}`}
                  type="button"
                  onClick={() => handlePick(emoji)}
                  className="h-9 w-full flex items-center justify-center text-xl rounded-lg hover:bg-[var(--bg-modifier-selected)] active:scale-90 transition-transform cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <p className="px-1.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              {currentCategory.label}
            </p>
            <div className="grid grid-cols-8 gap-0.5">
              {currentCategory.emojis.map((item) => (
                <button
                  key={`${currentCategory.id}-${item.emoji}`}
                  type="button"
                  onClick={() => handlePick(item.emoji)}
                  title={item.name}
                  className="h-9 w-full flex items-center justify-center text-xl rounded-lg hover:bg-[var(--bg-modifier-selected)] active:scale-90 transition-transform cursor-pointer"
                >
                  {item.emoji}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}
