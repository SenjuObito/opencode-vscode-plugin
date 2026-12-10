import type { ClaudeMessage } from '../types';
import { getRawUuid } from '../hooks/windowCallbacks/messageSync';
import { getRawContentBlocks } from '../utils/messageRaw';

const EMPTY_MESSAGES: ClaudeMessage[] = [];

/**
 * One tab's transcript.
 *
 * <p>The transcript is owned here and nowhere else. The view reads
 * {@link getSnapshot}; the event layer translates host facts into one of the
 * named operations below. There is no second array to keep in sync, and no
 * "foreground vs background" variant of any operation: the only difference
 * between the two is which tab receives it.</p>
 *
 * <p>Two segments make up the list, in this order:</p>
 * <ul>
 *   <li><b>remote</b> — what the host has confirmed. Snapshots, tails, older
 *       pages and removals all apply here.</li>
 *   <li><b>local</b> — optimistic bubbles the user sent but the host has not
 *       echoed yet. A snapshot never erases them; confirmation converts one
 *       into its remote identity.</li>
 * </ul>
 */

/** A stable identity for a message: provider id, then content fingerprint. */
export function messageKey(message: ClaudeMessage, index: number): string {
  const uuid = getRawUuid(message);
  if (uuid) return `uuid:${uuid}`;
  return `fp:${fingerprint(message)}:${index}`;
}

/**
 * Identity used for cross-page de-duplication.
 *
 * <p>Index is deliberately NOT part of this: it differs between the page and
 * the transcript, so including it would make the same record look like two.
 * A provider id is exact; without one, the semantic fields are.</p>
 */
function fingerprint(message: ClaudeMessage): string {
  const uuid = getRawUuid(message);
  if (uuid) return `uuid:${uuid}`;
  const content = typeof message.content === 'string' ? message.content : '';
  // Structural content (tool_result blocks etc.) is what distinguishes messages
  // that share a type, a timestamp and an empty text body — three parallel tool
  // results are exactly that shape.
  return `${message.type}|${message.timestamp ?? ''}|${content.slice(0, 120)}|${rawDigest(message.raw)}`;
}

