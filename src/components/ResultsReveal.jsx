import React from 'react';
import { Crown, Medal, Trophy } from '@phosphor-icons/react';
import { initialsOf } from '../lib/api.js';

function Avatar({ person, size = 'md' }) {
  const dims = size === 'hero' ? 'h-44 w-36 sm:h-60 sm:w-48' : size === 'podium' ? 'h-24 w-20 sm:h-28 sm:w-24' : 'h-12 w-10';
  if (person.photoUrl) {
    return (
      <img
        src={person.photoUrl}
        alt={person.name}
        className={`${dims} shrink-0 rounded-[12px] object-cover object-top border border-white/10`}
      />
    );
  }
  return (
    <div
      className={`${dims} shrink-0 rounded-[12px] border border-[#2e2e39] bg-gradient-to-br from-[#1f1f28] to-[#101014] flex flex-col items-center justify-center`}
    >
      <span className={`font-display font-black text-[#f5f5f0]/80 ${size === 'hero' ? 'text-6xl' : size === 'podium' ? 'text-3xl' : 'text-xl'}`}>
        {initialsOf(person.name)}
      </span>
      <span className="font-mono-num text-[10px] font-bold text-[#a6a6b2]">#{person.number}</span>
    </div>
  );
}

export function ResultsReveal({ results, event }) {
  const winner = results?.winner || null;
  const standings = results?.standings || [];
  const showCounts = Boolean(results?.showVoteCounts);
  const runnersUp = standings.filter((s) => !s.isWinner);
  const maxVotes = Math.max(1, ...standings.map((s) => Number(s.voteCount) || 0));

  return (
    <section className="rise-in space-y-8">
      {/* Winner Spotlight */}
      {winner && (
        <div className="relative overflow-hidden rounded-[14px] border border-[#6dd901]/55 bg-[#11150e] p-5 sm:p-8">
          <div
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full opacity-20 blur-3xl"
            style={{ backgroundColor: '#6dd901' }}
          />
          <div
            className="pointer-events-none absolute -bottom-24 -left-20 h-60 w-60 rounded-full opacity-15 blur-3xl"
            style={{ backgroundColor: '#b601f9' }}
          />

          <div className="relative z-10 flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:gap-8">
            <Avatar person={winner} size="hero" />

            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#6dd901] px-3 py-1 text-xs font-extrabold uppercase tracking-[0.12em] text-[#09090b]">
                <Crown size={14} weight="fill" />
                Official Winner
              </div>

              <h2 className="mt-3 font-display text-5xl font-black uppercase leading-[0.94] tracking-tight text-[#f5f5f0] sm:text-7xl">
                {winner.name}
              </h2>

              <p className="mt-2 text-sm text-[#c7d1bd] sm:text-base">
                Look #{winner.number}
                {winner.lookTitle ? ` · ${winner.lookTitle}` : ''}
                {winner.role ? ` · ${winner.role}` : ''}
              </p>

              {showCounts && typeof winner.voteCount === 'number' && (
                <div className="mt-4 inline-flex items-baseline gap-2 rounded-[10px] border border-[#6dd901]/35 bg-[#0c100a] px-3.5 py-2">
                  <span className="font-mono-num text-2xl font-bold text-[#6dd901]">{winner.voteCount}</span>
                  <span className="text-xs font-medium text-[#c7d1bd]">
                    {winner.voteCount === 1 ? 'vote' : 'votes'}
                  </span>
                </div>
              )}

              {results.message && (
                <p className="mt-4 max-w-[60ch] text-sm leading-relaxed text-[#b9c0b2] stitch-divider-lime pt-3">
                  {results.message}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Official Standings */}
      {runnersUp.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-2xl font-extrabold uppercase tracking-tight text-[#f5f5f0] sm:text-3xl">
              Official Standings
            </h3>
            <span className="text-xs text-[#a6a6b2]">Approved by {event.shortName || 'GFD'}</span>
          </div>

          <div className="overflow-hidden rounded-[14px] border border-[#2a2a33] bg-[#121216] divide-y divide-[#23232b]">
            {runnersUp.map((entry) => {
              const isTop3 = entry.publishedRank <= 3;
              const pct = showCounts ? Math.round(((Number(entry.voteCount) || 0) / maxVotes) * 100) : 0;

              return (
                <div
                  key={entry.id}
                  className={`flex items-center gap-3.5 p-3.5 sm:gap-4 sm:p-4 ${
                    isTop3 ? 'bg-[#16161d]' : ''
                  }`}
                >
                  <div className="flex w-10 shrink-0 flex-col items-center justify-center">
                    {entry.publishedRank === 2 ? (
                      <Medal size={20} weight="fill" className="text-[#e4e4ec]" />
                    ) : entry.publishedRank === 3 ? (
                      <Trophy size={18} weight="fill" className="text-amber-400" />
                    ) : null}
                    <span className="font-mono-num text-sm font-bold text-[#f5f5f0]">
                      #{entry.publishedRank}
                    </span>
                  </div>

                  <Avatar person={entry} size="sm" />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-bold text-[#f5f5f0] sm:text-base">{entry.name}</span>
                      <span className="font-mono-num text-[11px] font-medium text-[#8f8f9c]">
                        #{entry.number}
                      </span>
                      {entry.publishedRank === 2 && (
                        <span className="rounded-full border border-white/15 bg-white/8 px-2 py-0.5 text-[10px] font-semibold text-[#e4e4ec]">
                          1st Runner-Up
                        </span>
                      )}
                      {entry.publishedRank === 3 && (
                        <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                          2nd Runner-Up
                        </span>
                      )}
                    </div>
                    {(entry.lookTitle || entry.role) && (
                      <p className="text-xs text-[#a6a6b2] truncate">
                        {entry.lookTitle || entry.role}
                      </p>
                    )}

                    {showCounts && typeof entry.voteCount === 'number' && (
                      <div className="mt-2 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-[#24242d]">
                        <div
                          className="h-full rounded-full bg-[#6dd901]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  {showCounts && typeof entry.voteCount === 'number' && (
                    <div className="shrink-0 text-right">
                      <div className="font-mono-num text-lg font-bold text-[#f5f5f0] leading-none">
                        {entry.voteCount}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#8f8f9c]">votes</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!winner && standings.length === 0 && (
        <div className="rounded-[14px] border border-[#2a2a33] bg-[#121216] p-8 text-center">
          <h3 className="font-display text-3xl font-bold uppercase text-[#f5f5f0]">Results Published</h3>
          <p className="mt-2 text-sm text-[#a6a6b2]">
            {results?.message || 'Thank you for participating in the farewell fashion show.'}
          </p>
        </div>
      )}
    </section>
  );
}
