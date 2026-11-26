'use client';

import ChatPayCard from '@/components/pay/ChatPayCard';
import '@/styles/chat.css';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { MAX_MESSAGE, POLL_MS, SUGGESTED_QUESTIONS, cleanMessage, type AnyThreadKind } from '@/lib/domain/chat';
import { formatIstDateTime, formatIstTime } from '@/lib/format';
import type { ChatMessage } from '@/lib/server/chat';
import { sendChatTextAction, sendScreenshotAction, type SendResult } from '@/lib/server/chat-actions';
import { PhotoIcon, RetryIcon, SendIcon } from './icons';
import { usePoll } from './usePoll';

/* The chat panel's moving part. Polls GET /api/chat/[threadId] (4 s seen, 20 s hidden), sends through
   two server actions, shows a send at once (optimistic) with Retry if it fails, keeps the view at the
   bottom unless the reader has scrolled up ("New messages"), and announces each batch of incoming
   messages once to screen readers. */

type Me = { id: number; role: string };
type Pending = { key: string; body: string | null; file: File | null; preview: string | null; state: 'sending' | 'failed'; error?: string };

export type ChatClientProps = {
  threadId: number | null;
  kind: AnyThreadKind;
  me: Me;
  access: 'write' | 'read';
  initial: ChatMessage[];
  title: string;
  who: string;
  /** Shown instead of the composer for someone who may only read. */
  readNote: string;
  suggestions: boolean;
  screenshots: boolean;
  emptyNote: string;
};

const MAX_BYTES = 10 * 1024 * 1024;
const NEAR_BOTTOM = 80;

const revive = (m: ChatMessage): ChatMessage => ({ ...m, at: new Date(m.at) });

/** "Asha (Bus Radio team)" style labels for the other side. */
function nameFor(m: ChatMessage, meRole: string): string {
  const { side, name } = m.author;
  if (meRole === 'customer') {
    if (side === 'agent') return `${name}, travel agent`;
    if (side === 'team' || side === 'admin') return `${name}, Bus Radio`;
    return name;
  }
  switch (side) {
    case 'customer':
      return `${name}, customer`;
    case 'agent':
      return `${name}, agent`;
    case 'conductor':
      return `${name}, conductor`;
    case 'admin':
      return `${name}, admin`;
    case 'team':
      return `${name}, ticket team`;
    default:
      return name;
  }
}

