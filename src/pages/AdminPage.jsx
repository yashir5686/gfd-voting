import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowCounterClockwise,
  ArrowSquareOut,
  ChartBar,
  Crown,
  GearSix,
  ListChecks,
  Pause,
  Play,
  Plus,
  QrCode,
  ShieldCheck,
  SignOut,
  Stop,
  Users,
  CheckCircle,
  WarningCircle,
} from '@phosphor-icons/react';
import { adminRequest, formatMs } from '../lib/api.js';
import { useEventStream, useSyncedCountdown } from '../lib/useEventStream.js';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { AdminContestantsTab } from '../components/admin/AdminContestantsTab.jsx';
import { AdminResultsTab } from '../components/admin/AdminResultsTab.jsx';
import { AdminVotesTab } from '../components/admin/AdminVotesTab.jsx';
import { AdminQrTab, AdminSettingsTab } from '../components/admin/AdminQrAndSettings.jsx';

const TABS = [
  { id: 'overview', label: 'Timer & Live Tally', icon: ChartBar },
  { id: 'contestants', label: 'Contestants', icon: Users },
  { id: 'results', label: 'Results Control', icon: Crown },
  { id: 'votes', label: 'Votes & IPs', icon: ListChecks },
  { id: 'qr', label: 'QR Poster', icon: QrCode },
  { id: 'settings', label: 'Settings', icon: GearSix },
];

