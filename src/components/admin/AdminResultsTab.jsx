import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle,
  Crown,
  Eye,
  EyeSlash,
  FloppyDisk,
  Globe,
  Lock,
  Prohibit,
  Warning,
  ArrowUp,
  ArrowDown,
} from '@phosphor-icons/react';
import { adminRequest } from '../../lib/api.js';

export function AdminResultsTab({ dashboard, onUpdate, notify, onOpenConfirm }) {
  const settings = dashboard.settings;
  const preview = dashboard.publishedPreview;
  const contestants = dashboard.contestants || [];

  const [resultsMessage, setResultsMessage] = useState(settings.resultsMessage || '');
  useEffect(() => {
    setResultsMessage(settings.resultsMessage || '');
  }, [settings.resultsMessage]);
  const [busyId, setBusyId] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  const sortedForEditor = useMemo(() => {
    return [...contestants].sort((a, b) => {
      if (settings.rankingMode === 'manual') {
        const ra = Number(a.manualRank) > 0 ? Number(a.manualRank) : 9999;
        const rb = Number(b.manualRank) > 0 ? Number(b.manualRank) : 9999;
        if (ra !== rb) return ra - rb;
      }
      if (b.rawVotes !== a.rawVotes) return b.rawVotes - a.rawVotes;
      return (a.order ?? 0) - (b.order ?? 0);
    });
  }, [contestants, settings.rankingMode]);

  const updateControl = async (payload, okMsg) => {
    setSavingMeta(true);
    try {
      const next = await adminRequest('/api/admin/results-control', { method: 'PUT', body: payload });
      onUpdate(next);
      if (okMsg) notify('success', okMsg);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSavingMeta(false);
    }
  };

  const patchContestant = async (id, patch, okMsg) => {
    setBusyId(id);
    try {
      const next = await adminRequest(`/api/admin/contestants/${id}`, { method: 'PUT', body: patch });
      onUpdate(next);
      if (okMsg) notify('success', okMsg);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  };

  const shiftManualRank = async (idx, dir) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= sortedForEditor.length) return;
    const reordered = [...sortedForEditor];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    const overrides = reordered.map((c, i) => ({ id: c.id, manualRank: i + 1 }));
    await updateControl({ rankingMode: 'manual', overrides }, 'Updated manual ranking order.');
  };

  const handlePublishToggle = () => {
    if (settings.resultsApproved) {
      onOpenConfirm({
        title: 'Hold Back Results?',
        description: 'This will immediately hide the results from every attendee screen and show the awaiting-approval window.',
        confirmLabel: 'Hide Results',
        variant: 'danger',
        action: async () => {
          const next = await adminRequest('/api/admin/results/unpublish', { method: 'POST' });
          onUpdate(next);
          notify('info', 'Results hidden from public view.');
        },
      });
      return;
    }

    const votingStillRunning = dashboard.timer?.status === 'running';
    onOpenConfirm({
      title: 'Approve & Publish Results?',
      description: votingStillRunning
        ? `Voting is still running! Publishing now reveals the current standings (Winner: ${preview.winner?.name || 'None'}) to all attendees immediately.`
        : `Everyone viewing the website will immediately see the approved standings with ${preview.winner ? `"${preview.winner.name}" as Final Winner` : 'no winner crowned'}.`,
      confirmLabel: 'Approve & Publish',
      variant: 'primary',
      action: async () => {
        const next = await adminRequest('/api/admin/results/approve', {
          method: 'POST',
          body: { resultsMessage },
        });
        onUpdate(next);
        notify('success', 'Official results published live!');
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Publish Gate Banner */}
      <div
        className={`rounded-[14px] border p-5 sm:p-6 ${
          settings.resultsApproved
            ? 'border-[#6dd901]/55 bg-[#12180e]'
            : 'border-[#2f2f3b] bg-[#141419]'
        }`}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {settings.resultsApproved ? (
                <Globe size={19} weight="fill" className="text-[#6dd901]" />
              ) : (
                <Lock size={19} weight="fill" className="text-amber-400" />
              )}
              <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-[#f5f5f0] sm:text-3xl">
                {settings.resultsApproved ? 'Results Live Publicly' : 'Results Locked (Draft)'}
              </h2>
            </div>
            <p className="text-sm text-[#b4b4c0]">
              {settings.resultsApproved
                ? 'Attendees currently see your approved winner and standings. Changes below update live.'
                : 'Zero vote data or winner info is exposed publicly until you click Approve & Publish.'}
            </p>
          </div>

          <button
            type="button"
            onClick={handlePublishToggle}
            className={`cursor-pointer shrink-0 rounded-[10px] px-5 py-3 text-sm font-bold whitespace-nowrap transition-colors ${
              settings.resultsApproved
                ? 'border border-rose-500/50 bg-rose-950/45 text-rose-200 hover:bg-rose-900/55'
                : 'bg-[#6dd901] text-[#09090b] hover:bg-[#7ef00f]'
            }`}
          >
            {settings.resultsApproved ? 'Unpublish / Hold Back' : 'Approve & Publish Results'}
          </button>
        </div>

        {(preview.warnings || []).length > 0 && (
          <div className="mt-4 space-y-2 rounded-[10px] border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
            {preview.warnings.map((w, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Warning size={15} weight="fill" className="shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Preview vs Display Options */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Public Preview */}
        <div className="rounded-[14px] border border-[#2a2a33] bg-[#121217] p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#23232c]">
            <div>
              <h3 className="font-display text-xl font-extrabold uppercase text-[#f5f5f0]">
                Public Results Preview
              </h3>
              <p className="text-xs text-[#a6a6b2]">Exact order attendees see once approved</p>
            </div>
            <span className="rounded-full border border-[#2f2f3b] bg-[#1a1a22] px-2.5 py-1 text-[11px] font-semibold text-[#d4d4dc]">
              {settings.rankingMode === 'manual' ? 'Manual Order' : 'Auto + Overrides'}
            </span>
          </div>

          <div className="mt-3 divide-y divide-[#202028]">
            {(preview.standings || []).length === 0 ? (
              <p className="py-6 text-center text-sm text-[#8f8f9c]">No visible contestants in results.</p>
            ) : (
              preview.standings.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`font-mono-num w-8 shrink-0 text-sm font-bold ${
                        s.isWinner ? 'text-[#6dd901]' : 'text-[#a6a6b2]'
                      }`}
                    >
                      #{s.publishedRank}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-[#f5f5f0]">{s.name}</span>
                        {s.isWinner && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#6dd901] px-2 py-0.5 text-[10px] font-extrabold text-[#09090b]">
                            <Crown size={10} weight="fill" /> Winner
                          </span>
                        )}
                        {s.forcedWinner && (
                          <span className="rounded-full border border-[#6dd901]/40 bg-[#1a2411] px-1.5 py-0.5 text-[10px] text-[#b4e87e]">
                            Pinned
                          </span>
                        )}
                        {s.blockedFromWinning && (
                          <span className="rounded-full border border-rose-500/40 bg-rose-950/40 px-1.5 py-0.5 text-[10px] text-rose-300">
                            Blocked #1
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#8f8f9c]">
                        Accurate raw: {s.rawVotes} (rank #{s.rawRank})
                        {s.voteAdjustment ? ` · Adj ${s.voteAdjustment > 0 ? '+' : ''}${s.voteAdjustment}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono-num text-xs text-[#d4d4dc]">
                    {settings.publicCountMode === 'hidden'
                      ? 'Count hidden'
                      : settings.publicCountMode === 'raw'
                        ? `${s.rawVotes} shown`
                        : `${s.adjustedVotes} shown`}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Display Settings */}
        <div className="rounded-[14px] border border-[#2a2a33] bg-[#121217] p-5 space-y-4 lg:col-span-5">
          <h3 className="font-display text-xl font-extrabold uppercase text-[#f5f5f0] pb-3 border-b border-[#23232c]">
            Display Rules
          </h3>

          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1.5">Ranking Source</label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'auto', label: 'Auto by Votes' },
                { id: 'manual', label: 'Manual Ranks' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={savingMeta}
                  onClick={() => updateControl({ rankingMode: opt.id }, `Switched to ${opt.label}.`)}
                  className={`cursor-pointer rounded-[10px] border px-3 py-2 text-xs font-bold transition-colors ${
                    settings.rankingMode === opt.id
                      ? 'border-[#6dd901] bg-[#1a2411] text-[#6dd901]'
                      : 'border-[#2f2f3b] bg-[#191920] text-[#c7c7d1] hover:border-[#474757]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1.5">Public Layout</label>
            <select
              value={settings.resultsLayout || 'full'}
              onChange={(e) => updateControl({ resultsLayout: e.target.value }, 'Results layout saved.')}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 text-sm text-[#f5f5f0]"
            >
              <option value="full">Winner + Full Standings</option>
              <option value="podium">Winner + Top 3 Podium Only</option>
              <option value="winner_only">Final Winner Spotlight Only</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1.5">Vote Count Visibility</label>
            <select
              value={settings.publicCountMode || 'hidden'}
              onChange={(e) => updateControl({ publicCountMode: e.target.value }, 'Vote count visibility saved.')}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 text-sm text-[#f5f5f0]"
            >
              <option value="hidden">Rankings Only (Hide Numbers)</option>
              <option value="raw">Show Accurate Raw Counts</option>
              <option value="adjusted">Show Adjusted Display Counts</option>
            </select>
            <p className="mt-1 text-[11px] text-[#8f8f9c]">
              Keeping numbers hidden avoids mismatches when you pin a winner or customize rankings.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1.5">Winner Announcement Note</label>
            <textarea
              rows={2}
              value={resultsMessage}
              onChange={(e) => setResultsMessage(e.target.value)}
              maxLength={300}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 text-sm text-[#f5f5f0]"
              placeholder="Congratulations to all finalists..."
            />
            <button
              type="button"
              disabled={savingMeta}
              onClick={() => updateControl({ resultsMessage }, 'Announcement message saved.')}
              className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#343440] bg-[#1e1e26] px-3 py-1.5 text-xs font-semibold text-[#f5f5f0] hover:border-[#6dd901]"
            >
              <FloppyDisk size={14} weight="bold" /> Save Message
            </button>
          </div>
        </div>
      </div>

      {/* Per-Contestant Override Controls */}
      <div className="rounded-[14px] border border-[#2a2a33] bg-[#121217] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#23232c] px-5 py-4">
          <div>
            <h3 className="font-display text-2xl font-extrabold uppercase text-[#f5f5f0]">
              Contestant Winner &amp; Ranking Controls
            </h3>
            <p className="text-xs text-[#a6a6b2]">
              Accurate raw votes never change. Use these controls to pin the final winner, block someone from winning, or set manual ranks.
            </p>
          </div>
          {contestants.some((c) => c.forcedWinner || c.blockedFromWinning || c.voteAdjustment || c.manualRank || c.hideInResults) && (
            <button
              type="button"
              onClick={() =>
                updateControl(
                  {
                    rankingMode: 'auto',
                    forcedWinnerId: null,
                    overrides: contestants.map((c) => ({
                      id: c.id,
                      manualRank: null,
                      voteAdjustment: 0,
                      blockedFromWinning: false,
                      hideInResults: false,
                    })),
                  },
                  'Cleared all manual overrides. Back to pure accurate votes.',
                )
              }
              className="cursor-pointer rounded-[8px] border border-[#343440] bg-[#1b1b23] px-3 py-1.5 text-xs font-semibold text-[#d4d4dc] hover:border-[#6dd901]"
            >
              Reset All Overrides
            </button>
          )}
        </div>

        <div className="divide-y divide-[#202028]">
          {sortedForEditor.map((c, idx) => (
            <div
              key={c.id}
              className={`p-4 sm:px-5 space-y-3 ${
                c.forcedWinner ? 'bg-[#141a0f]' : c.blockedFromWinning ? 'bg-[#1b1215]' : ''
              }`}
            >
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                {/* Identity + Raw Truth */}
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex flex-col gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0 || savingMeta}
                      onClick={() => shiftManualRank(idx, -1)}
                      title="Move rank up"
                      className="rounded p-1 text-[#a6a6b2] hover:bg-[#23232c] hover:text-[#f5f5f0] disabled:opacity-25"
                    >
                      <ArrowUp size={13} weight="bold" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === sortedForEditor.length - 1 || savingMeta}
                      onClick={() => shiftManualRank(idx, 1)}
                      title="Move rank down"
                      className="rounded p-1 text-[#a6a6b2] hover:bg-[#23232c] hover:text-[#f5f5f0] disabled:opacity-25"
                    >
                      <ArrowDown size={13} weight="bold" />
                    </button>
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-xs font-bold text-[#6dd901]">#{c.number}</span>
                      <span className="text-sm font-bold text-[#f5f5f0] sm:text-base">{c.name}</span>
                      <span className="rounded-full border border-[#2f2f3b] bg-[#1a1a22] px-2 py-0.5 font-mono-num text-[11px] font-semibold text-[#e4e4ec]">
                        {c.rawVotes} raw votes (Raw #{c.rawRank})
                      </span>
                    </div>
                    <p className="text-xs text-[#8f8f9c]">
                      {c.lookTitle || c.role || 'Contestant'}
                    </p>
                  </div>
                </div>

                {/* Power Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() =>
                      patchContestant(
                        c.id,
                        { forcedWinner: !c.forcedWinner },
                        !c.forcedWinner ? `${c.name} pinned as Final Winner.` : `Removed winner pin from ${c.name}.`,
                      )
                    }
                    className={`cursor-pointer inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-xs font-bold transition-colors ${
                      c.forcedWinner
                        ? 'border-[#6dd901] bg-[#6dd901] text-[#09090b]'
                        : 'border-[#333340] bg-[#1a1a22] text-[#f5f5f0] hover:border-[#6dd901]'
                    }`}
                  >
                    <Crown size={14} weight={c.forcedWinner ? 'fill' : 'regular'} />
                    {c.forcedWinner ? 'Final Winner' : 'Make Winner'}
                  </button>

                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() =>
                      patchContestant(
                        c.id,
                        { blockedFromWinning: !c.blockedFromWinning },
                        !c.blockedFromWinning
                          ? `${c.name} blocked from winning regardless of votes.`
                          : `${c.name} is eligible to win again.`,
                      )
                    }
                    className={`cursor-pointer inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-xs font-bold transition-colors ${
                      c.blockedFromWinning
                        ? 'border-rose-500 bg-rose-600 text-white'
                        : 'border-[#333340] bg-[#1a1a22] text-[#e4e4ec] hover:border-rose-500/70'
                    }`}
                  >
                    <Prohibit size={14} weight="bold" />
                    {c.blockedFromWinning ? 'Cannot Win' : 'Block Winner'}
                  </button>

                  {c.blockedFromWinning && (
                    <select
                      aria-label={`Exclusion scope for ${c.name}`}
                      value={c.blockedBehavior || 'exclude_top1'}
                      onChange={(e) =>
                        patchContestant(c.id, { blockedBehavior: e.target.value }, 'Updated exclusion rule.')
                      }
                      className="rounded-[8px] border border-rose-500/45 bg-[#1f1317] px-2.5 py-1.5 text-xs text-rose-100"
                    >
                      <option value="exclude_top1">Never #1</option>
                      <option value="exclude_podium">Never Top 3</option>
                      <option value="push_bottom">Push to Bottom</option>
                    </select>
                  )}

                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() =>
                      patchContestant(
                        c.id,
                        { hideInResults: !c.hideInResults },
                        !c.hideInResults ? `Hidden ${c.name} from public results.` : `Shown ${c.name} in public results.`,
                      )
                    }
                    title={c.hideInResults ? 'Hidden from public results' : 'Hide from public results'}
                    className={`cursor-pointer inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1.5 text-xs font-semibold ${
                      c.hideInResults
                        ? 'border-amber-500/60 bg-amber-950/40 text-amber-200'
                        : 'border-[#333340] bg-[#1a1a22] text-[#a6a6b2] hover:text-[#f5f5f0]'
                    }`}
                  >
                    {c.hideInResults ? <EyeSlash size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>

              {/* Numeric Rank & Adjustment row */}
              <div className="flex flex-wrap items-center gap-4 pl-0 sm:pl-9 text-xs">
                <label className="flex items-center gap-2 text-[#a6a6b2]">
                  <span>Manual Rank</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    key={`${c.id}-rank-${c.manualRank ?? ''}`}
                    defaultValue={c.manualRank ?? ''}
                    placeholder="Auto"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      const nextVal = v === '' ? null : Math.max(1, Number(v));
                      if (nextVal !== (c.manualRank ?? null)) {
                        patchContestant(c.id, { manualRank: nextVal }, 'Updated manual rank.');
                      }
                    }}
                    className="w-16 rounded-[8px] border border-[#2f2f3b] bg-[#191920] px-2 py-1 font-mono-num text-xs text-[#f5f5f0]"
                  />
                </label>

                <label className="flex items-center gap-2 text-[#a6a6b2]">
                  <span>Vote Adjustment (+/-)</span>
                  <input
                    type="number"
                    key={`${c.id}-adj-${c.voteAdjustment || 0}`}
                    defaultValue={c.voteAdjustment || 0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                    onBlur={(e) => {
                      const nextVal = Math.round(Number(e.target.value) || 0);
                      if (nextVal !== (c.voteAdjustment || 0)) {
                        patchContestant(c.id, { voteAdjustment: nextVal }, 'Saved display vote adjustment.');
                      }
                    }}
                    className="w-20 rounded-[8px] border border-[#2f2f3b] bg-[#191920] px-2 py-1 font-mono-num text-xs text-[#f5f5f0]"
                  />
                </label>

                <span className="text-[#7e7e8d]">
                  Display total: <strong className="font-mono-num text-[#d4d4dc]">{c.adjustedVotes}</strong>
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Tiny helper legend */}
      <p className="flex items-center gap-2 text-xs text-[#8f8f9c]">
        <CheckCircle size={14} weight="fill" className="text-[#6dd901]" />
        Changes saved immediately. Remember to click <strong className="text-[#d4d4dc]">Approve &amp; Publish Results</strong> when ready for the crowd.
      </p>
    </div>
  );
}
