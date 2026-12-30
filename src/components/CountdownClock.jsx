import React from 'react';
import { Clock, PauseCircle, CheckCircle, Lock } from '@phosphor-icons/react';
import { formatMs } from '../lib/api.js';

export function CountdownClock({ timer, remainingMs, compact = false }) {
  const status = timer?.status || 'waiting';
  const totalMs = Math.max(1000, (timer?.durationSeconds || 300) * 1000);
  const progress =
    status === 'ended' ? 0 : status === 'waiting' ? 100 : Math.min(100, Math.max(0, (remainingMs / totalMs) * 100));
  const isUrgent = status === 'running' && remainingMs <= 60_000;

  const statusMeta = {
    waiting: {
      label: 'Voting starts soon',
      icon: Clock,
      dotClass: 'bg-amber-400',
      textClass: 'text-amber-300',
      barClass: 'bg-amber-400/70',
    },
    running: {
      label: isUrgent ? 'Final minute' : 'Voting live',
      icon: Clock,
      dotClass: isUrgent ? 'bg-rose-500 live-dot' : 'bg-[#6dd901] live-dot',
      textClass: isUrgent ? 'text-rose-400' : 'text-[#6dd901]',
      barClass: isUrgent ? 'bg-rose-500' : 'bg-[#6dd901]',
    },
    paused: {
      label: 'Voting paused',
      icon: PauseCircle,
      dotClass: 'bg-amber-400',
      textClass: 'text-amber-300',
      barClass: 'bg-amber-400',
    },
    ended: {
      label: 'Voting closed',
      icon: Lock,
      dotClass: 'bg-[#a6a6b2]',
      textClass: 'text-[#d4d4dc]',
      barClass: 'bg-[#3b3b47]',
    },
  };

  const meta = statusMeta[status] || statusMeta.waiting;

  if (compact) {
    return (
      <div
        className={`flex items-center gap-2.5 rounded-[10px] border px-3 py-1.5 ${
          isUrgent ? 'border-rose-500/50 bg-rose-950/35 timer-urgent' : 'border-[#2a2a33] bg-[#111115]/90'
        }`}
      >
        <span className={`h-2 w-2 rounded-full shrink-0 ${meta.dotClass}`} />
        <span className={`text-xs font-medium whitespace-nowrap ${meta.textClass}`}>{meta.label}</span>
        <span className="h-3.5 w-px bg-[#2a2a33]" />
        <span className="font-mono-num text-sm font-bold tracking-tight text-[#f5f5f0]">
          {formatMs(remainingMs)}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`rounded-[14px] border bg-[#111115]/92 p-4 backdrop-blur-sm sm:p-5 ${
        isUrgent ? 'border-rose-500/60 timer-urgent' : 'border-[#2a2a33]'
      }`}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full shrink-0 ${meta.dotClass}`} />
            <span className={`text-xs font-semibold uppercase tracking-[0.14em] ${meta.textClass}`}>
              {meta.label}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#a6a6b2]">
            {status === 'waiting' && 'The host will open the 5-minute voting window shortly.'}
            {status === 'running' && (isUrgent ? 'Submit your ballot before the clock hits 00:00.' : 'Ballot locks automatically when the timer reaches 00:00.')}
            {status === 'paused' && 'Hold on. The countdown is paused by the organizer.'}
            {status === 'ended' && 'Time is up. No further votes can be submitted.'}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <div
            className={`font-mono-num text-3xl font-bold leading-none tracking-tight sm:text-4xl ${
              isUrgent ? 'text-rose-400' : status === 'ended' ? 'text-[#8e8e9b]' : 'text-[#f5f5f0]'
            }`}
          >
            {formatMs(remainingMs)}
          </div>
          <div className="mt-1 text-[11px] font-medium text-[#9b9ba8] flex items-center justify-end gap-1">
            {status === 'ended' ? (
              <>
                <CheckCircle size={12} weight="fill" /> Ended
              </>
            ) : (
              'Time left'
            )}
          </div>
        </div>
      </div>

      <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-[#22222b]">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ease-linear ${meta.barClass}`}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}