/** A cheap, stable digest of a message's content blocks. */
function rawDigest(raw: unknown): string {
  const blocks = getRawContentBlocks(raw);
  const text = blocks.length > 0
    ? JSON.stringify(blocks)
    : (typeof raw === 'string' ? raw : '');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length}:${(hash >>> 0).toString(36)}`;
}

export interface TranscriptSnapshot {
  messages: ClaudeMessage[];
  pagedCount: number;
  baseIndex: number;
  windowStart: number;
}

interface LocalEntry {
  clientId: string;
  message: ClaudeMessage;
  /** Provider id once the host has echoed this bubble. */
  providerId?: string;
}

export class TabTranscript {
  private order: string[] = [];
  private readonly byId = new Map<string, ClaudeMessage>();
  private local: LocalEntry[] = [];
  private snapshot: ClaudeMessage[] | null = null;
  /**
   * The assistant bubble of the turn currently streaming.
   *
   * <p>It is not part of `remote` yet: a host snapshot that was generated
   * before the last delta must not erase text the user is already reading.
   * It joins `remote` when the turn settles.</p>
   */
  private paged = 0;
  /** Global index the host's current window starts at. */
  private base = 0;
  /** Global index the local list starts at (paging moved it backwards). */
  private start = 0;

  // ── reads ────────────────────────────────────────────────────────────────

  /** The merged list the view renders. Stable by reference until a change. */
  getSnapshot(): ClaudeMessage[] {
    if (this.snapshot === null) {
      this.snapshot = [
        ...this.remoteArray(),
        ...this.local.map((entry) => entry.message),
      ];
    }
    return this.snapshot;
  }

  size(): number {
    return this.order.length + this.local.length;
  }

  /** Optimistic bubbles the host has not echoed yet. */
  localMessages(): ClaudeMessage[] {
    if (this.local.length === 0) return EMPTY_MESSAGES;
    return this.local.map((entry) => entry.message);
  }

  /** Terminal error rows, which the record stream does not carry. */
  errorMessages(): ClaudeMessage[] {
    return this.remoteArray().filter((message) => message.type === 'error');
  }

  pagedCount(): number {
    return this.paged;
  }

  baseIndex(): number {
    return this.base;
  }

  windowStart(): number {
    return this.start;
  }

  get(key: string): ClaudeMessage | undefined {
    return this.byId.get(key);
  }

  // ── remote facts ─────────────────────────────────────────────────────────

  /**
   * Replace the host window.
   *
   * <p>An older page already read into this tab is older than any window the
   * host can send afterwards, so it is kept in front of the new snapshot. The
   * two are de-duplicated by identity because the window and the page overlap
   * at the boundary.</p>
   */
  applySnapshot(messages: ClaudeMessage[], baseIndex = 0, _live: ClaudeMessage | null = null): void {
    const newBase = Number.isSafeInteger(baseIndex) && baseIndex >= 0 ? baseIndex : 0;
    const windowMessages = messages;

    // The host states which record it is still generating, and that record is
    // no longer part of the window. Nothing here has to guess it by position or
    // text any more — that guess is what put a second copy of the same reply on
    // screen.

    // Everything that came before the new window stays in front of it: the
    // pages already read on top, plus the head of the old window that slid
    // out of the host's newest snapshot. That keeps the list globally
    // continuous instead of leaving a gap where the window moved.
    const slidOut = Math.max(0, newBase - this.base);
    const headCount = Math.min(this.order.length, this.paged + slidOut);
    const headMessages = this.order
      .slice(0, headCount)
      .map((key) => this.byId.get(key))
      .filter((message): message is ClaudeMessage => Boolean(message));

    const known = new Set(headMessages.map(fingerprint));
    const next: ClaudeMessage[] = [...headMessages];
    for (const message of windowMessages) {
      const fp = fingerprint(message);
      if (known.has(fp)) continue;
      known.add(fp);
      next.push(message);
    }

    // A snapshot generated before the host echoed an optimistic prompt cannot
    // erase it: the user is looking at it. It is re-added once the echo
    // arrives (matched by content), exactly like a local bubble. Placement
    // matters too — it belongs directly above its own turn's answer, not at
    // the bottom of the list.
    const previous = this.remoteArray();
    for (const message of previous) {
      if (!message.isOptimistic) continue;
      if (next.some((candidate) => contentKey(candidate) === contentKey(message))) continue;

      let anchor = -1;
      const optimisticIndex = previous.indexOf(message);
      for (let i = optimisticIndex + 1; i < previous.length; i += 1) {
        const follower = previous[i];
        if (follower?.type === 'assistant' && typeof follower.__turnId === 'number' && follower.__turnId > 0) {
          anchor = next.findIndex((candidate) => (
            candidate.type === 'assistant' && candidate.__turnId === follower.__turnId
          ));
          break;
        }
      }
      if (anchor < 0) {
        const last = next[next.length - 1];
        if (last?.type === 'assistant' && last.isStreaming) anchor = next.length - 1;
      }
      if (anchor < 0) {
        next.push(message);
      } else {
        next.splice(anchor, 0, message);
      }
    }

    this.base = newBase;
    this.replaceRemote(next);
    // Every kept message lies before the new window.
    this.paged = Math.min(headCount, next.length);
  }

  /** Drop every per-turn streaming marker (used by `clear`). */
  prependPage(messages: ClaudeMessage[], pageStart?: number): number {
    if (messages.length === 0) return 0;
    const known = new Set(this.remoteArray().map(fingerprint));
    const fresh: ClaudeMessage[] = [];
    for (const message of messages) {
      const fp = fingerprint(message);
      if (known.has(fp)) continue;
      known.add(fp);
      fresh.push(message);
    }
    if (fresh.length === 0) return 0;
    const previous = this.remoteArray();
    this.replaceRemote([...fresh, ...previous]);
    this.paged = Math.min(this.order.length, this.paged + fresh.length);
    if (pageStart != null && Number.isSafeInteger(pageStart) && pageStart >= 0) {
      this.start = pageStart;
    }
    return fresh.length;
  }

  /** Append a host-confirmed message (a user message the host acknowledged). */
  appendRemote(message: ClaudeMessage): void {
    const list = this.remoteArray();
    const existing = new Set(list.map(fingerprint));
    if (existing.has(fingerprint(message))) return;
    this.replaceRemote([...list, message]);
  }

  removeByIds(ids: string[]): void {
    if (ids.length === 0) return;
    const removed = new Set(ids);
    const next = this.remoteArray().filter((message) => {
      const providerId = providerIdOf(message);
      return !(providerId != null && removed.has(providerId));
    });
    // Local bubbles the host removed are gone too: the send failed.
    this.local = this.local.filter((entry) => {
      if (entry.providerId && removed.has(entry.providerId)) return false;
      return !removed.has(entry.clientId);
    });
    this.replaceRemote(next);
  }

  clear(): void {
    this.local = [];
    this.paged = 0;
    this.base = 0;
    this.start = 0;
    this.replaceRemote([]);
  }

  /** Drop everything from `index` on (revert). */
  truncateAt(index: number): void {
    const safe = Math.max(0, Math.min(index, this.order.length));
    this.replaceRemote(this.remoteArray().slice(0, safe));
    this.paged = Math.min(this.paged, safe);
  }

  /**
   * Stamp a provider id onto the user message the host just acknowledged.
   *
   * <p>The ack can arrive while the bubble is still optimistic (local), so the
   * local segment is searched first. Matching falls back to the raw text blocks
   * because the host echoes the rendered prompt, which can differ from the
   * plain `content` field once attachments are expanded.</p>
   */
  assignProviderId(content: string, uuid: string): void {
    const localIndex = this.local.findIndex((entry) => userMessageMatchesContent(entry.message, content));
    if (localIndex >= 0) {
      this.local = this.local.map((entry, index) => (
        index === localIndex
          ? { ...entry, providerId: uuid, message: stampUserMessageUuid(entry.message, uuid, content) }
          : entry
      ));
      this.snapshot = null;
      return;
    }

    for (let i = this.order.length - 1; i >= 0; i--) {
      const message = this.byId.get(this.order[i]);
      if (!message || !userMessageMatchesContent(message, content)) continue;
      this.replaceMessageAt(i, stampUserMessageUuid(message, uuid, content));
      return;
    }
  }

  /** Stamp a duration on the newest assistant message (turn footer). */
  patchLastAssistant(updater: (message: ClaudeMessage) => ClaudeMessage): void {
    for (let i = this.order.length - 1; i >= 0; i--) {
      const message = this.byId.get(this.order[i]);
      if (!message || message.type !== 'assistant') continue;
      this.replaceMessageAt(i, updater(message));
      return;
    }
  }

  // ── streaming ────────────────────────────────────────────────────────────

  /**
   * Open (or reopen) the assistant bubble of a turn.
   *
   * <p>Three cases, all driven by identity instead of an index:</p>
   * <ul>
   *   <li>a replay must reuse the last assistant bubble;</li>
   *   <li>an empty streaming bubble of an older turn is reclaimed;</li>
   *   <li>a non-empty older streaming bubble is finalised and a new one opens.</li>
   * </ul>
   */
  rebuildMetadata(transform: (messages: ClaudeMessage[]) => ClaudeMessage[]): void {
    const next = transform(this.remoteArray());
    this.replaceRemote(next);
  }

  /** Force a re-render without changing content (denied tool ids, etc.). */
  touch(): void {
    this.snapshot = null;
  }

  /**
   * Hand every message a fresh object identity.
   *
   * <p>A history reload re-delivers records the tab may already hold; message
   * components memoise on the message object, so reusing the old objects would
   * leave rendered Markdown (and resolved tool cards) stale on screen. This is
   * the transcript's repaint, not a content change: order and values stay.</p>
   */
  rehydrate(): void {
    if (this.size() === 0) return;
    for (const key of this.order) {
      const message = this.byId.get(key);
      if (message) this.byId.set(key, { ...message });
    }
    this.local = this.local.map((entry) => ({ ...entry, message: { ...entry.message } }));
    this.snapshot = null;
  }

  /**
   * Append one content delta to the assistant bubble of `turnId`.
   *
   * <p>The text block inside `raw` grows with the top-level content: tool cards
   * and thinking blocks read the raw form, so updating only `content` would
   * leave them stale.</p>
   */
  addLocal(clientId: string, message: ClaudeMessage): void {
    if (this.local.some((entry) => entry.clientId === clientId)) return;
    this.local.push({ clientId, message });
    this.snapshot = null;
  }

  confirmLocal(clientId: string, providerId?: string): void {
    const entry = this.local.find((candidate) => candidate.clientId === clientId);
    if (!entry) return;
    if (providerId) {
      entry.providerId = providerId;
    }
    // The confirmation is what turns the optimistic bubble into a remote one.
    if (providerId && !this.remoteArray().some((message) => providerIdOf(message) === providerId)) {
      this.local = this.local.filter((candidate) => candidate !== entry);
      this.replaceRemote([...this.remoteArray(), { ...entry.message, isOptimistic: false }]);
      return;
    }
    this.snapshot = null;
  }

  /** Drop a local bubble whose send failed or was cancelled. */
  removeLocal(clientId: string): void {
    const before = this.local.length;
    this.local = this.local.filter((entry) => entry.clientId !== clientId);
    if (this.local.length !== before) this.snapshot = null;
  }

  /** Is this snapshot sentence already represented, remote or local? */
  hasLocalMatching(content: string): boolean {
    return this.local.some((entry) => (entry.message.content ?? '') === content);
  }

  // ── internals ────────────────────────────────────────────────────────────

  private remoteArray(): ClaudeMessage[] {
    const list: ClaudeMessage[] = [];
    for (const key of this.order) {
      const message = this.byId.get(key);
      if (message) list.push(message);
    }
    return list;
  }

  private replaceRemote(messages: ClaudeMessage[]): void {
    const nextOrder: string[] = [];
    const nextById = new Map<string, ClaudeMessage>();
    const seen = new Set<string>();
    messages.forEach((message, index) => {
      const key = messageKey(message, index);
      if (seen.has(key)) return;
      seen.add(key);
      nextOrder.push(key);
      nextById.set(key, message);
    });
    this.order = nextOrder;
    this.byId.clear();
    nextById.forEach((message, key) => this.byId.set(key, message));
    this.reconcileLocal();
    this.snapshot = null;
  }

  /**
   * Drop optimistic bubbles the host has now echoed.
   *
   * <p>The echo carries a different timestamp (and often no uuid yet), so
   * identity is the content of a user message, not its record id.</p>
   */
  private reconcileLocal(): void {
    if (this.local.length === 0) return;
    const remoteContent = new Set(
      this.remoteArray()
        .filter((message) => message.type === 'user')
        .map(contentKey),
    );
    this.local = this.local.filter((entry) => (
      entry.providerId != null
        ? !this.remoteArray().some((message) => providerIdOf(message) === entry.providerId)
        : !remoteContent.has(contentKey(entry.message))
    ));
  }

  private replaceMessageAt(index: number, message: ClaudeMessage): void {
    const key = this.order[index];
    if (!key) return;
    this.byId.set(key, message);
    this.snapshot = null;
  }

}

function contentKey(message: ClaudeMessage): string {
  return `${message.type}|${(message.content ?? '').trim().slice(0, 200)}`;
}

/**
 * Does this row carry the prompt the host echoed back?
 *
 * <p>The ack can arrive while the bubble is still optimistic (local). Matching
 * falls back to the raw text blocks because the host echoes the rendered
 * prompt, which can differ from the plain `content` field once attachments
 * are expanded.</p>
 */
export function userMessageMatchesContent(message: ClaudeMessage, content: string): boolean {
  if (message.type !== 'user' || getRawUuid(message)) return false;
  if ((message.content ?? '') === content) return true;
  const rawText = getRawContentBlocks(message.raw)
    .filter((block) => (block as { type?: string; text?: string })?.type === 'text')
    .map((block) => String((block as { text?: string }).text ?? ''))
    .join('\n');
  return rawText === content;
}

/** Stamp the host record id onto a prompt the host just acknowledged. */
export function stampUserMessageUuid(
  message: ClaudeMessage,
  uuid: string,
  content: string,
): ClaudeMessage {
  const raw: ClaudeMessage['raw'] =
    typeof message.raw === 'object' && message.raw
      ? { ...message.raw, uuid }
      : {
          uuid,
          message: {
            content: [{ type: 'text' as const, text: message.content || content }],
          },
        };
  return { ...message, raw };
}

function providerIdOf(message: ClaudeMessage): string | null {
  const uuid = getRawUuid(message);
  return uuid ?? null;
}

/** Index of the newest compaction record, or -1. */