export default function ChatClient(props: ChatClientProps) {
  const { kind, me, title, who, readNote, suggestions, screenshots, emptyNote } = props;
  const [threadId] = useState(props.threadId);
  const [access, setAccess] = useState(props.access);
  const [messages, setMessages] = useState<ChatMessage[]>(() => props.initial.map(revive));
  const [pending, setPending] = useState<Pending[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const [announce, setAnnounce] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pinned = useRef(true);
  const lastId = useRef(messages.length ? messages[messages.length - 1].id : 0);
  const titleId = useId();
  const countId = useId();

  const atBottom = () => {
    const el = scrollRef.current;
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
  };
  const toBottom = useCallback(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    setUnseen(0);
  }, []);

  // start at the latest message
  useLayoutEffect(() => {
    toBottom();
  }, [toBottom]);

  // new content: follow it if the reader was at the bottom
  useLayoutEffect(() => {
    if (pinned.current) toBottom();
  }, [messages, pending, toBottom]);

  /** Add messages we have not got yet, in id order. */
  const merge = useCallback((incoming: ChatMessage[]) => {
    if (incoming.length === 0) return;
    setMessages((have) => {
      const known = new Set(have.map((m) => m.id));
      const fresh = incoming.filter((m) => !known.has(m.id));
      if (fresh.length === 0) return have;
      const all = [...have, ...fresh].sort((a, b) => a.id - b.id);
      lastId.current = Math.max(lastId.current, all[all.length - 1].id);
      return all;
    });
  }, []);

  const poll = useCallback(
    async (visible: boolean) => {
      if (!threadId) return false;
      const res = await fetch(`/api/chat/${threadId}?after=${lastId.current}${visible ? '&seen=1' : ''}`, { cache: 'no-store', credentials: 'same-origin' });
      if (res.status === 401 || res.status === 404) {
        setGone(true);
        return false;
      }
      if (!res.ok) return true;
      const data = (await res.json()) as { access: 'write' | 'read'; messages: ChatMessage[] };
      setAccess(data.access);
      const incoming = data.messages.map(revive).filter((m) => m.author.id !== me.id);
      merge(data.messages.map(revive));
      if (incoming.length > 0) {
        const names = [...new Set(incoming.map((m) => (m.author.side === 'system' ? 'Bus Radio' : m.author.name)))];
        setAnnounce(`${incoming.length === 1 ? 'New message' : `${incoming.length} new messages`} from ${names.join(', ')}`);
        pinned.current = atBottom();
        if (!pinned.current) setUnseen((n) => n + incoming.length);
      }
      return true;
    },
    [threadId, me.id, merge],
  );

  usePoll(poll, POLL_MS.open, POLL_MS.hidden, threadId !== null && !gone);

  const onScroll = () => {
    pinned.current = atBottom();
    if (pinned.current && unseen) setUnseen(0);
  };

  const deliver = async (p: Pending) => {
    if (!threadId) return;
    let result: SendResult;
    try {
      if (p.file) {
        const form = new FormData();
        form.set('threadId', String(threadId));
        form.set('file', p.file);
        result = await sendScreenshotAction(form);
      } else {
        result = await sendChatTextAction(threadId, p.body ?? '');
      }
    } catch {
      result = { ok: false, error: 'That did not send. Check your connection and try again.' };
    }
    if (result.ok) {
      setPending((list) => list.filter((x) => x.key !== p.key));
      if (p.preview) URL.revokeObjectURL(p.preview);
      merge([revive(result.message)]);
    } else {
      setPending((list) => list.map((x) => (x.key === p.key ? { ...x, state: 'failed', error: result.ok ? undefined : result.error } : x)));
    }
  };

  const queue = (p: Omit<Pending, 'key' | 'state'>) => {
    const item: Pending = { ...p, key: `${Date.now()}-${Math.random()}`, state: 'sending' };
    pinned.current = true;
    setPending((list) => [...list, item]);
    void deliver(item);
  };

  const sendText = (raw: string) => {
    const clean = cleanMessage(raw);
    if (!clean.ok) {
      setError(clean.error);
      return false;
    }
    setError(null);
    queue({ body: clean.body, file: null, preview: null });
    return true;
  };

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (sendText(draft)) setDraft('');
    inputRef.current?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (sendText(draft)) setDraft('');
    }
  };

  const onFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) && file.type !== '') {
      setError('Only JPEG, PNG or WebP images');
      return;
    }
    if (file.size >= MAX_BYTES) {
      setError('Images must be under 10 MB');
      return;
    }
    setError(null);
    queue({ body: null, file, preview: URL.createObjectURL(file) });
  };

  const retry = (p: Pending) => {
    setPending((list) => list.map((x) => (x.key === p.key ? { ...x, state: 'sending', error: undefined } : x)));
    void deliver({ ...p, state: 'sending' });
  };

  const discard = (p: Pending) => {
    if (p.preview) URL.revokeObjectURL(p.preview);
    setPending((list) => list.filter((x) => x.key !== p.key));
  };

  useEffect(() => {
    if (!announce) return;
    const t = setTimeout(() => setAnnounce(''), 4000);
    return () => clearTimeout(t);
  }, [announce]);

  const now = new Date();
  const over = draft.length > MAX_MESSAGE;
  const nearLimit = draft.length > MAX_MESSAGE - 150;
  const canWrite = access === 'write' && threadId !== null && !gone;
  const staff = me.role !== 'customer';

  return (
    <section className="ch" aria-labelledby={titleId}>
      <header className="ch__head">
        <div>
          <h2 className="ch__title" id={titleId}>
            {title}
          </h2>
          <p className="ch__who">{who}</p>
        </div>
      </header>

      <div className="ch__scroll" ref={scrollRef} onScroll={onScroll} tabIndex={0} role="region" aria-label={`${title}, messages`}>
        {messages.length === 0 && pending.length === 0 ? (
          <p className="ch__empty">{emptyNote}</p>
        ) : (
          <ol className="ch__list">
            {messages.map((m, i) => {
              if (m.kind === 'system') {
                return (
                  <li key={m.id} className="ch-sys">
                    <span className="ch-sys__text">
                      {m.body} <span className="ch-sr">,</span>
                      <time dateTime={m.at.toISOString()}> {formatIstTime(m.at)}</time>
                    </span>
                  </li>
                );
              }
              const mine = m.author.id === me.id;
              const prev = messages[i - 1];
              const first = !prev || prev.author.id !== m.author.id || prev.kind === 'system';
              return (
                <li key={m.id} className={`ch-msg${mine ? ' ch-msg--mine' : ''}${first ? ' ch-msg--first' : ''}`}>
                  {first && !mine ? <p className="ch-msg__name">{nameFor(m, me.role)}</p> : null}
                  {mine ? <span className="ch-sr">You said: </span> : null}
                  {m.kind === 'image' && m.imageUrl ? (
                    <>
                      <a className="ch-msg__img" href={m.imageUrl} target="_blank" rel="noopener" aria-label="Payment screenshot, opens full size">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a private, access-checked file: never through the image optimiser */}
                        <img src={m.imageUrl} alt="Payment screenshot" loading="lazy" decoding="async" />
                      </a>
                      {staff && m.duplicate ? <span className="ch-dup">Duplicate screenshot: sent before</span> : null}
                    </>
                  ) : m.kind === 'pay' && m.payRequestId ? (
                    <ChatPayCard payRequestId={m.payRequestId} customer={me.role === 'customer'} />
                  ) : m.kind === 'pay' ? (
                    <div className="ch-pay">
                      <strong>Payment request</strong>
                      {me.role === 'customer' ? 'Pay with any UPI app. The link and QR are on your booking.' : 'A UPI payment request was sent.'}
                    </div>
                  ) : (
                    <p className="ch-msg__bubble">{m.body}</p>
                  )}
                  <p className="ch-msg__meta">
                    <time dateTime={m.at.toISOString()}>{formatIstDateTime(m.at, now)}</time>
                  </p>
                </li>
              );
            })}
            {pending.map((p) => (
              <li key={p.key} className={`ch-msg ch-msg--mine ch-msg--${p.state}`}>
                {p.preview ? (
                  <span className="ch-msg__img">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the picked file */}
                    <img src={p.preview} alt="Payment screenshot, sending" />
                  </span>
                ) : (
                  <p className="ch-msg__bubble">{p.body}</p>
                )}
                <p className="ch-msg__meta" role={p.state === 'failed' ? 'alert' : undefined}>
                  {p.state === 'sending' ? (
                    'Sending…'
                  ) : (
                    <>
                      <span>{p.error ?? 'Not sent.'}</span>
                      <button type="button" className="ch-msg__retry" onClick={() => retry(p)}>
                        <RetryIcon />
                        Retry
                      </button>
                      <button type="button" className="ch-msg__retry" onClick={() => discard(p)}>
                        Remove
                      </button>
                    </>
                  )}
                </p>
              </li>
            ))}
          </ol>
        )}
        {unseen > 0 ? (
          <button type="button" className="ch__newpill" onClick={toBottom}>
            {unseen === 1 ? '1 new message' : `${unseen} new messages`}
          </button>
        ) : null}
      </div>

      <p className="ch-sr" aria-live="polite" aria-atomic="true">
        {announce}
      </p>

      {gone ? (
        <p className="ch__note" role="status">
          This chat is no longer open to you. Reload the page to see where the enquiry is now.
        </p>
      ) : !canWrite ? (
        <p className="ch__note">{readNote}</p>
      ) : (
        <>
          {suggestions ? (
            <ul className="ch__chips" aria-label="Suggested questions">
              {SUGGESTED_QUESTIONS.map((q) => (
                <li key={q}>
                  <button type="button" className="ch-chip" onClick={() => sendText(q)}>
                    {q}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {error ? (
            <p className="ch__error" role="alert">
              {error}
            </p>
          ) : null}
          <form className="ch__form" onSubmit={onSubmit}>
            {screenshots ? (
              <>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onFile} />
                <button type="button" className="ch-btn" onClick={() => fileRef.current?.click()} title="Send a payment screenshot">
                  <PhotoIcon />
                  <span className="ch-sr">Send a payment screenshot</span>
                </button>
              </>
            ) : null}
            <div className="ch__field">
              <label className="ch-sr" htmlFor={`${titleId}-input`}>
                Message
              </label>
              <textarea
                id={`${titleId}-input`}
                ref={inputRef}
                className="ch__input"
                rows={1}
                value={draft}
                placeholder={(kind === 'conductor' || kind === 'trip') && me.role === 'agent' ? 'Message the conductor' : kind === 'trip' && me.role === 'conductor' ? 'Message the agent' : me.role === 'customer' ? 'Type your message' : 'Message'}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={onKeyDown}
                aria-describedby={nearLimit ? countId : undefined}
                enterKeyHint="send"
                autoComplete="off"
              />
              {nearLimit ? (
                <p className="ch__count" id={countId} data-over={over || undefined}>
                  {draft.length} / {MAX_MESSAGE}
                </p>
              ) : null}
            </div>
            <button type="submit" className="ch-btn ch-btn--send" disabled={draft.trim().length === 0 || over}>
              <SendIcon />
              <span className="ch-sr">Send</span>
            </button>
          </form>
        </>
      )}
    </section>
  );
}
