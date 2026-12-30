import React, { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  Check,
  Loader2,
  MessageSquare,
  Pin,
  Reply,
  Send,
  Trash2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LiveMessage } from '../types';

const TIME_CACHE = new Map<string, string>();
function formatMsgTime(iso?: string): string {
  if (!iso) return '';
  const cached = TIME_CACHE.get(iso);
  if (cached !== undefined) return cached;
  const formatted = new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (TIME_CACHE.size > 400) TIME_CACHE.clear();
  TIME_CACHE.set(iso, formatted);
  return formatted;
}

interface FastChatMessageRowProps {
  message: LiveMessage;
  isMine: boolean;
  isTeacher: boolean;
  onReply: (msg: LiveMessage) => void;
  onToggleMute: (userId: string, userName: string) => void;
  onTogglePin: (msg: LiveMessage) => void;
  onDelete: (msg: LiveMessage) => void;
  onRetry: (msg: LiveMessage) => void;
}

export const FastChatMessageRow = memo<FastChatMessageRowProps>(
  ({
    message: m,
    isMine,
    isTeacher,
    onReply,
    onToggleMute,
    onTogglePin,
    onDelete,
    onRetry,
  }) => {
    const isAnn = m.messageType === 'announcement';
    const isSending = m.status === 'sending';
    const isFailed = m.status === 'failed';
    const timeStr = formatMsgTime(m.createdAt);

    return (
      <div
        className={`rounded-xl px-2.5 py-1.5 border ${
          isFailed
            ? 'bg-rose-950/55 border-rose-500/45 ml-3'
            : isAnn
            ? 'bg-blue-600/22 border-blue-400/35'
            : isMine
            ? 'bg-white/[0.1] border-white/10 ml-4'
            : 'bg-white/[0.045] border-white/[0.07] mr-2'
        }`}
      >
        <div className="flex items-center justify-between gap-1 leading-none">
          <span className="text-[10.5px] font-bold text-slate-200 flex items-center gap-1 truncate">
            <span className="truncate">{m.senderName}</span>
            {m.senderRole === 'teacher' ? (
              <span className="px-1 py-px rounded bg-blue-500/35 text-blue-200 text-[8.5px] uppercase font-bold shrink-0">
                T
              </span>
            ) : m.senderRole === 'moderator' ? (
              <span className="px-1 py-px rounded bg-emerald-500/25 text-emerald-200 text-[8.5px] uppercase font-bold shrink-0">
                M
              </span>
            ) : null}
            {isAnn ? (
              <span className="px-1 py-px rounded bg-amber-500/25 text-amber-200 text-[8.5px] uppercase font-bold shrink-0">
                Notice
              </span>
            ) : null}
            {timeStr ? (
              <span className="text-[9px] font-normal text-slate-400 tabular-nums shrink-0">
                {timeStr}
              </span>
            ) : null}
            {isMine && !isSending && !isFailed ? (
              <Check className="w-2.5 h-2.5 text-sky-400/80 shrink-0" />
            ) : null}
          </span>

          {!isSending && !isFailed ? (
            <div className="flex items-center gap-0.5 shrink-0 opacity-75 hover:opacity-100">
              <button
                type="button"
                onClick={() => onReply(m)}
                className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-sky-300 cursor-pointer"
                title="Reply"
                aria-label="Reply to message"
              >
                <Reply className="w-3 h-3" />
              </button>
              {isTeacher ? (
                <>
                  {m.senderRole !== 'teacher' ? (
                    <button
                      type="button"
                      onClick={() => onToggleMute(m.senderId, m.senderName)}
                      className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-amber-300 cursor-pointer"
                      title="Mute/unmute student"
                      aria-label="Mute student in chat"
                    >
                      <VolumeX className="w-3 h-3" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onTogglePin(m)}
                    className={`p-0.5 rounded hover:bg-white/10 cursor-pointer ${
                      m.isPinned ? 'text-amber-300' : 'text-slate-400'
                    }`}
                    aria-label="Pin message"
                  >
                    <Pin className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(m)}
                    className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-rose-300 cursor-pointer"
                    aria-label="Delete message"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        {m.replyToSnippet ? (
          <div
            className="mt-1 px-1.5 py-0.5 rounded bg-black/30 border-l-2 border-sky-400 text-[9.5px] text-slate-300 truncate"
            dir="ltr"
          >
            <span className="font-bold text-sky-300 mr-1">{m.replyToSender || 'Reply'}:</span>
            {m.replyToSnippet}
          </div>
        ) : null}

        <p
          dir="ltr"
          style={{ direction: 'ltr', unicodeBidi: 'plaintext', textAlign: 'left' }}
          className="mt-0.5 text-[12px] text-slate-50 break-words leading-[1.32]"
        >
          {m.message}
        </p>

        {isSending ? (
          <p className="mt-0.5 text-[9px] text-slate-400 flex items-center gap-1">
            <Loader2 className="w-2.5 h-2.5 animate-spin" /> Syncing
          </p>
        ) : isFailed ? (
          <div className="mt-1 flex items-center justify-between gap-2 text-[9.5px] text-rose-200">
            <span className="truncate">{m.error || 'Failed to send'}</span>
            <button
              type="button"
              onClick={() => onRetry(m)}
              className="shrink-0 px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : null}
      </div>
    );
  },
  (prev, next) =>
    prev.message.id === next.message.id &&
    prev.message.message === next.message.message &&
    prev.message.status === next.message.status &&
    prev.message.isPinned === next.message.isPinned &&
    prev.message.error === next.message.error &&
    prev.isMine === next.isMine &&
    prev.isTeacher === next.isTeacher
);

interface FastChatMessageListProps {
  messages: LiveMessage[];
  totalCount: number;
  visibleLimit: number;
  currentUid: string;
  isTeacher: boolean;
  normalizedQuery: string;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  showScrollBottom: boolean;
  onScrollStateChange: (atBottom: boolean) => void;
  onLoadOlder: () => void;
  onJumpToBottom: () => void;
  onReply: (msg: LiveMessage) => void;
  onToggleMute: (userId: string, userName: string) => void;
  onTogglePin: (msg: LiveMessage) => void;
  onDelete: (msg: LiveMessage) => void;
  onRetry: (msg: LiveMessage) => void;
}

export const FastChatMessageList = memo<FastChatMessageListProps>(
  ({
    messages,
    totalCount,
    visibleLimit,
    currentUid,
    isTeacher,
    normalizedQuery,
    scrollRef,
    showScrollBottom,
    onScrollStateChange,
    onLoadOlder,
    onJumpToBottom,
    onReply,
    onToggleMute,
    onTogglePin,
    onDelete,
    onRetry,
  }) => {
    const hasOlder = totalCount > visibleLimit;

    return (
      <>
        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            onScrollStateChange(el.scrollHeight - el.scrollTop - el.clientHeight < 64);
          }}
          className="relative flex-1 min-h-0 overflow-y-auto px-2 py-1.5 space-y-1.5 overscroll-contain"
          style={{ contain: 'content' }}
        >
          {hasOlder ? (
            <button
              type="button"
              onClick={onLoadOlder}
              className="w-full py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[10.5px] font-semibold text-blue-200 cursor-pointer"
            >
              Load older ({totalCount - visibleLimit} more)
            </button>
          ) : null}

          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 py-4">
              <MessageSquare className="w-6 h-6 mb-1.5 opacity-40" />
              <p className="text-xs font-semibold">
                {normalizedQuery ? 'No matching messages' : 'Start the conversation'}
              </p>
              <p className="text-[10.5px] text-slate-500 mt-0.5">
                {normalizedQuery
                  ? 'Try a different keyword.'
                  : 'Ask academic questions in the Doubts tab.'}
              </p>
            </div>
          ) : (
            messages.map((m, idx) => (
              <FastChatMessageRow
                key={m.id || `msg-${idx}`}
                message={m}
                isMine={m.senderId === currentUid}
                isTeacher={isTeacher}
                onReply={onReply}
                onToggleMute={onToggleMute}
                onTogglePin={onTogglePin}
                onDelete={onDelete}
                onRetry={onRetry}
              />
            ))
          )}
        </div>

        {showScrollBottom ? (
          <button
            type="button"
            onClick={onJumpToBottom}
            className="mx-auto mb-1 px-3 py-1 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold flex items-center gap-1 shadow-lg shrink-0 cursor-pointer active:scale-95 transition-transform"
          >
            <ArrowDown className="w-3 h-3" /> New Messages
          </button>
        ) : null}
      </>
    );
  }
);

interface FastChatComposerProps {
  inputRef: React.RefObject<HTMLInputElement | null>;
  isTeacher: boolean;
  isMeChatMuted: boolean;
  chatDisabled: boolean;
  replyingTo: LiveMessage | null;
  chatError: string | null;
  onCancelReply: () => void;
  onClearError: () => void;
  onToggleChatEnabled: () => void;
  onSend: (text: string, asAnnouncement: boolean) => void;
}

/**
 * Isolated composer holding its own input state so typing runs at 120fps
 * without ever re-rendering the 8,800-line LiveClassroomModal tree.
 */
export const FastChatComposer = memo<FastChatComposerProps>(
  ({
    inputRef,
    isTeacher,
    isMeChatMuted,
    chatDisabled,
    replyingTo,
    chatError,
    onCancelReply,
    onClearError,
    onToggleChatEnabled,
    onSend,
  }) => {
    const [text, setText] = useState('');
    const [asAnnouncement, setAsAnnouncement] = useState(false);

    // Focus input instantly when replying to a message
    useEffect(() => {
      if (replyingTo) {
        requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
      }
    }, [replyingTo, inputRef]);

    const lockedForUser =
      Boolean(isMeChatMuted && !isTeacher) ||
      Boolean(chatDisabled && !(isTeacher && asAnnouncement));

    const submitNow = () => {
      const trimmed = text.trim();
      if (!trimmed || lockedForUser) return;
      const sendAnn = isTeacher && asAnnouncement;
      // Instant optimistic reset before any network work
      setText('');
      if (sendAnn) setAsAnnouncement(false);
      onSend(trimmed, sendAnn);
      requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    };

    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitNow();
        }}
        className="px-2.5 pb-2.5 pt-1 pb-safe space-y-1.5 shrink-0 bg-[#0a1120]"
      >
        {replyingTo ? (
          <div className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 border border-sky-400/30 text-[11px] flex items-center justify-between gap-2">
            <div className="min-w-0 truncate text-slate-200" dir="ltr">
              <span className="font-bold text-sky-300 mr-1">
                Replying to {replyingTo.senderName}:
              </span>
              {replyingTo.message}
            </div>
            <button
              type="button"
              onClick={onCancelReply}
              className="text-slate-300 hover:text-white shrink-0 cursor-pointer"
              aria-label="Cancel reply"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}

        {chatError ? (
          <div className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 border border-rose-400/35 text-[11px] text-rose-100 flex items-center justify-between gap-2">
            <span className="truncate">{chatError}</span>
            <button
              type="button"
              onClick={onClearError}
              className="text-rose-200 font-bold shrink-0 cursor-pointer"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}

        {isTeacher ? (
          <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={asAnnouncement}
              onChange={(e) => setAsAnnouncement(e.target.checked)}
              className="rounded accent-blue-500"
            />
            Post as class announcement
          </label>
        ) : null}

        {chatDisabled && !(isTeacher && asAnnouncement) ? (
          <div className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-[11px] text-rose-100 flex items-center justify-between gap-2">
            <span className="font-semibold truncate">Chat comments are turned off</span>
            {isTeacher ? (
              <button
                type="button"
                onClick={onToggleChatEnabled}
                className="px-2.5 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold shrink-0 cursor-pointer"
              >
                Turn On
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            dir="ltr"
            style={{ direction: 'ltr', unicodeBidi: 'plaintext', textAlign: 'left' }}
            enterKeyHint="send"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={500}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitNow();
              }
            }}
            disabled={lockedForUser}
            placeholder={
              isMeChatMuted && !isTeacher
                ? 'You are temporarily muted'
                : chatDisabled && !(isTeacher && asAnnouncement)
                ? isTeacher
                  ? 'Chat paused (turn On or use Notice)'
                  : 'Chat paused by instructor'
                : 'Type a message...'
            }
            className="flex-1 h-10 px-3.5 rounded-2xl bg-white/[0.08] border border-white/12 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-400 disabled:opacity-45 disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={(e) => e.preventDefault()}
            disabled={!text.trim() || lockedForUser}
            className="w-10 h-10 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-35 text-white flex items-center justify-center shrink-0 active:scale-90 transition-transform cursor-pointer"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    );
  }
);
