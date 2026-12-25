'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { encodeProofBitmask, decodeProofBitmask } from '@/lib/proofing';
import type { ProofClientUploadTarget, ProofComment } from '@/lib/proofSessions';
import { useDictionary } from './I18nProvider';
import { ProofingContext } from './useProofing';
import { withBasePath } from '@/lib/basePath';

export { useProofing } from './useProofing';

export type ProofFilterMode =
  | 'all'
  | 'unreviewed'
  | 'book'
  | 'mine'
  | 'suggested'
  | 'agreed'
  | 'popular'
  | 'needs-edit'
  | 'commented';

/** What the server tells a client proofing page about its session. */
export interface ProofSessionInit {
  /** The link token — the capability for this session's API routes. */
  token: string;
  /** Asset tokens already selected, from the server. */
  selected: string[];
  submitted: boolean;
  download: 'none' | 'selection' | 'album';
  /** ZIP downloads left, or null for unlimited. */
  downloadsRemaining: number | null;
  /** Enable atomic PATCH /asset mutations & background sync polling. */
  useAtomic?: boolean;
  /** True when the session has configured collaborative reviewers or open guests. */
  collaborative?: boolean;
  /** True when guests can enter their own free-text name (event / wedding mode). */
  allowOpenGuests?: boolean;
  /** When false, guests cannot submit and lock the session (default true). */
  allowSubmit?: boolean;
  reviewers?: string[];
  activeReviewer?: string;
  bookVotes?: Record<string, string[]>;
  needsEdit?: string[];
  comments?: Record<string, ProofComment[]>;
  revision?: number;
  uploadTargets?: ProofClientUploadTarget[];
}

export type ProofSaveState = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Session mode: a client proofing link (/proof/<token>). The selection lives on
 * the server instead of localStorage and the URL, and can be submitted once.
 */
export interface ProofSessionState {
  saveState: ProofSaveState;
  /**
   * Hearts the server has not confirmed yet — including those still waiting
   * out the autosave debounce, while `saveState` reads 'idle' or 'saved'.
   */
  unsaved: boolean;
  submitted: boolean;
  /** Save anything pending, then lock the selection. Resolves to success. */
  submit: () => Promise<boolean>;
  /** Retry saving the current selection after a save error (#932). */
  retrySave: () => Promise<boolean>;
  /** Re-read submitted & downloadsRemaining from the server (#932). */
  refreshSession: () => Promise<void>;
  download: ProofSessionInit['download'];
  downloadsRemaining: number | null;
  /** Count a download that was just started against `downloadsRemaining`. */
  countDownload: () => void;
  /** The ZIP route for this session. */
  archiveUrl: string;
  token: string;
  uploadTargets: ProofClientUploadTarget[];
  /** Collaborative & extended curation fields */
  collaborative: boolean;
  allowOpenGuests: boolean;
  allowSubmit: boolean;
  reviewers: string[];
  activeReviewer: string;
  bookVotes: Record<string, string[]>;
  needsEditSet: Set<string>;
  comments: Record<string, ProofComment[]>;
  filter: ProofFilterMode;
  setFilter: (filter: ProofFilterMode) => void;
  hasBookVote: (token: string, reviewer?: string) => boolean;
  isAgreed: (token: string) => boolean;
  isNeedsEdit: (token: string) => boolean;
  getComments: (token: string) => ProofComment[];
  matchesFilter: (token: string, filter?: ProofFilterMode) => boolean;
  toggleBookVote: (token: string) => void;
  toggleNeedsEdit: (token: string) => void;
  addComment: (token: string, text: string) => Promise<boolean>;
  deleteComment: (token: string, commentId: string) => Promise<boolean>;
  switchReviewer: () => Promise<void>;
}

/** How long the selection may sit unsaved after the last heart (legacy PUT mode). */
const SAVE_DEBOUNCE_MS = 600;

/** Background polling interval for collaborative sync when the tab is visible. */
const POLL_INTERVAL_MS = 12_000;

