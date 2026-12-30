import React, { useMemo, useState } from 'react';
import {
  DownloadSimple,
  MagnifyingGlass,
  ShieldWarning,
  Trash,
  WarningOctagon,
} from '@phosphor-icons/react';
import { adminRequest } from '../../lib/api.js';

export function AdminVotesTab({ dashboard, onUpdate, notify, onOpenConfirm }) {
  const [subTab, setSubTab] = useState('ballots');
  const [query, setQuery] = useState('');
  const [maskIps, setMaskIps] = useState(false);

  const ballots = dashboard.ballots || [];
  const blocked = dashboard.blockedAttempts || [];

  const formatIp = (ip) => {
    if (!maskIps || !ip) return ip;
    const parts = ip.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.•.•`;
    return `${ip.slice(0, 6)}•••`;
  };

  const filteredBallots = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ballots;
    return ballots.filter(
      (b) =>
        b.ip?.toLowerCase().includes(q) ||
        b.ballotCode?.toLowerCase().includes(q) ||
        b.contestantNames?.some((n) => n.toLowerCase().includes(q)),
    );
  }, [ballots, query]);

  const filteredBlocked = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return blocked;
    return blocked.filter(
      (b) =>
        b.ip?.toLowerCase().includes(q) ||
        b.code?.toLowerCase().includes(q) ||
        b.reason?.toLowerCase().includes(q),
    );
  }, [blocked, query]);

  const handleResetAll = () => {
    onOpenConfirm({
      title: 'Reset All Votes?',
      description: 'This permanently deletes every submitted ballot and duplicate-attempt log, and unpublishes results. Contestants remain intact.',
      confirmLabel: 'Clear All Votes',
      variant: 'danger',
      requireText: 'RESET',
      action: async () => {
        const next = await adminRequest('/api/admin/votes/reset', {
          method: 'POST',
          body: { confirm: 'RESET' },
        });
        onUpdate(next);
        notify('success', 'All ballots cleared.');
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('ballots')}
            className={`cursor-pointer rounded-[10px] border px-3.5 py-2 text-xs font-bold ${
              subTab === 'ballots'
                ? 'border-[#6dd901] bg-[#1a2411] text-[#6dd901]'
                : 'border-[#2f2f3b] bg-[#15151b] text-[#c7c7d1]'
            }`}
          >
            Valid Ballots ({ballots.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('blocked')}
            className={`cursor-pointer rounded-[10px] border px-3.5 py-2 text-xs font-bold ${
              subTab === 'blocked'
                ? 'border-rose-500 bg-rose-950/45 text-rose-200'
                : 'border-[#2f2f3b] bg-[#15151b] text-[#c7c7d1]'
            }`}
          >
            Blocked Attempts ({blocked.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMaskIps((m) => !m)}
            className="cursor-pointer rounded-[10px] border border-[#2f2f3b] bg-[#18181f] px-3 py-2 text-xs font-semibold text-[#d4d4dc] hover:border-[#4b4b5c]"
          >
            {maskIps ? 'Show Full IPs' : 'Mask IPs'}
          </button>
          <a
            href="/api/admin/export.csv"
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#333340] bg-[#1a1a22] px-3.5 py-2 text-xs font-bold text-[#f5f5f0] hover:border-[#6dd901]"
          >
            <DownloadSimple size={15} weight="bold" />
            Export CSV
          </a>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <MagnifyingGlass size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8f8f9c]" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by IP address, ballot code, or contestant..."
          className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#131318] py-2.5 pl-10 pr-4 text-sm text-[#f5f5f0]"
        />
      </div>

      {/* Tables */}
      {subTab === 'ballots' ? (
        <div className="overflow-x-auto rounded-[14px] border border-[#2a2a33] bg-[#121217]">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-[#24242d] bg-[#16161d] text-[11px] font-bold uppercase tracking-wider text-[#a6a6b2]">
              <tr>
                <th className="px-4 py-3">Ballot</th>
                <th className="px-4 py-3">IP Address</th>
                <th className="px-4 py-3">Selections</th>
                <th className="px-4 py-3">Device Sig</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f1f27]">
              {filteredBallots.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-[#8f8f9c]">
                    {ballots.length === 0 ? 'No ballots cast yet.' : 'No ballots match your search.'}
                  </td>
                </tr>
              ) : (
                filteredBallots.map((b) => (
                  <tr key={b.id} className={b.sharedFingerprintFlag ? 'bg-amber-950/15' : ''}>
                    <td className="px-4 py-3 font-mono-num font-bold text-[#6dd901] whitespace-nowrap">
                      {b.ballotCode}
                    </td>
                    <td className="px-4 py-3 font-mono-num text-[#f5f5f0] whitespace-nowrap">
                      {formatIp(b.ip)}
                    </td>
                    <td className="px-4 py-3 text-[#e4e4ec]">
                      <div className="flex flex-wrap gap-1.5">
                        {b.contestantNames.map((n, i) => (
                          <span key={i} className="rounded-[6px] border border-[#2f2f3b] bg-[#1a1a22] px-2 py-0.5 text-[11px]">
                            {n}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono-num text-[#a6a6b2] whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{b.fingerprintShort || 'n/a'}</span>
                        {b.sharedFingerprintFlag && (
                          <span title="Matches another ballot's browser signature" className="text-amber-400">
                            <ShieldWarning size={14} weight="fill" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[#a6a6b2] whitespace-nowrap">
                      {new Date(b.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenConfirm({
                            title: `Void Ballot ${b.ballotCode}?`,
                            description: `This removes the votes on ${b.ballotCode} and unblocks IP ${b.ip} so they can vote again.`,
                            confirmLabel: 'Void & Unblock',
                            variant: 'danger',
                            action: async () => {
                              const next = await adminRequest(`/api/admin/ballots/${b.id}`, { method: 'DELETE' });
                              onUpdate(next);
                              notify('success', `Voided ballot ${b.ballotCode}.`);
                            },
                          })
                        }
                        title="Void ballot & unblock IP"
                        className="cursor-pointer inline-flex items-center gap-1 rounded-[6px] border border-[#32323e] bg-[#1a1a22] px-2 py-1 text-[11px] font-semibold text-rose-300 hover:border-rose-500"
                      >
                        <Trash size={12} weight="bold" /> Void
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[14px] border border-[#2a2a33] bg-[#121217]">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="border-b border-[#24242d] bg-[#16161d] text-[11px] font-bold uppercase tracking-wider text-[#a6a6b2]">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">IP Address</th>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Reason Blocked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f1f27]">
              {filteredBlocked.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-sm text-[#8f8f9c]">
                    No blocked duplicate or late attempts recorded.
                  </td>
                </tr>
              ) : (
                filteredBlocked.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3 text-[#a6a6b2] whitespace-nowrap">
                      {new Date(item.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </td>
                    <td className="px-4 py-3 font-mono-num text-[#f5f5f0] whitespace-nowrap">
                      {formatIp(item.ip)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full border border-rose-500/40 bg-rose-950/35 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                        {item.code}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#c7c7d1]">{item.reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Danger Zone */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-rose-500/35 bg-rose-950/20 p-4">
        <div className="flex items-start gap-2.5">
          <WarningOctagon size={20} weight="fill" className="mt-0.5 shrink-0 text-rose-400" />
          <div>
            <div className="text-sm font-bold text-rose-100">Reset All Ballots</div>
            <p className="text-xs text-rose-200/80">
              Use this after test voting so the actual farewell event begins cleanly at 0 votes.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleResetAll}
          className="cursor-pointer rounded-[10px] border border-rose-500/60 bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500"
        >
          Reset Votes
        </button>
      </div>
    </div>
  );
}
