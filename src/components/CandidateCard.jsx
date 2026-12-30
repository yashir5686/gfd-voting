import React from 'react';
import { Check, Plus, Lock } from '@phosphor-icons/react';
import { initialsOf } from '../lib/api.js';

export function CandidateCard({
  contestant,
  selected,
  selectionIndex,
  votingOpen,
  disabledByLimit,
  lockedAsVotedChoice,
  onToggle,
}) {
  const canInteract = votingOpen && (selected || !disabledByLimit);
  const accent = contestant.accentHex || '#6dd901';

  return (
    <button
      type="button"
      onClick={() => onToggle(contestant.id)}
      disabled={!votingOpen && !lockedAsVotedChoice}
      aria-pressed={Boolean(selected)}
      className={[
        'group relative flex flex-col overflow-hidden rounded-[14px] border text-left transition-all duration-200',
        selected
          ? 'border-[#6dd901] bg-[#161a12] shadow-[0_12px_32px_rgba(109,217,1,0.14)]'
          : lockedAsVotedChoice
            ? 'border-[#6dd901]/65 bg-[#151813]'
            : 'border-[#26262f] bg-[#141419]',
        canInteract ? 'cursor-pointer hover:border-[#6dd901]/70 active:scale-[0.985]' : '',
        votingOpen && disabledByLimit && !selected ? 'cursor-not-allowed opacity-55' : '',
        !votingOpen && !lockedAsVotedChoice ? 'cursor-default' : '',
      ].join(' ')}
    >
      {/* Portrait / Editorial Number Frame */}
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#101014]">
        {contestant.photoUrl ? (
          <img
            src={contestant.photoUrl}
            alt={contestant.name}
            loading="lazy"
            className="h-full w-full object-cover object-top transition-transform duration-500 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <div className="relative flex h-full w-full flex-col justify-between p-3.5 sm:p-4">
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `radial-gradient(circle at 85% 15%, ${accent}24 0%, transparent 55%), linear-gradient(165deg, #1b1b22 0%, #0e0e12 100%)`,
              }}
            />
            <div className="relative z-10 flex items-start justify-between">
              <span className="font-mono-num text-[11px] font-bold tracking-[0.12em] text-[#a6a6b2]">
                LOOK
              </span>
            </div>
            <div className="relative z-10 flex flex-1 items-center justify-center">
              <span className="font-display text-6xl font-black leading-none tracking-tight text-[#f5f5f0]/14 sm:text-7xl">
                {initialsOf(contestant.name)}
              </span>
            </div>
            <div className="relative z-10 stitch-divider pt-2">
              <span className="font-display text-4xl font-extrabold leading-none text-[#f5f5f0] sm:text-5xl">
                #{contestant.number}
              </span>
            </div>
          </div>
        )}

        {/* Scrim for photo overlay badges */}
        {contestant.photoUrl && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#09090b]/90 via-[#09090b]/30 to-transparent" />
        )}

        {/* Number badge over photo */}
        {contestant.photoUrl && (
          <span className="absolute left-2.5 top-2.5 rounded-[8px] border border-white/15 bg-[#09090b]/80 px-2 py-0.5 font-mono-num text-xs font-bold text-[#f5f5f0] backdrop-blur-sm">
            #{contestant.number}
          </span>
        )}

        {/* Selection status pill */}
        {selected && (
          <span className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded-full bg-[#6dd901] px-2.5 py-1 text-[11px] font-bold text-[#09090b] shadow-sm">
            <Check size={13} weight="bold" />
            Vote {selectionIndex + 1}
          </span>
        )}

        {lockedAsVotedChoice && !selected && (
          <span className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded-full bg-[#6dd901] px-2.5 py-1 text-[11px] font-bold text-[#09090b]">
            <Check size={12} weight="bold" />
            Voted
          </span>
        )}

        {votingOpen && !selected && !disabledByLimit && (
          <span className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full border border-white/25 bg-[#09090b]/70 text-[#f5f5f0] transition-colors group-hover:border-[#6dd901] group-hover:bg-[#6dd901] group-hover:text-[#09090b]">
            <Plus size={14} weight="bold" />
          </span>
        )}

        {!votingOpen && !lockedAsVotedChoice && (
          <span className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-[#09090b]/65 text-[#a6a6b2]">
            <Lock size={12} weight="bold" />
          </span>
        )}
      </div>

      {/* Info Footer */}
      <div className="flex flex-1 flex-col justify-between gap-2 p-3 sm:p-4">
        <div>
          <h3 className="text-[15px] font-bold leading-snug text-[#f5f5f0] sm:text-base line-clamp-1">
            {contestant.name}
          </h3>
          {(contestant.lookTitle || contestant.role) && (
            <p className="mt-0.5 text-xs text-[#a6a6b2] line-clamp-1">
              {contestant.lookTitle || contestant.role}
            </p>
          )}
        </div>

        <div className="mt-1 flex items-center justify-between border-t border-[#24242d] pt-2.5">
          <span className="text-[11px] font-medium text-[#9b9ba8] line-clamp-1">
            {contestant.lookTitle && contestant.role ? contestant.role : `Candidate #${contestant.number}`}
          </span>
          {votingOpen ? (
            <span
              className={`shrink-0 text-xs font-bold ${
                selected ? 'text-[#6dd901]' : disabledByLimit ? 'text-[#8c8c99]' : 'text-[#f5f5f0] group-hover:text-[#6dd901]'
              }`}
            >
              {selected ? 'Selected' : disabledByLimit ? 'Max 3' : 'Select'}
            </span>
          ) : lockedAsVotedChoice ? (
            <span className="shrink-0 text-xs font-bold text-[#6dd901]">Recorded</span>
          ) : (
            <span className="shrink-0 text-[11px] font-medium text-[#9b9ba8]">Preview</span>
          )}
        </div>
      </div>
    </button>
  );
}