export function AdminPage({ onNavigate }) {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [dashboard, setDashboard] = useState(null);
  const [tab, setTab] = useState('overview');
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [toast, setToast] = useState(null); // { type, text }
  const [durationMin, setDurationMin] = useState(5);
  const [timerBusy, setTimerBusy] = useState(false);

  const [confirmCfg, setConfirmCfg] = useState(null);
  const [confirmInput, setConfirmInput] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);

  const notify = useCallback((type, text) => {
    setToast({ type, text, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadDashboard = useCallback(async () => {
    try {
      const data = await adminRequest('/api/admin/dashboard');
      setDashboard(data);
      setAuthenticated(true);
      if (data?.timer?.serverNow) {
        setServerOffsetMs(data.timer.serverNow - Date.now());
      }
      if (data?.timer?.durationSeconds) {
        setDurationMin(Math.max(1, Math.round(data.timer.durationSeconds / 60)));
      }
    } catch (err) {
      if (err.status === 401) {
        setAuthenticated(false);
        setDashboard(null);
      } else {
        notify('error', err.message);
      }
    } finally {
      setAuthChecked(true);
    }
  }, [notify]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Live refresh whenever votes, timer, or settings change
  useEventStream(
    useCallback(() => {
      if (authenticated) loadDashboard();
    }, [authenticated, loadDashboard]),
    authenticated,
    dashboard?.network?.isServerless ? 'poll' : 'sse',
  );

  // Also gently poll dashboard every 4s while voting is active so raw votes update live
  useEffect(() => {
    if (!authenticated || dashboard?.timer?.status !== 'running') return undefined;
    const id = setInterval(() => {
      loadDashboard();
    }, 4000);
    return () => clearInterval(id);
  }, [authenticated, dashboard?.timer?.status, loadDashboard]);

  const remainingMs = useSyncedCountdown(dashboard?.timer, serverOffsetMs);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError('');
    try {
      await adminRequest('/api/admin/login', { method: 'POST', body: { password } });
      setPassword('');
      await loadDashboard();
    } catch (err) {
      setLoginError(err.message || 'Sign in failed.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await adminRequest('/api/admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthenticated(false);
    setDashboard(null);
  };

  const handleTimerAction = async (action, extra = {}) => {
    setTimerBusy(true);
    try {
      const next = await adminRequest('/api/admin/timer', {
        method: 'POST',
        body: { action, ...extra },
      });
      setDashboard(next);
      if (next?.timer?.serverNow) setServerOffsetMs(next.timer.serverNow - Date.now());
      const msgMap = {
        start: 'Voting countdown started live for all attendees.',
        pause: 'Voting paused.',
        resume: 'Voting resumed.',
        extend: 'Timer adjusted.',
        end: 'Voting closed. Result window is now open (awaiting your approval).',
        reset: 'Timer reset to waiting state.',
        set_duration: 'Default duration saved.',
      };
      notify('success', msgMap[action] || 'Timer updated.');
    } catch (err) {
      notify('error', err.message);
    } finally {
      setTimerBusy(false);
    }
  };

  const openConfirm = (cfg) => {
    setConfirmInput('');
    setConfirmCfg(cfg);
  };

  const executeConfirm = async () => {
    if (!confirmCfg) return;
    setConfirmBusy(true);
    try {
      await confirmCfg.action();
      setConfirmCfg(null);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setConfirmBusy(false);
    }
  };

  // ---------- LOADING ----------
  if (!authChecked) {
    return (
      <div className="min-h-[100dvh] bg-[#09090b] flex items-center justify-center">
        <img src="/gfdlogo.png" alt="GFD" className="h-16 w-16 rounded-full object-contain" />
      </div>
    );
  }

  // ---------- LOGIN SCREEN ----------
  if (!authenticated) {
    return (
      <div className="min-h-[100dvh] bg-[#09090b] text-[#f5f5f0] flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm rounded-[16px] border border-[#2a2a33] bg-[#121217] p-6 sm:p-7 shadow-2xl">
          <div className="flex items-center gap-3.5">
            <img src="/gfdlogo.png" alt="GFD Logo" className="h-14 w-14 rounded-full object-contain shrink-0" />
            <div>
              <h1 className="font-display text-3xl font-black uppercase leading-none text-[#f5f5f0]">
                GFD Admin
              </h1>
              <p className="mt-1 text-xs text-[#a6a6b2]">Ghori Fashion Designer Control Room</p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-password" className="block text-xs font-semibold text-[#d4d4dc] mb-1.5">
                Admin Password
              </label>
              <input
                id="admin-password"
                type="password"
                autoFocus
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter organizer password"
                className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3.5 py-2.5 text-sm text-[#f5f5f0]"
              />
            </div>

            {loginError && (
              <div className="flex items-center gap-2 rounded-[8px] border border-rose-500/45 bg-rose-950/35 px-3 py-2 text-xs text-rose-200">
                <WarningCircle size={15} weight="fill" className="shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full cursor-pointer rounded-[10px] bg-[#6dd901] py-2.5 text-sm font-bold text-[#09090b] hover:bg-[#7ef00f] disabled:opacity-50"
            >
              {loggingIn ? 'Signing in...' : 'Open Admin Panel'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-5 block w-full text-center text-xs text-[#a6a6b2] hover:text-[#f5f5f0]"
          >
            Back to public voting page
          </button>
        </div>
      </div>
    );
  }

  // ---------- AUTHENTICATED DASHBOARD ----------
  const timer = dashboard?.timer;
  const stats = dashboard?.stats || {};
  const rawRanked = dashboard?.rawRanked || [];
  const maxRawVotes = Math.max(1, ...rawRanked.map((c) => c.rawVotes || 0));

  return (
    <div className="min-h-[100dvh] bg-[#09090b] text-[#f5f5f0] pb-16">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#24242d] bg-[#0c0c10]/95 backdrop-blur-md no-print">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <img src="/gfdlogo.png" alt="GFD" className="h-9 w-9 rounded-full object-contain shrink-0" />
            <div className="min-w-0">
              <div className="font-display text-xl font-black uppercase leading-none tracking-tight text-[#f5f5f0] truncate">
                GFD Control Studio
              </div>
              <div className="mt-0.5 text-[11px] text-[#a6a6b2] truncate hidden sm:block">
                {dashboard.event?.title}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-2 rounded-[8px] border border-[#2d2d38] bg-[#15151c] px-2.5 py-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  timer?.status === 'running'
                    ? 'bg-[#6dd901] live-dot'
                    : timer?.status === 'paused'
                      ? 'bg-amber-400'
                      : 'bg-[#737380]'
                }`}
              />
              <span className="font-mono-num text-xs font-bold text-[#f5f5f0]">
                {formatMs(remainingMs)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="hidden sm:inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#2f2f3b] bg-[#17171f] px-3 py-1.5 text-xs font-semibold text-[#d4d4dc] hover:border-[#6dd901] hover:text-[#f5f5f0]"
            >
              <ArrowSquareOut size={14} weight="bold" />
              <span>Public View</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="cursor-pointer flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#2f2f3b] bg-[#17171f] text-[#a6a6b2] hover:border-rose-500/70 hover:text-rose-200"
            >
              <SignOut size={15} weight="bold" />
            </button>
          </div>
        </div>

        {/* Tab Nav */}
        <div className="mx-auto max-w-6xl overflow-x-auto px-4 sm:px-6">
          <nav className="flex gap-1 border-t border-[#1b1b22] py-1.5">
            {TABS.map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`cursor-pointer flex shrink-0 items-center gap-1.5 rounded-[8px] px-3 py-2 text-xs font-bold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#6dd901] text-[#09090b]'
                      : 'text-[#b4b4c0] hover:bg-[#1a1a22] hover:text-[#f5f5f0]'
                  }`}
                >
                  <Icon size={15} weight={active ? 'fill' : 'bold'} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        {/* Default Password Warning */}
        {dashboard.usingDefaultPassword && tab === 'overview' && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-amber-500/45 bg-amber-950/30 px-4 py-2.5 text-xs text-amber-100 no-print">
            <span>Starter password is active. Update it in Settings before starting your live event.</span>
            <button
              type="button"
              onClick={() => setTab('settings')}
              className="cursor-pointer font-bold underline underline-offset-4 hover:text-white"
            >
              Change Password
            </button>
          </div>
        )}

        {/* Toast Notification */}
        {toast && (
          <div
            role="status"
            className={`fixed bottom-5 right-5 z-50 rise-in flex max-w-sm items-center gap-2 rounded-[12px] border px-4 py-3 text-xs font-semibold shadow-2xl no-print ${
              toast.type === 'error'
                ? 'border-rose-500/60 bg-[#231016] text-rose-100'
                : toast.type === 'info'
                  ? 'border-[#3a3a48] bg-[#1a1a22] text-[#f5f5f0]'
                  : 'border-[#6dd901]/60 bg-[#141d0e] text-[#dff7c8]'
            }`}
          >
            {toast.type === 'error' ? (
              <WarningCircle size={17} weight="fill" className="shrink-0 text-rose-400" />
            ) : (
              <CheckCircle size={17} weight="fill" className="shrink-0 text-[#6dd901]" />
            )}
            <span>{toast.text}</span>
          </div>
        )}

        {/* TAB 1: OVERVIEW & TIMER */}
        {tab === 'overview' && (
          <div className="space-y-6">
            {/* Timer Stage Card */}
            <section className="rounded-[14px] border border-[#2a2a33] bg-[#121217] p-5 sm:p-6">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        timer?.status === 'running'
                          ? 'bg-[#6dd901] live-dot'
                          : timer?.status === 'paused'
                            ? 'bg-amber-400'
                            : timer?.status === 'ended'
                              ? 'bg-rose-400'
                              : 'bg-[#737380]'
                      }`}
                    />
                    <span className="text-xs font-bold uppercase tracking-[0.12em] text-[#c7c7d1]">
                      {timer?.status === 'waiting' && 'Ready to Start'}
                      {timer?.status === 'running' && 'Voting Live Now'}
                      {timer?.status === 'paused' && 'Voting Paused'}
                      {timer?.status === 'ended' && 'Voting Closed · Results Window Open'}
                    </span>
                  </div>

                  <div className="mt-2 font-mono-num text-6xl font-bold leading-none tracking-tight text-[#f5f5f0] sm:text-7xl">
                    {formatMs(remainingMs)}
                  </div>

                  <p className="mt-2 text-xs text-[#a6a6b2]">
                    {timer?.status === 'ended' && !dashboard.settings?.resultsApproved
                      ? 'Public site shows "Awaiting organizer approval". Review Results Control and click Approve.'
                      : timer?.status === 'ended' && dashboard.settings?.resultsApproved
                        ? 'Approved results are currently visible on the public website.'
                        : 'When this reaches 00:00, voting locks automatically and the result window opens.'}
                  </p>
                </div>

                {/* Controls */}
                <div className="flex flex-col gap-3 sm:items-end">
                  <div className="flex flex-wrap gap-2">
                    {(timer?.status === 'waiting' || timer?.status === 'ended') && (
                      <button
                        type="button"
                        disabled={timerBusy}
                        onClick={() => handleTimerAction('start', { durationSeconds: Math.max(1, Number(durationMin) || 5) * 60 })}
                        className="cursor-pointer inline-flex items-center gap-2 rounded-[10px] bg-[#6dd901] px-5 py-3 text-sm font-bold text-[#09090b] hover:bg-[#7ef00f] disabled:opacity-50"
                      >
                        <Play size={17} weight="fill" />
                        Start {durationMin}:00 Voting
                      </button>
                    )}

                    {timer?.status === 'running' && (
                      <button
                        type="button"
                        disabled={timerBusy}
                        onClick={() => handleTimerAction('pause')}
                        className="cursor-pointer inline-flex items-center gap-2 rounded-[10px] border border-amber-500/50 bg-amber-950/35 px-4 py-2.5 text-sm font-bold text-amber-200 hover:bg-amber-900/45"
                      >
                        <Pause size={16} weight="fill" />
                        Pause
                      </button>
                    )}

                    {timer?.status === 'paused' && (
                      <button
                        type="button"
                        disabled={timerBusy}
                        onClick={() => handleTimerAction('resume')}
                        className="cursor-pointer inline-flex items-center gap-2 rounded-[10px] bg-[#6dd901] px-4 py-2.5 text-sm font-bold text-[#09090b] hover:bg-[#7ef00f]"
                      >
                        <Play size={16} weight="fill" />
                        Resume
                      </button>
                    )}

                    {(timer?.status === 'running' || timer?.status === 'paused') && (
                      <>
                        <button
                          type="button"
                          disabled={timerBusy}
                          onClick={() => handleTimerAction('extend', { seconds: 60 })}
                          className="cursor-pointer inline-flex items-center gap-1 rounded-[10px] border border-[#333340] bg-[#1a1a22] px-3.5 py-2.5 text-xs font-bold text-[#f5f5f0] hover:border-[#6dd901]"
                        >
                          <Plus size={14} weight="bold" /> 1 Min
                        </button>
                        <button
                          type="button"
                          disabled={timerBusy}
                          onClick={() =>
                            openConfirm({
                              title: 'End Voting Now?',
                              description: 'Closes voting immediately for everyone and opens the result window (still hidden until you approve).',
                              confirmLabel: 'End Voting',
                              variant: 'danger',
                              action: async () => handleTimerAction('end'),
                            })
                          }
                          className="cursor-pointer inline-flex items-center gap-1.5 rounded-[10px] border border-rose-500/50 bg-rose-950/40 px-3.5 py-2.5 text-xs font-bold text-rose-200 hover:bg-rose-900/50"
                        >
                          <Stop size={14} weight="fill" /> End Now
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      disabled={timerBusy}
                      onClick={() => handleTimerAction('reset', { durationSeconds: Math.max(1, Number(durationMin) || 5) * 60 })}
                      className="cursor-pointer inline-flex items-center gap-1.5 rounded-[10px] border border-[#333340] bg-[#18181f] px-3.5 py-2.5 text-xs font-semibold text-[#c7c7d1] hover:text-[#f5f5f0]"
                    >
                      <ArrowCounterClockwise size={14} weight="bold" /> Reset
                    </button>
                  </div>

                  {/* Duration picker */}
                  <div className="flex items-center gap-2 text-xs text-[#a6a6b2]">
                    <span>Round duration (minutes):</span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={durationMin}
                      onChange={(e) => setDurationMin(Math.max(1, Math.min(60, Number(e.target.value) || 5)))}
                      className="w-16 rounded-[8px] border border-[#2f2f3b] bg-[#191920] px-2 py-1 font-mono-num text-xs text-[#f5f5f0]"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Key Metrics Strip */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Total Ballots', value: stats.totalBallots ?? 0, accent: 'text-[#6dd901]' },
                { label: 'Total Votes Cast', value: stats.totalVotesCast ?? 0, accent: 'text-[#f5f5f0]' },
                { label: 'Unique IPs', value: stats.uniqueIps ?? 0, accent: 'text-[#f5f5f0]' },
                { label: 'Blocked Duplicates', value: stats.blockedAttempts ?? 0, accent: stats.blockedAttempts > 0 ? 'text-rose-400' : 'text-[#a6a6b2]' },
              ].map((m) => (
                <div key={m.label} className="rounded-[12px] border border-[#26262f] bg-[#121217] p-4">
                  <div className="text-xs font-medium text-[#a6a6b2]">{m.label}</div>
                  <div className={`mt-1.5 font-mono-num text-3xl font-bold leading-none ${m.accent}`}>
                    {m.value}
                  </div>
                </div>
              ))}
            </section>

            {/* Accurate Live Raw Tally */}
            <section className="grid gap-6 lg:grid-cols-12">
              <div className="rounded-[14px] border border-[#2a2a33] bg-[#121217] p-5 lg:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#23232c]">
                  <div>
                    <h2 className="font-display text-2xl font-extrabold uppercase text-[#f5f5f0]">
                      Accurate Raw Votes
                    </h2>
                    <p className="text-xs text-[#a6a6b2]">
                      Immutable tally computed directly from submitted ballots. Never modified by ranking overrides.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('results')}
                    className="cursor-pointer rounded-[8px] border border-[#343440] bg-[#1a1a22] px-3 py-1.5 text-xs font-bold text-[#6dd901] hover:border-[#6dd901]"
                  >
                    Open Results Control
                  </button>
                </div>

                <div className="mt-4 space-y-3.5">
                  {rawRanked.length === 0 ? (
                    <p className="py-8 text-center text-sm text-[#8f8f9c]">No contestants added yet.</p>
                  ) : (
                    rawRanked.map((c) => {
                      const pct = stats.totalVotesCast > 0 ? Math.round((c.rawVotes / maxRawVotes) * 100) : 0;
                      return (
                        <div key={c.id} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono-num w-6 shrink-0 text-xs font-bold text-[#8f8f9c]">
                                #{c.rawRank}
                              </span>
                              <span className="truncate font-bold text-[#f5f5f0]">{c.name}</span>
                              {c.forcedWinner && (
                                <span className="rounded-full bg-[#6dd901] px-2 py-0.5 text-[10px] font-extrabold text-[#09090b]">
                                  Pinned Winner
                                </span>
                              )}
                              {c.blockedFromWinning && (
                                <span className="rounded-full border border-rose-500/40 bg-rose-950/40 px-2 py-0.5 text-[10px] font-semibold text-rose-200">
                                  Cannot Win
                                </span>
                              )}
                            </div>
                            <span className="font-mono-num shrink-0 text-xs font-bold text-[#f5f5f0]">
                              {c.rawVotes} <span className="text-[#8f8f9c] font-normal">({c.rawPercentOfBallots}%)</span>
                            </span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#1e1e26]">
                            <div
                              className="h-full rounded-full bg-[#6dd901] transition-[width] duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Quick Actions & Status */}
              <div className="space-y-4 lg:col-span-4">
                <div className="rounded-[14px] border border-[#2a2a33] bg-[#121217] p-5 space-y-3">
                  <h3 className="font-display text-xl font-extrabold uppercase text-[#f5f5f0]">
                    Approval Gate
                  </h3>
                  <div className="flex items-center gap-2 text-xs">
                    <ShieldCheck
                      size={18}
                      weight="fill"
                      className={dashboard.settings?.resultsApproved ? 'text-[#6dd901]' : 'text-amber-400'}
                    />
                    <span className="text-[#d4d4dc]">
                      {dashboard.settings?.resultsApproved
                        ? 'Approved & visible publicly'
                        : 'Hidden until you approve'}
                    </span>
                  </div>
                  <p className="text-xs text-[#a6a6b2]">
                    Current projected winner:{' '}
                    <strong className="text-[#f5f5f0]">
                      {dashboard.publishedPreview?.winner?.name || 'None'}
                    </strong>
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('results')}
                    className="w-full cursor-pointer rounded-[10px] bg-[#6dd901] py-2.5 text-xs font-bold text-[#09090b] hover:bg-[#7ef00f]"
                  >
                    Review &amp; Approve Results
                  </button>
                </div>

                <div className="rounded-[14px] border border-[#2a2a33] bg-[#121217] p-5">
                  <h3 className="font-display text-xl font-extrabold uppercase text-[#f5f5f0] mb-2.5">
                    Recent Activity
                  </h3>
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1 text-xs">
                    {(dashboard.auditLog || []).length === 0 ? (
                      <p className="text-[#8f8f9c]">No actions logged yet.</p>
                    ) : (
                      dashboard.auditLog.slice(0, 12).map((log) => (
                        <div key={log.id} className="border-t border-[#1e1e26] pt-2 first:border-t-0 first:pt-0">
                          <div className="flex justify-between gap-2 text-[#e4e4ec] font-medium">
                            <span>{log.detail || log.action}</span>
                          </div>
                          <div className="text-[10px] text-[#8f8f9c] font-mono-num">
                            {new Date(log.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {tab === 'contestants' && (
          <AdminContestantsTab
            dashboard={dashboard}
            onUpdate={setDashboard}
            notify={notify}
            onOpenConfirm={openConfirm}
          />
        )}

        {tab === 'results' && (
          <AdminResultsTab
            dashboard={dashboard}
            onUpdate={setDashboard}
            notify={notify}
            onOpenConfirm={openConfirm}
          />
        )}

        {tab === 'votes' && (
          <AdminVotesTab
            dashboard={dashboard}
            onUpdate={setDashboard}
            notify={notify}
            onOpenConfirm={openConfirm}
          />
        )}

        {tab === 'qr' && <AdminQrTab dashboard={dashboard} notify={notify} />}

        {tab === 'settings' && (
          <AdminSettingsTab dashboard={dashboard} onUpdate={setDashboard} notify={notify} />
        )}
      </main>

      {/* Shared Confirm Modal */}
      <ConfirmDialog
        open={Boolean(confirmCfg)}
        title={confirmCfg?.title || ''}
        description={confirmCfg?.description || ''}
        confirmLabel={confirmCfg?.confirmLabel || 'Confirm'}
        confirmVariant={confirmCfg?.variant || 'primary'}
        confirmDisabled={Boolean(confirmCfg?.requireText && confirmInput.trim() !== confirmCfg.requireText)}
        busy={confirmBusy}
        onConfirm={executeConfirm}
        onClose={() => setConfirmCfg(null)}
      >
        {confirmCfg?.requireText && (
          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1.5">
              Type <span className="font-mono-num text-rose-400">{confirmCfg.requireText}</span> to confirm
            </label>
            <input
              type="text"
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value)}
              placeholder={confirmCfg.requireText}
              className="w-full rounded-[10px] border border-[#3a3a48] bg-[#191920] px-3 py-2 font-mono-num text-sm text-[#f5f5f0]"
            />
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