export interface ProofingContextType {
  favorites: Set<string>;
  toggleFavorite: (token: string) => void;
  isFavorite: (token: string) => boolean;
  clearFavorites: () => void;
  isFilterActive: boolean;
  setIsFilterActive: React.Dispatch<React.SetStateAction<boolean>>;
  isModalOpen: boolean;
  setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  getProofingUrl: () => string;
  getFormattedList: () => string;
  /** Selected asset tokens in album order — the payload for a ZIP download. */
  getSelectedTokens: () => string[];
  allowMailto: boolean;
  /**
   * `encodeEmail()` of the "email to photographer" recipient, when one is
   * configured (#736). The modal decodes it in the browser; without it the
   * button is hidden.
   */
  encodedMailto?: string;
  /** The ZIP endpoint when the album offers downloads; undefined otherwise. */
  downloadArchiveUrl?: string;
  /** Number of valid photos merged from a `?proof=` share link on load (#932). */
  mergedProofCount: number;
  /** Dismiss the `?proof=` merge confirmation notice (#932). */
  dismissMergedNotice: () => void;
  /** Present on a client proofing link only. */
  session?: ProofSessionState;
}

export function ProofingProvider({
  children,
  albumTokens = [],
  albumName = 'Gallery',
  storageId,
  allowMailto = true,
  encodedMailto,
  downloadArchiveUrl,
  session: sessionInit,
}: {
  children: React.ReactNode;
  albumTokens?: string[];
  albumName?: string;
  /** Stable album/essay identifier used to scope anonymous localStorage (#932). */
  storageId?: string;
  allowMailto?: boolean;
  encodedMailto?: string;
  downloadArchiveUrl?: string;
  session?: ProofSessionInit;
}) {
  const t = useDictionary();
  const useAtomic = Boolean(sessionInit?.useAtomic || sessionInit?.collaborative);
  const activeReviewer = sessionInit?.activeReviewer ?? '';
  const reviewers = sessionInit?.reviewers ?? [];
  const collaborative = Boolean(sessionInit?.collaborative && reviewers.length > 0);

  // A session's selection comes from the server, so it can be rendered on the
  // first pass; the anonymous mode hydrates from the browser in an effect below.
  const [favorites, setFavorites] = useState<Set<string>>(
    () => new Set(sessionInit?.selected ?? []),
  );
  const [bookVotes, setBookVotes] = useState<Record<string, string[]>>(
    () => sessionInit?.bookVotes ?? {},
  );
  const [needsEditSet, setNeedsEditSet] = useState<Set<string>>(
    () => new Set(sessionInit?.needsEdit ?? []),
  );
  const [comments, setComments] = useState<Record<string, ProofComment[]>>(
    () => sessionInit?.comments ?? {},
  );
  const [filter, setFilterState] = useState<ProofFilterMode>('all');
  const [saveState, setSaveState] = useState<ProofSaveState>('idle');
  const [submitted, setSubmitted] = useState(Boolean(sessionInit?.submitted));

  /**
   * Edits made vs. edits the server has confirmed (legacy PUT mode).
   */
  const [edits, setEdits] = useState(0);
  const editsRef = useRef(0);
  const savedEdits = useRef(0);
  const [savedEditsShown, setSavedEditsShown] = useState(0);
  const [downloadsRemaining, setDownloadsRemaining] = useState(
    sessionInit?.downloadsRemaining ?? null,
  );
  const revisionRef = useRef<number>(sessionInit?.revision ?? 0);
  /** Tracks per-asset in-flight PATCH requests so polling never clobbers optimistic state. */
  const inFlightAssetsRef = useRef<Map<string, number>>(new Map());
  const [inFlightCount, setInFlightCount] = useState(0);

  useEffect(() => {
    editsRef.current = edits;
  }, [edits]);

  const favoritesRef = useRef(favorites);
  useEffect(() => {
    favoritesRef.current = favorites;
  }, [favorites]);

  const bookVotesRef = useRef(bookVotes);
  useEffect(() => {
    bookVotesRef.current = bookVotes;
  }, [bookVotes]);

  const needsEditRef = useRef(needsEditSet);
  useEffect(() => {
    needsEditRef.current = needsEditSet;
  }, [needsEditSet]);

  const commentsRef = useRef(comments);
  useEffect(() => {
    commentsRef.current = comments;
  }, [comments]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [mergedProofCount, setMergedProofCount] = useState(0);
  const dismissMergedNotice = useCallback(() => setMergedProofCount(0), []);

  const isFilterActive = filter !== 'all';
  const setIsFilterActive: React.Dispatch<React.SetStateAction<boolean>> = useCallback((action) => {
    setFilterState((prev) => {
      const nextBool = typeof action === 'function' ? action(prev !== 'all') : action;
      return nextBool ? (prev === 'all' ? 'book' : prev) : 'all';
    });
  }, []);

  const setFilter = useCallback((next: ProofFilterMode) => {
    setFilterState(next);
  }, []);

  const legacyStorageKey = `folio_fav_${albumName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const storageKey = storageId
    ? `folio_fav_id_${storageId.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}`
    : legacyStorageKey;

  useEffect(() => {
    if (mergedProofCount <= 0) return;
    const timer = window.setTimeout(() => setMergedProofCount(0), 6000);
    return () => window.clearTimeout(timer);
  }, [mergedProofCount]);

  // Hydrate from localStorage and URL query params on mount (anonymous mode only).
  useEffect(() => {
    if (sessionInit) return;
    try {
      const saved = localStorage.getItem(storageKey);
      const initialSet = new Set<string>();
      const inAlbum = new Set(albumTokens);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          parsed.forEach((tok) => initialSet.add(tok));
        }
      } else if (storageId) {
        // One-time migration from the name-based legacy key: only carry over
        // tokens that belong to this album so foreign favorites never leak in.
        const legacySaved = localStorage.getItem(legacyStorageKey);
        if (legacySaved) {
          const parsed = JSON.parse(legacySaved);
          if (Array.isArray(parsed)) {
            parsed.forEach((t) => {
              if (typeof t === 'string' && inAlbum.has(t)) {
                initialSet.add(t);
              }
            });
            if (initialSet.size > 0) {
              localStorage.setItem(storageKey, JSON.stringify(Array.from(initialSet)));
            }
          }
        }
      }

      const urlParams = new URLSearchParams(window.location.search);
      const proofCode = urlParams.get('proof');
      let mergedCount = 0;
      if (proofCode && albumTokens.length > 0) {
        const decodedIndices = decodeProofBitmask(proofCode, albumTokens.length);
        const fromLink = new Set<string>();
        decodedIndices.forEach((idx) => {
          const token = albumTokens[idx];
          if (token) {
            fromLink.add(token);
            initialSet.add(token);
          }
        });
        mergedCount = fromLink.size;
        if (mergedCount > 0) {
          localStorage.setItem(storageKey, JSON.stringify(Array.from(initialSet)));
        }
      }

      // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time hydration from browser stores
      setFavorites(initialSet);
      if (mergedCount > 0) {
        setMergedProofCount(mergedCount);
      }
    } catch (e) {
      console.error('Failed to load favorites', e);
    }
  }, [storageKey, legacyStorageKey, storageId, albumTokens, sessionInit]);

  const sessionToken = sessionInit?.token;

  /** Legacy full-array save (used when useAtomic is false). */
  const saveNow = useCallback(async (): Promise<boolean> => {
    if (!sessionToken) return true;
    const version = editsRef.current;
    setSaveState('saving');
    const selected = albumTokens.filter((token) => favoritesRef.current.has(token));
    try {
      const res = await fetch(
        withBasePath(`/api/proof/${encodeURIComponent(sessionToken)}/selection`),
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ assets: selected }),
        },
      );
      if (res.status === 409) {
        setSubmitted(true);
        setSaveState('saved');
        return false;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      savedEdits.current = Math.max(savedEdits.current, version);
      setSavedEditsShown(savedEdits.current);
      if (editsRef.current <= savedEdits.current) setSaveState('saved');
      return true;
    } catch {
      setSaveState('error');
      return false;
    }
  }, [sessionToken, albumTokens]);

  useEffect(() => {
    if (!sessionToken || useAtomic || edits <= savedEdits.current) return;
    const timer = setTimeout(() => void saveNow(), SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [edits, sessionToken, useAtomic, saveNow]);

  useEffect(() => {
    if (!sessionToken || useAtomic) return;
    const flush = () => {
      if (editsRef.current <= savedEdits.current) return;
      const selected = albumTokens.filter((token) => favoritesRef.current.has(token));
      void fetch(withBasePath(`/api/proof/${encodeURIComponent(sessionToken)}/selection`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assets: selected }),
        keepalive: true,
      }).catch(() => {});
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [sessionToken, useAtomic, albumTokens]);

  /** Background visibility-aware polling for concurrent reviewer updates. */
  useEffect(() => {
    if (!sessionToken || !useAtomic || submitted) return;
    let cancelled = false;
    let lastPollAt = Date.now();

    const poll = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      lastPollAt = Date.now();
      try {
        const res = await fetch(
          withBasePath(
            `/api/proof/${encodeURIComponent(sessionToken)}/state?since=${revisionRef.current}`,
          ),
          { cache: 'no-store' },
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          unchanged?: boolean;
          revision?: number;
          selection?: string[];
          bookVotes?: Record<string, string[]>;
          needsEdit?: string[];
          comments?: Record<string, ProofComment[]>;
          submitted?: boolean;
        };
        if (data.unchanged) return;
        if (typeof data.revision === 'number') {
          revisionRef.current = Math.max(revisionRef.current, data.revision);
        }
        if (data.submitted) {
          setSubmitted(true);
        }

        const inflight = inFlightAssetsRef.current;
        if (data.bookVotes) {
          const remoteVotes = data.bookVotes;
          setBookVotes((prev) => {
            const merged: Record<string, string[]> = { ...remoteVotes };
            for (const tok of inflight.keys()) {
              if (prev[tok]) merged[tok] = prev[tok];
              else delete merged[tok];
            }
            return merged;
          });
        }
        if (data.selection) {
          const remoteFavs = new Set(data.selection);
          setFavorites((prev) => {
            const merged = new Set(remoteFavs);
            for (const tok of inflight.keys()) {
              if (prev.has(tok)) merged.add(tok);
              else merged.delete(tok);
            }
            return merged;
          });
        }
        if (data.needsEdit) {
          const remoteEdit = new Set(data.needsEdit);
          setNeedsEditSet((prev) => {
            const merged = new Set(remoteEdit);
            for (const tok of inflight.keys()) {
              if (prev.has(tok)) merged.add(tok);
              else merged.delete(tok);
            }
            return merged;
          });
        }
        if (data.comments) {
          const remoteComments = data.comments;
          setComments((prev) => {
            const merged: Record<string, ProofComment[]> = { ...remoteComments };
            for (const tok of inflight.keys()) {
              if (prev[tok]) merged[tok] = prev[tok];
              else delete merged[tok];
            }
            return merged;
          });
        }
      } catch {
        // Silent retry on next poll interval
      }
    };

    const interval = setInterval(() => void poll(), POLL_INTERVAL_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastPollAt > 5000) {
        void poll();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [sessionToken, useAtomic, submitted]);

  /** Send an atomic PATCH /api/proof/:token/asset mutation with optimistic reconciliation. */
  const sendAssetPatch = useCallback(
    async (
      assetToken: string,
      payload: Record<string, unknown>,
      rollback: () => void,
    ): Promise<boolean> => {
      if (!sessionToken || submitted) return false;
      inFlightAssetsRef.current.set(
        assetToken,
        (inFlightAssetsRef.current.get(assetToken) ?? 0) + 1,
      );
      setInFlightCount((n) => n + 1);
      setSaveState('saving');

      const finishInFlight = (markSaved: boolean) => {
        const remainingForAsset = (inFlightAssetsRef.current.get(assetToken) ?? 1) - 1;
        if (remainingForAsset <= 0) inFlightAssetsRef.current.delete(assetToken);
        else inFlightAssetsRef.current.set(assetToken, remainingForAsset);
        setInFlightCount((n) => {
          const next = Math.max(0, n - 1);
          if (markSaved && next === 0) setSaveState('saved');
          return next;
        });
        return remainingForAsset;
      };

      try {
        const res = await fetch(
          withBasePath(`/api/proof/${encodeURIComponent(sessionToken)}/asset`),
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ assetToken, ...payload }),
          },
        );

        if (res.status === 409) {
          finishInFlight(true);
          setSubmitted(true);
          rollback();
          return false;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const data = (await res.json()) as {
          revision?: number;
          bookVotes?: string[];
          needsEdit?: boolean;
          comments?: ProofComment[];
        };
        if (typeof data.revision === 'number') {
          revisionRef.current = Math.max(revisionRef.current, data.revision);
        }

        const remainingForAsset = finishInFlight(true);
        if (remainingForAsset <= 0) {
          // Reconcile authoritative server state for this asset when no newer edit is pending.
          if (Array.isArray(data.bookVotes)) {
            const votes = data.bookVotes;
            setBookVotes((prev) => {
              const next = { ...prev };
              if (votes.length > 0) next[assetToken] = votes;
              else delete next[assetToken];
              return next;
            });
            setFavorites((prev) => {
              const next = new Set(prev);
              if (votes.length > 0) next.add(assetToken);
              else next.delete(assetToken);
              return next;
            });
          }
          if (typeof data.needsEdit === 'boolean') {
            const flag = data.needsEdit;
            setNeedsEditSet((prev) => {
              const next = new Set(prev);
              if (flag) next.add(assetToken);
              else next.delete(assetToken);
              return next;
            });
          }
          if (Array.isArray(data.comments)) {
            const list = data.comments;
            setComments((prev) => {
              const next = { ...prev };
              if (list.length > 0) next[assetToken] = list;
              else delete next[assetToken];
              return next;
            });
          }
        }
        return true;
      } catch {
        finishInFlight(false);
        rollback();
        setSaveState('error');
        return false;
      }
    },
    [sessionToken, submitted],
  );

  const toggleBookVote = useCallback(
    (token: string) => {
      if (!sessionToken || submitted) return;
      const prevTokenVotes = bookVotesRef.current[token];
      const prevTokenFav = favoritesRef.current.has(token);
      const currentVoters = prevTokenVotes ?? [];
      const voter = activeReviewer;
      const currentlyVoted = voter ? currentVoters.includes(voter) : prevTokenFav;
      const nextValue = !currentlyVoted;

      setBookVotes((prev) => {
        const list = prev[token] ?? [];
        const nextList = nextValue
          ? voter && !list.includes(voter)
            ? [...list, voter]
            : list
          : voter
            ? list.filter((r) => r !== voter)
            : [];
        const next = { ...prev };
        if (nextList.length > 0) next[token] = nextList;
        else delete next[token];
        return next;
      });
      setFavorites((prev) => {
        const next = new Set(prev);
        const currentList = prevTokenVotes ?? [];
        const hasAnyAfter = nextValue ? true : currentList.filter((r) => r !== voter).length > 0;
        if (hasAnyAfter) next.add(token);
        else next.delete(token);
        return next;
      });

      void sendAssetPatch(token, { op: 'toggleBookVote', value: nextValue }, () => {
        setBookVotes((cur) => {
          const next = { ...cur };
          if (prevTokenVotes && prevTokenVotes.length > 0) next[token] = prevTokenVotes;
          else delete next[token];
          return next;
        });
        setFavorites((cur) => {
          const next = new Set(cur);
          if (prevTokenFav) next.add(token);
          else next.delete(token);
          return next;
        });
      });
    },
    [sessionToken, submitted, activeReviewer, sendAssetPatch],
  );

  const toggleNeedsEdit = useCallback(
    (token: string) => {
      if (!sessionToken || submitted) return;
      const hadFlag = needsEditRef.current.has(token);
      const nextValue = !hadFlag;
      setNeedsEditSet((cur) => {
        const next = new Set(cur);
        if (nextValue) next.add(token);
        else next.delete(token);
        return next;
      });
      void sendAssetPatch(token, { op: 'toggleNeedsEdit', value: nextValue }, () => {
        setNeedsEditSet((cur) => {
          const next = new Set(cur);
          if (hadFlag) next.add(token);
          else next.delete(token);
          return next;
        });
      });
    },
    [sessionToken, submitted, sendAssetPatch],
  );

  const addComment = useCallback(
    async (token: string, text: string): Promise<boolean> => {
      const trimmed = text.trim();
      if (!sessionToken || submitted || !trimmed) return false;
      const tempComment: ProofComment = {
        id: `pending-${Date.now()}`,
        author: activeReviewer,
        text: trimmed,
        createdAt: new Date().toISOString(),
      };
      setComments((cur) => ({
        ...cur,
        [token]: [...(cur[token] ?? []), tempComment],
      }));
      return sendAssetPatch(token, { op: 'addComment', text: trimmed }, () => {
        setComments((cur) => {
          const list = (cur[token] ?? []).filter((c) => c.id !== tempComment.id);
          const next = { ...cur };
          if (list.length > 0) next[token] = list;
          else delete next[token];
          return next;
        });
      });
    },
    [sessionToken, submitted, activeReviewer, sendAssetPatch],
  );

  const deleteComment = useCallback(
    async (token: string, commentId: string): Promise<boolean> => {
      if (!sessionToken || submitted) return false;
      const deleted = (commentsRef.current[token] ?? []).find((c) => c.id === commentId);
      setComments((cur) => {
        const list = (cur[token] ?? []).filter((c) => c.id !== commentId);
        const next = { ...cur };
        if (list.length > 0) next[token] = list;
        else delete next[token];
        return next;
      });
      return sendAssetPatch(token, { op: 'deleteComment', commentId }, () => {
        if (!deleted) return;
        setComments((cur) => {
          const existing = cur[token] ?? [];
          if (existing.some((c) => c.id === deleted.id)) return cur;
          return { ...cur, [token]: [...existing, deleted] };
        });
      });
    },
    [sessionToken, submitted, sendAssetPatch],
  );

  const switchReviewer = useCallback(async () => {
    if (!sessionToken) return;
    await fetch(withBasePath(`/api/proof/${encodeURIComponent(sessionToken)}/auth`), {
      method: 'DELETE',
    });
    window.location.reload();
  }, [sessionToken]);

  const submit = useCallback(async (): Promise<boolean> => {
    if (!sessionToken) return false;
    if (!useAtomic && editsRef.current > savedEdits.current && !(await saveNow())) return false;
    try {
      const res = await fetch(
        withBasePath(`/api/proof/${encodeURIComponent(sessionToken)}/submit`),
        {
          method: 'POST',
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSubmitted(true);
      return true;
    } catch {
      setSaveState('error');
      return false;
    }
  }, [sessionToken, useAtomic, saveNow]);

  const refreshSession = useCallback(async (): Promise<void> => {
    if (!sessionToken) return;
    try {
      const res = await fetch(
        withBasePath(`/api/proof/${encodeURIComponent(sessionToken)}/status`),
        {
          cache: 'no-store',
        },
      );
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        submitted?: unknown;
        downloadsRemaining?: unknown;
      } | null;
      if (!data) return;
      if (typeof data.submitted === 'boolean') {
        setSubmitted(data.submitted);
      }
      if (data.downloadsRemaining === null || typeof data.downloadsRemaining === 'number') {
        setDownloadsRemaining(data.downloadsRemaining);
      }
    } catch {
      // Transient status check failure leaves the last server-confirmed count intact.
    }
  }, [sessionToken]);

  const retrySave = useCallback(async (): Promise<boolean> => {
    if (!sessionToken) return true;
    if (!useAtomic) return saveNow();
    setSaveState('saving');
    try {
      const res = await fetch(
        withBasePath(`/api/proof/${encodeURIComponent(sessionToken)}/state`),
        {
          cache: 'no-store',
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        revision?: number;
        selection?: string[];
        bookVotes?: Record<string, string[]>;
        needsEdit?: string[];
        comments?: Record<string, ProofComment[]>;
        submitted?: boolean;
      };
      if (typeof data.revision === 'number') {
        revisionRef.current = Math.max(revisionRef.current, data.revision);
      }
      if (typeof data.submitted === 'boolean') {
        setSubmitted(data.submitted);
      }
      if (data.bookVotes) setBookVotes(data.bookVotes);
      if (data.selection) setFavorites(new Set(data.selection));
      if (data.needsEdit) setNeedsEditSet(new Set(data.needsEdit));
      if (data.comments) setComments(data.comments);
      setSaveState('saved');
      return true;
    } catch {
      setSaveState('error');
      return false;
    }
  }, [sessionToken, useAtomic, saveNow]);

  /** A session edit: counted for autosave, refused once submitted. */
  const editSelection = (update: (prev: Set<string>) => Set<string>) => {
    if (submitted) return;
    setEdits((n) => n + 1);
    setFavorites(update);
  };

  const toggleFavorite = (token: string) => {
    if (sessionInit) {
      if (useAtomic) {
        toggleBookVote(token);
        return;
      }
      editSelection((prev) => {
        const next = new Set(prev);
        if (next.has(token)) next.delete(token);
        else next.add(token);
        return next;
      });
      return;
    }
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(token)) {
        next.delete(token);
      } else {
        next.add(token);
      }
      try {
        localStorage.setItem(storageKey, JSON.stringify(Array.from(next)));
      } catch (e) {
        console.error('Failed to save favorites', e);
      }
      return next;
    });
  };

  const isFavorite = (token: string) => favorites.has(token);

  const clearFavorites = () => {
    if (sessionInit) {
      if (useAtomic) return;
      editSelection(() => new Set());
      return;
    }
    setFavorites(new Set());
    try {
      localStorage.removeItem(storageKey);
    } catch (e) {
      console.error('Failed to clear favorites', e);
    }
  };

  const getProofingUrl = () => {
    if (albumTokens.length === 0 || favorites.size === 0) {
      return typeof window !== 'undefined' ? window.location.href : '';
    }
    const indices: number[] = [];
    albumTokens.forEach((token, index) => {
      if (favorites.has(token)) {
        indices.push(index);
      }
    });
    const code = encodeProofBitmask(indices);
    const url = new URL(typeof window !== 'undefined' ? window.location.href : 'http://localhost');
    if (code) {
      url.searchParams.set('proof', code);
    } else {
      url.searchParams.delete('proof');
    }
    return url.toString();
  };

  const getSelectedTokens = () => albumTokens.filter((token) => favorites.has(token));

  const getFormattedList = () => {
    const selectedIndices: number[] = [];
    albumTokens.forEach((token, index) => {
      if (favorites.has(token)) {
        selectedIndices.push(index + 1);
      }
    });
    if (selectedIndices.length === 0) return t.proofing.listEmpty(albumName);
    return t.proofing.listSummary(
      albumName,
      selectedIndices.length,
      `#${selectedIndices.join(', #')}`,
    );
  };

  const hasBookVote = useCallback(
    (token: string, reviewer?: string) => {
      const votes = bookVotes[token];
      if (votes && votes.length > 0) {
        const who = reviewer ?? activeReviewer;
        return who ? votes.includes(who) : true;
      }
      // Fallback for legacy single-client selections without explicit bookVotes
      return !collaborative && !reviewer && favorites.has(token);
    },
    [bookVotes, activeReviewer, collaborative, favorites],
  );

  const isAgreed = useCallback(
    (token: string) => {
      if (reviewers.length < 2) return false;
      const votes = bookVotes[token] ?? [];
      return reviewers.every((r) => votes.includes(r));
    },
    [reviewers, bookVotes],
  );

  const isNeedsEdit = useCallback((token: string) => needsEditSet.has(token), [needsEditSet]);

  const getComments = useCallback((token: string) => comments[token] ?? [], [comments]);

  const matchesFilter = useCallback(
    (token: string, target: ProofFilterMode = filter): boolean => {
      switch (target) {
        case 'all':
          return true;
        case 'book':
          return favorites.has(token) || (bookVotes[token]?.length ?? 0) > 0;
        case 'mine':
          return hasBookVote(token);
        case 'suggested':
          return (bookVotes[token]?.length ?? 0) > 0 && !hasBookVote(token);
        case 'agreed':
          return isAgreed(token);
        case 'popular':
          return (bookVotes[token]?.length ?? 0) >= 2;
        case 'needs-edit':
          return needsEditSet.has(token);
        case 'commented':
          return (comments[token]?.length ?? 0) > 0;
        case 'unreviewed': {
          const votedByMe = hasBookVote(token);
          const flagged = needsEditSet.has(token);
          const assetComments = comments[token] ?? [];
          const hasComment = collaborative
            ? assetComments.some((c) => c.author === activeReviewer)
            : assetComments.length > 0;
          return !votedByMe && !flagged && !hasComment;
        }
      }
    },
    [
      filter,
      favorites,
      bookVotes,
      isAgreed,
      needsEditSet,
      comments,
      hasBookVote,
      collaborative,
      activeReviewer,
    ],
  );

  const countDownload = useCallback(() => {
    setDownloadsRemaining((n) => (n === null ? null : Math.max(0, n - 1)));
  }, []);

  const sessionValue = useMemo(
    () =>
      sessionInit
        ? {
            saveState,
            unsaved: useAtomic ? inFlightCount > 0 : edits > savedEditsShown,
            submitted,
            submit,
            retrySave,
            refreshSession,
            download: sessionInit.download,
            downloadsRemaining,
            countDownload,
            archiveUrl: withBasePath(`/api/proof/${encodeURIComponent(sessionInit.token)}/archive`),
            token: sessionInit.token,
            uploadTargets: sessionInit.uploadTargets ?? [],
            collaborative,
            allowOpenGuests: Boolean(sessionInit.allowOpenGuests),
            allowSubmit: sessionInit.allowSubmit !== false,
            reviewers,
            activeReviewer,
            bookVotes,
            needsEditSet,
            comments,
            filter,
            setFilter,
            hasBookVote,
            isAgreed,
            isNeedsEdit,
            getComments,
            matchesFilter,
            toggleBookVote,
            toggleNeedsEdit,
            addComment,
            deleteComment,
            switchReviewer,
          }
        : undefined,
    [
      sessionInit,
      saveState,
      useAtomic,
      inFlightCount,
      edits,
      savedEditsShown,
      submitted,
      submit,
      retrySave,
      refreshSession,
      downloadsRemaining,
      countDownload,
      collaborative,
      reviewers,
      activeReviewer,
      bookVotes,
      needsEditSet,
      comments,
      filter,
      setFilter,
      hasBookVote,
      isAgreed,
      isNeedsEdit,
      getComments,
      matchesFilter,
      toggleBookVote,
      toggleNeedsEdit,
      addComment,
      deleteComment,
      switchReviewer,
    ],
  );

  const contextValue = useMemo(
    () => ({
      favorites,
      toggleFavorite,
      isFavorite,
      clearFavorites,
      isFilterActive,
      setIsFilterActive,
      isModalOpen,
      setIsModalOpen,
      getProofingUrl,
      getFormattedList,
      getSelectedTokens,
      allowMailto,
      encodedMailto,
      downloadArchiveUrl,
      mergedProofCount,
      dismissMergedNotice,
      session: sessionValue,
    }),
    [
      favorites,
      toggleFavorite,
      isFavorite,
      clearFavorites,
      isFilterActive,
      setIsFilterActive,
      isModalOpen,
      setIsModalOpen,
      getProofingUrl,
      getFormattedList,
      getSelectedTokens,
      allowMailto,
      encodedMailto,
      downloadArchiveUrl,
      mergedProofCount,
      dismissMergedNotice,
      sessionValue,
    ],
  );

  return <ProofingContext.Provider value={contextValue}>{children}</ProofingContext.Provider>;
}
