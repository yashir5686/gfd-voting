import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle,
  Clock,
  HourglassHigh,
  Lock,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
  WarningCircle,
  WifiSlash,
} from '@phosphor-icons/react';
import { fetchPublicState, submitBallot } from '../lib/api.js';
import { useEventStream, useSyncedCountdown } from '../lib/useEventStream.js';
import { CountdownClock } from '../components/CountdownClock.jsx';
import { CandidateCard } from '../components/CandidateCard.jsx';
import { BallotBar } from '../components/BallotBar.jsx';
import { ResultsReveal } from '../components/ResultsReveal.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';

export function VotePage({ onNavigate }) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [serverOffsetMs, setServerOffsetMs] = useState(0);

  const [selectedIds, setSelectedIds] = useState([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'error' | 'info', text: string }

  const refreshInFlight = useRef(false);

  const loadState = useCallback(async () => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    try {
      const next = await fetchPublicState();
      if (next?.timer?.serverNow) {
        setServerOffsetMs(next.timer.serverNow - Date.now());
      }
      setState(next);
      setLoadError('');
      // Strip any removed contestant IDs from current local selection
      const validIds = new Set((next.contestants || []).map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch (err) {
      setLoadError(err.message || 'Unable to connect to voting server.');
    } finally {
      setLoading(false);
      refreshInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const { connected } = useEventStream(
    useCallback(
      (msg) => {
        if (msg?.timer?.serverNow) {
          setServerOffsetMs(msg.timer.serverNow - Date.now());
        } else if (msg?.serverNow) {
          setServerOffsetMs(msg.serverNow - Date.now());
        }
        loadState();
      },
      [loadState],
    ),
    Boolean(state),
    state?.realtimeMode || 'poll',
  );

  const remainingMs = useSyncedCountdown(state?.timer, serverOffsetMs);

  // Immediately re-sync once local countdown reaches zero during running state
  useEffect(() => {
    if (state?.timer?.status === 'running' && remainingMs <= 0) {
      const t = setTimeout(() => {
        loadState();
      }, 400);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [state?.timer?.status, remainingMs, loadState]);

  const contestants = state?.contestants || [];
  const contestantMap = useMemo(
    () => new Map(contestants.map((c) => [c.id, c])),
    [contestants],
  );
  const minVotes = state?.rules?.effectiveMinVotes ?? 2;
  const maxVotes = state?.rules?.maxVotes ?? 3;
  const hasVoted = Boolean(state?.viewer?.hasVoted);
  const votedIds = state?.viewer?.ballot?.contestantIds || [];
  const timerStatus = state?.timer?.status || 'waiting';
  const phase = state?.phase || timerStatus;
  const votingOpen = timerStatus === 'running' && remainingMs > 0 && !hasVoted && !state?.resultsApproved;

  const selectedContestants = selectedIds.map((id) => contestantMap.get(id)).filter(Boolean);

  const handleToggle = (id) => {
    if (!votingOpen) {
      if (timerStatus === 'waiting') {
        setFeedback({ type: 'info', text: 'Voting opens as soon as the host starts the 5-minute countdown.' });
      }
      return;
    }
    setFeedback(null);
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= maxVotes) {
        setFeedback({ type: 'info', text: `You can choose up to ${maxVotes} contestants. Remove one to switch.` });
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleConfirmSubmit = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await submitBallot(selectedIds);
      if (res.state) {
        setState(res.state);
        if (res.state.timer?.serverNow) {
          setServerOffsetMs(res.state.timer.serverNow - Date.now());
        }
      } else {
        await loadState();
      }
      setConfirmOpen(false);
      setSelectedIds([]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setConfirmOpen(false);
      setFeedback({ type: 'error', text: err.message || 'Could not submit your vote.' });
      if (err.code === 'DUPLICATE_VOTER' || err.code === 'VOTING_CLOSED') {
        await loadState();
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !state) {
    return (
      <div className="min-h-[100dvh] bg-[#09090b] text-[#f5f5f0] flex flex-col items-center justify-center px-6">
        <img
          src="/gfdlogo.png"
          alt="Ghori Fashion Designer"
          className="h-20 w-20 rounded-full object-contain"
        />
        <p className="mt-4 font-display text-2xl font-bold uppercase tracking-wide text-[#f5f5f0]">
          Loading Show Pass
        </p>
      </div>
    );
  }

  const event = state?.event || {
    brandName: 'Ghori Fashion Designer',
    shortName: 'GFD',
    title: 'Farewell Event & Fashion Show',
    batchLabel: 'October Batch Finale',
  };

  return (
    <div className={`min-h-[100dvh] bg-[#09090b] text-[#f5f5f0] ${votingOpen ? 'pb-36 sm:pb-28' : 'pb-16'}`}>
      {/* Hero Banner with Runway Atmosphere */}
      <header className="relative overflow-hidden border-b border-[#22222a]">
        <img
          src="/runway-hero.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-55"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#09090b]/55 via-[#09090b]/72 to-[#09090b]" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#09090b]/85 via-[#09090b]/35 to-transparent" />

        <div className="relative z-10 mx-auto max-w-5xl px-4 pb-7 pt-5 sm:px-6 sm:pb-9 sm:pt-7">
          {/* Compact top utility line */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#c7c7d1]">
              <span
                className={`h-2 w-2 rounded-full ${
                  connected ? 'bg-[#6dd901]' : 'bg-amber-400'
                }`}
              />
              <span>{connected ? 'Live sync' : 'Reconnecting'}</span>
              {event.batchLabel && (
                <>
                  <span className="hidden sm:inline text-[#525260]">·</span>
                  <span className="hidden sm:inline text-[#a6a6b2]">{event.batchLabel}</span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="flex items-center gap-1.5 rounded-[8px] border border-white/15 bg-[#09090b]/60 px-2.5 py-1 text-xs font-medium text-[#c7c7d1] backdrop-blur-sm transition-colors hover:border-[#6dd901]/60 hover:text-[#f5f5f0]"
            >
              <SlidersHorizontal size={13} weight="bold" />
              <span>Admin</span>
            </button>
          </div>

          {/* Identity Lockup */}
          <div className="mt-6 flex flex-col gap-5 sm:mt-7 sm:flex-row sm:items-center sm:gap-7">
            <div className="relative shrink-0 self-start">
              <img
                src="/gfdlogo.png"
                alt="Ghori Fashion Designer logo"
                className="h-24 w-24 rounded-full object-contain shadow-[0_14px_32px_rgba(0,0,0,0.65)] ring-1 ring-white/15 sm:h-32 sm:w-32"
              />
            </div>

            <div className="min-w-0 flex-1">
              <h1 className="font-display text-5xl font-black uppercase leading-[0.9] tracking-tight text-[#f5f5f0] sm:text-6xl lg:text-7xl">
                {event.brandName}
              </h1>
              <p className="mt-2 font-display text-2xl font-bold uppercase tracking-wide text-[#6dd901] sm:text-3xl">
                {event.title}
              </p>
              <p className="mt-2 max-w-[54ch] text-sm leading-relaxed text-[#d4d4dc]">
                {phase === 'results'
                  ? 'Official results approved and live below.'
                  : phase === 'awaiting_results'
                    ? 'Voting has closed. Results appear here once approved.'
                    : `Cast ${minVotes} to ${maxVotes} votes. One vote per contestant, one ballot per person.`}
              </p>
            </div>
          </div>

          {/* Synchronized Countdown Strip */}
          {phase !== 'results' && (
            <div className="mt-6 max-w-2xl">
              <CountdownClock timer={state?.timer} remainingMs={remainingMs} />
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-4 pt-6 sm:px-6 sm:pt-8 space-y-6">
        {loadError && (
          <div className="flex items-center gap-3 rounded-[12px] border border-rose-500/45 bg-rose-950/35 px-4 py-3 text-sm text-rose-200">
            <WifiSlash size={18} weight="bold" className="shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className={`flex items-start gap-2.5 rounded-[12px] border px-4 py-3 text-sm ${
              feedback.type === 'error'
                ? 'border-rose-500/45 bg-rose-950/35 text-rose-200'
                : 'border-[#6dd901]/40 bg-[#141a0f] text-[#dce8cf]'
            }`}
          >
            <WarningCircle size={18} weight="fill" className="mt-0.5 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        {/* PHASE: OFFICIAL APPROVED RESULTS */}
        {phase === 'results' && state?.results && (
          <ResultsReveal results={state.results} event={event} />
        )}

        {/* PHASE: VOTING ENDED — RESULTS WINDOW OPEN, AWAITING ADMIN APPROVAL */}
        {phase === 'awaiting_results' && (
          <section className="rise-in rounded-[14px] border border-[#2f2f3b] bg-[#121217] p-6 text-center sm:p-10">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[#6dd901]/45 bg-[#161c11] text-[#6dd901]">
              <HourglassHigh size={28} weight="duotone" />
            </div>
            <h2 className="mt-4 font-display text-4xl font-black uppercase tracking-tight text-[#f5f5f0] sm:text-5xl">
              Results Window Open
            </h2>
            <p className="mx-auto mt-2.5 max-w-[46ch] text-sm leading-relaxed text-[#b4b4c0] sm:text-base">
              The 5-minute voting window has ended and no further votes can be cast. Final standings will appear here automatically once approved by the organizer.
            </p>
            <div className="mx-auto mt-5 inline-flex items-center gap-2 rounded-full border border-[#2d2d38] bg-[#1a1a22] px-3.5 py-1.5 text-xs font-medium text-[#d4d4dc]">
              <span className="h-2 w-2 rounded-full bg-amber-400 live-dot" />
              Awaiting organizer approval
            </div>
          </section>
        )}

        {/* ALREADY VOTED RECEIPT */}
        {hasVoted && phase !== 'results' && (
          <section className="rise-in overflow-hidden rounded-[14px] border border-[#6dd901]/50 bg-[#12170e]">
            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <CheckCircle size={24} weight="fill" className="text-[#6dd901]" />
                  <div>
                    <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-[#f5f5f0] sm:text-3xl leading-none">
                      Ballot Recorded
                    </h2>
                    <p className="mt-1 text-xs text-[#b7c4ab]">
                      One-time vote locked for this device &amp; network.
                    </p>
                  </div>
                </div>

                {state?.viewer?.ballot?.ballotCode && (
                  <div className="flex items-center gap-1.5 rounded-[8px] border border-[#6dd901]/35 bg-[#0c1009] px-3 py-1.5">
                    <Ticket size={14} weight="bold" className="text-[#6dd901]" />
                    <span className="font-mono-num text-xs font-bold text-[#6dd901]">
                      {state.viewer.ballot.ballotCode}
                    </span>
                  </div>
                )}
              </div>

              {votedIds.length > 0 && (
                <div className="mt-4 stitch-divider-lime pt-4">
                  <div className="text-xs font-medium text-[#a6b599] mb-2">Your selections</div>
                  <div className="flex flex-wrap gap-2">
                    {votedIds.map((id) => {
                      const c = contestantMap.get(id);
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#3a4a2b] bg-[#192213] px-3 py-1.5 text-xs font-semibold text-[#f5f5f0]"
                        >
                          {c ? (
                            <>
                              <span className="font-mono-num text-[#6dd901]">#{c.number}</span>
                              {c.name}
                            </>
                          ) : (
                            'Contestant'
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Contestant Grid (Visible during waiting, paused, running, or receipt before results) */}
        {phase !== 'results' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-3xl font-extrabold uppercase tracking-tight text-[#f5f5f0] sm:text-4xl">
                  {votingOpen ? 'Select Your Favorites' : 'Contestants'}
                </h2>
                <p className="mt-1 text-xs text-[#a6a6b2] sm:text-sm">
                  {votingOpen
                    ? `Choose ${minVotes} to ${maxVotes} contestants. Tap a card to toggle your vote.`
                    : hasVoted
                      ? 'Your ballot is locked. Stay on this page for the official reveal.'
                      : phase === 'awaiting_results'
                        ? 'Voting is closed for all contestants.'
                        : 'Preview the lineup. Voting unlocks when the countdown begins.'}
                </p>
              </div>

              <div className="flex items-center gap-3 text-xs text-[#a6a6b2]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck size={15} weight="fill" className="text-[#6dd901]" />
                  <span>1 ballot per person</span>
                </span>
                {typeof state?.participationCount === 'number' && (
                  <span className="font-mono-num rounded-[6px] border border-[#2a2a33] bg-[#141419] px-2 py-1 text-[#d4d4dc]">
                    {state.participationCount} voted
                  </span>
                )}
              </div>
            </div>

            {contestants.length === 0 ? (
              <div className="rounded-[14px] border border-dashed border-[#343440] bg-[#111116] p-10 text-center">
                <Clock size={26} weight="duotone" className="mx-auto text-[#8f8f9c]" />
                <p className="mt-3 text-sm font-medium text-[#f5f5f0]">Contestants are being finalized</p>
                <p className="mt-1 text-xs text-[#a6a6b2]">
                  Add candidates from the Admin panel and they will appear here instantly.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
                {contestants.map((contestant) => {
                  const selIdx = selectedIds.indexOf(contestant.id);
                  const isSelected = selIdx !== -1;
                  const isVotedChoice = hasVoted && votedIds.includes(contestant.id);
                  return (
                    <CandidateCard
                      key={contestant.id}
                      contestant={contestant}
                      selected={isSelected}
                      selectionIndex={selIdx}
                      votingOpen={votingOpen}
                      disabledByLimit={selectedIds.length >= maxVotes}
                      lockedAsVotedChoice={isVotedChoice}
                      onToggle={handleToggle}
                    />
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Quiet Rules Footer */}
        <footer className="mt-10 border-t border-[#1e1e26] pt-6 text-xs text-[#8f8f9c]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-semibold text-[#c7c7d1]">{event.brandName}</span>
              <span>Max {maxVotes} votes</span>
              <span>Minimum {minVotes} to submit</span>
              <span className="inline-flex items-center gap-1">
                <Lock size={11} weight="bold" /> Duplicate IP &amp; device blocked
              </span>
            </div>
            <div className="flex items-center gap-3">
              {event.venueLabel && <span>{event.venueLabel}</span>}
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="underline decoration-[#3f3f4c] underline-offset-4 hover:text-[#f5f5f0] hover:decoration-[#6dd901]"
              >
                Organizer Admin
              </button>
            </div>
          </div>
        </footer>
      </main>

      {/* Bottom Sticky Ballot Dock */}
      {votingOpen && contestants.length > 0 && (
        <BallotBar
          selectedContestants={selectedContestants}
          minVotes={minVotes}
          maxVotes={maxVotes}
          onRemove={(id) => setSelectedIds((prev) => prev.filter((x) => x !== id))}
          onSubmitClick={() => setConfirmOpen(true)}
          submitting={submitting}
        />
      )}

      {/* Final Ballot Confirmation Dialog */}
      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Your Ballot"
        description="Once submitted, your votes cannot be changed and your device cannot vote again."
        confirmLabel={`Cast ${selectedIds.length} Votes`}
        cancelLabel="Go Back"
        busy={submitting}
        onConfirm={handleConfirmSubmit}
        onClose={() => setConfirmOpen(false)}
      >
        <div className="space-y-2">
          {selectedContestants.map((c, idx) => (
            <div
              key={c.id}
              className="flex items-center justify-between rounded-[10px] border border-[#2a2a33] bg-[#1a1a22] px-3.5 py-2.5"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono-num text-xs font-bold text-[#6dd901]">
                  {idx + 1}.
                </span>
                <span className="truncate text-sm font-semibold text-[#f5f5f0]">{c.name}</span>
              </div>
              <span className="font-mono-num text-xs text-[#a6a6b2]">#{c.number}</span>
            </div>
          ))}
        </div>
      </ConfirmDialog>
    </div>
  );
}
