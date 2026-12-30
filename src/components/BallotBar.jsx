import React from 'react';
import { ArrowRight, X } from '@phosphor-icons/react';

export function BallotBar({ selectedContestants, minVotes, maxVotes, onRemove, onSubmitClick, submitting }) {
  const count = selectedContestants.length;
  const ready = count >= minVotes && count <= maxVotes;
  const needed = Math.max(0, minVotes - count);
  const slots = Array.from({ length: maxVotes }, (_, i) => selectedContestants[i] || null);

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#2a2a33] bg-[#0d0d11]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md shadow-[0_-12px_40px_rgba(0,0,0,0.65)]">
      <div className="mx-auto flex max-w-5xl flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6 sm:py-3.5">
        {/* Slots */}
        <div className="flex items-center gap-2 overflow-x-auto">
          {slots.map((c, idx) =>
            c ? (
              <button
                key={c.id}
                type="button"
                onClick={() => onRemove(c.id)}
                title={`Remove ${c.name}`}
                className="flex shrink-0 items-center gap-1.5 rounded-[10px] border border-[#6dd901]/65 bg-[#171d11] px-2.5 py-1.5 text-left text-xs font-semibold text-[#f5f5f0] transition-colors hover:border-[#6dd901] hover:bg-[#1f2916]"
              >
                <span className="font-mono-num text-[11px] font-bold text-[#6dd901]">#{c.number}</span>
                <span className="max-w-[92px] truncate">{c.name.split(' ')[0]}</span>
                <X size={12} weight="bold" className="text-[#a6a6b2]" />
              </button>
            ) : (
              <div
                key={`empty-${idx}`}
                className={`flex shrink-0 items-center gap-1.5 rounded-[10px] border border-dashed px-2.5 py-1.5 text-xs ${
                  idx < minVotes
                    ? 'border-[#525261] text-[#b4b4c0]'
                    : 'border-[#33333e] text-[#7f7f8e]'
                }`}
              >
                <span className="font-mono-num text-[11px] font-bold">{idx + 1}</span>
                <span className="hidden sm:inline">{idx < minVotes ? 'Required' : 'Optional'}</span>
              </div>
            ),
          )}
        </div>

        {/* Status + Submit CTA */}
        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <div className="text-xs leading-tight sm:text-right">
            <div className={`font-semibold ${ready ? 'text-[#6dd901]' : 'text-[#f5f5f0]'}`}>
              {count} of {maxVotes} selected
            </div>
            <div className="text-[11px] text-[#a6a6b2]">
              {needed > 0
                ? `Pick ${needed} more to unlock submit`
                : count < maxVotes
                  ? 'Ready, or pick 1 more'
                  : 'Full ballot ready'}
            </div>
          </div>

          <button
            type="button"
            disabled={!ready || submitting}
            onClick={onSubmitClick}
            className={[
              'flex shrink-0 items-center justify-center gap-2 rounded-[10px] px-4 py-2.5 text-sm font-bold whitespace-nowrap transition-all',
              ready && !submitting
                ? 'cursor-pointer bg-[#6dd901] text-[#09090b] hover:bg-[#7ef00f] active:scale-[0.98]'
                : 'cursor-not-allowed bg-[#23232c] text-[#737380]',
            ].join(' ')}
          >
            <span>{submitting ? 'Submitting...' : 'Submit Vote'}</span>
            <ArrowRight size={16} weight="bold" />
          </button>
        </div>
      </div>
    </div>
  );
}
