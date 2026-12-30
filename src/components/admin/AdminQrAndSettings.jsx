import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  DownloadSimple,
  Key,
  Printer,
  ShieldCheck,
} from '@phosphor-icons/react';
import { adminRequest } from '../../lib/api.js';

export function AdminQrTab({ dashboard, notify }) {
  const defaultUrl = dashboard.network?.defaultQrUrl || window.location.origin;
  const [targetUrl, setTargetUrl] = useState(defaultUrl);
  const [qr, setQr] = useState(null);
  const [copied, setCopied] = useState(false);

  const loadQr = async (url) => {
    try {
      const data = await adminRequest(`/api/admin/qr?url=${encodeURIComponent(url)}`);
      setQr(data);
    } catch (err) {
      notify('error', err.message);
    }
  };

  useEffect(() => {
    loadQr(targetUrl);
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      notify('error', 'Could not copy URL.');
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Controls */}
      <div className="space-y-4 rounded-[14px] border border-[#2a2a33] bg-[#121217] p-5 lg:col-span-5 no-print">
        <h2 className="font-display text-2xl font-extrabold uppercase text-[#f5f5f0]">
          Event QR Code
        </h2>
        <p className="text-xs leading-relaxed text-[#a6a6b2]">
          Attendees scan this QR code on their phones to open the voting website. On local venue Wi-Fi, use the detected LAN IP address below.
        </p>

        <div>
          <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Target Website URL</label>
          <div className="flex gap-2">
            <input
              type="url"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              className="flex-1 min-w-0 rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 text-xs font-mono-num text-[#f5f5f0]"
            />
            <button
              type="button"
              onClick={() => loadQr(targetUrl)}
              className="cursor-pointer rounded-[10px] bg-[#6dd901] px-3.5 py-2 text-xs font-bold text-[#09090b] hover:bg-[#7ef00f]"
            >
              Generate
            </button>
          </div>
        </div>

        {(dashboard.network?.suggestedUrls || []).length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[#a6a6b2]">Detected URLs</div>
            <div className="flex flex-wrap gap-1.5">
              {dashboard.network.suggestedUrls.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => {
                    setTargetUrl(u);
                    loadQr(u);
                  }}
                  className={`cursor-pointer rounded-[8px] border px-2.5 py-1 font-mono-num text-[11px] ${
                    targetUrl === u
                      ? 'border-[#6dd901] bg-[#1a2411] text-[#6dd901]'
                      : 'border-[#2f2f3b] bg-[#18181f] text-[#c7c7d1] hover:border-[#4b4b5c]'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-2 border-t border-[#23232c]">
          <button
            type="button"
            onClick={handleCopy}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-[10px] border border-[#333340] bg-[#1a1a22] px-3.5 py-2 text-xs font-bold text-[#f5f5f0] hover:border-[#6dd901]"
          >
            {copied ? <Check size={14} weight="bold" className="text-[#6dd901]" /> : <Copy size={14} weight="bold" />}
            {copied ? 'Copied' : 'Copy Link'}
          </button>

          {qr?.pngDataUrl && (
            <a
              href={qr.pngDataUrl}
              download="gfd-voting-qr.png"
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#333340] bg-[#1a1a22] px-3.5 py-2 text-xs font-bold text-[#f5f5f0] hover:border-[#6dd901]"
            >
              <DownloadSimple size={14} weight="bold" />
              Download PNG
            </a>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-[10px] border border-[#333340] bg-[#1a1a22] px-3.5 py-2 text-xs font-bold text-[#f5f5f0] hover:border-[#6dd901]"
          >
            <Printer size={14} weight="bold" />
            Print Poster
          </button>
        </div>
      </div>

      {/* Printable Poster Preview */}
      <div className="lg:col-span-7 flex justify-center">
        <div className="print-poster w-full max-w-md rounded-[16px] border border-[#2f2f3b] bg-[#f5f5f0] p-7 text-center text-[#09090b] shadow-2xl">
          <img
            src="/gfdlogo.png"
            alt="Ghori Fashion Designer"
            className="mx-auto h-20 w-20 rounded-full object-contain"
          />
          <h3 className="mt-3 font-display text-4xl font-black uppercase leading-none tracking-tight text-[#09090b]">
            {dashboard.event?.brandName || 'Ghori Fashion Designer'}
          </h3>
          <p className="mt-1 font-display text-xl font-bold uppercase tracking-wide text-[#397400]">
            {dashboard.event?.title || 'Farewell Event & Fashion Show'}
          </p>

          <div className="mx-auto mt-5 w-60 rounded-[14px] border-2 border-[#09090b] bg-[#f5f5f0] p-2">
            {qr?.pngDataUrl ? (
              <img src={qr.pngDataUrl} alt="Scan to vote QR code" className="h-full w-full" />
            ) : (
              <div className="flex h-56 items-center justify-center text-xs text-[#52525b]">Generating QR...</div>
            )}
          </div>

          <p className="mt-4 font-display text-2xl font-extrabold uppercase tracking-wide">
            Scan To Cast Your Vote
          </p>
          <p className="mt-1 text-xs font-medium text-[#3f3f46]">
            {dashboard.settings?.maxVotes || 3} votes max · Minimum {dashboard.settings?.minVotes || 2} votes · 1 ballot per person
          </p>
          <p className="mt-2 font-mono-num text-[11px] font-semibold text-[#52525b] break-all">
            {qr?.url || targetUrl}
          </p>
        </div>
      </div>
    </div>
  );
}

export function AdminSettingsTab({ dashboard, onUpdate, notify }) {
  const [eventForm, setEventForm] = useState({
    brandName: dashboard.event?.brandName || 'Ghori Fashion Designer',
    title: dashboard.event?.title || 'Farewell Event & Fashion Show',
    batchLabel: dashboard.event?.batchLabel || '',
    venueLabel: dashboard.event?.venueLabel || '',
    minVotes: dashboard.settings?.minVotes ?? 2,
    maxVotes: dashboard.settings?.maxVotes ?? 3,
    lockMode: dashboard.settings?.lockMode || 'strict_ip_device',
    showBallotCountWhileVoting: Boolean(dashboard.settings?.showBallotCountWhileVoting),
    publicUrlOverride: dashboard.settings?.publicUrlOverride || '',
  });
  const [saving, setSaving] = useState(false);

  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });
  const [pwSaving, setPwSaving] = useState(false);

  const saveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const next = await adminRequest('/api/admin/settings', {
        method: 'PUT',
        body: {
          ...eventForm,
          minVotes: Number(eventForm.minVotes),
          maxVotes: Number(eventForm.maxVotes),
        },
      });
      onUpdate(next);
      notify('success', 'Event settings saved.');
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setPwSaving(true);
    try {
      await adminRequest('/api/admin/password', {
        method: 'PUT',
        body: pwForm,
      });
      setPwForm({ currentPassword: '', newPassword: '' });
      onUpdate({ ...dashboard, usingDefaultPassword: false });
      notify('success', 'Admin password updated.');
    } catch (err) {
      notify('error', err.message);
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <form onSubmit={saveSettings} className="space-y-5 rounded-[14px] border border-[#2a2a33] bg-[#121217] p-5 lg:col-span-7">
        <h2 className="font-display text-2xl font-extrabold uppercase text-[#f5f5f0] border-b border-[#23232c] pb-3">
          Event &amp; Anti-Duplicate Rules
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Brand Name</label>
            <input
              type="text"
              value={eventForm.brandName}
              onChange={(e) => setEventForm({ ...eventForm, brandName: e.target.value })}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 text-sm text-[#f5f5f0]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Event Title</label>
            <input
              type="text"
              value={eventForm.title}
              onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 text-sm text-[#f5f5f0]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Batch / Subtitle</label>
            <input
              type="text"
              value={eventForm.batchLabel}
              onChange={(e) => setEventForm({ ...eventForm, batchLabel: e.target.value })}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 text-sm text-[#f5f5f0]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Venue Label</label>
            <input
              type="text"
              value={eventForm.venueLabel}
              onChange={(e) => setEventForm({ ...eventForm, venueLabel: e.target.value })}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 text-sm text-[#f5f5f0]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Minimum Votes Required</label>
            <input
              type="number"
              min={1}
              max={10}
              value={eventForm.minVotes}
              onChange={(e) => setEventForm({ ...eventForm, minVotes: e.target.value })}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 font-mono-num text-sm text-[#f5f5f0]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Maximum Votes Allowed</label>
            <input
              type="number"
              min={1}
              max={10}
              value={eventForm.maxVotes}
              onChange={(e) => setEventForm({ ...eventForm, maxVotes: e.target.value })}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 font-mono-num text-sm text-[#f5f5f0]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#d4d4dc] mb-1.5">Duplicate Voter Lock Mode</label>
          <div className="space-y-2">
            {[
              {
                id: 'strict_ip_device',
                title: 'Strict IP + Cookie + Device Token (Recommended)',
                desc: 'Blocks repeat votes from the same IP address (even in Incognito) and same phone switching Wi-Fi to mobile data.',
              },
              {
                id: 'device_only',
                title: 'Device + Cookie Only (Shared Venue Wi-Fi Mode)',
                desc: 'Use only if hosted online and everyone shares one venue Wi-Fi router with one public IP address.',
              },
              {
                id: 'strict_all',
                title: 'Maximum Strict (+ Browser Fingerprint)',
                desc: 'Also blocks matching browser/screen signatures. Caution: identical phone models on mobile data can collide.',
              },
            ].map((opt) => (
              <label
                key={opt.id}
                className={`flex cursor-pointer items-start gap-3 rounded-[10px] border p-3 ${
                  eventForm.lockMode === opt.id
                    ? 'border-[#6dd901] bg-[#151c10]'
                    : 'border-[#2f2f3b] bg-[#18181f]'
                }`}
              >
                <input
                  type="radio"
                  name="lockMode"
                  checked={eventForm.lockMode === opt.id}
                  onChange={() => setEventForm({ ...eventForm, lockMode: opt.id })}
                  className="mt-0.5 accent-[#6dd901]"
                />
                <div>
                  <div className="text-xs font-bold text-[#f5f5f0]">{opt.title}</div>
                  <div className="mt-0.5 text-[11px] text-[#a6a6b2]">{opt.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#d4d4dc]">
          <input
            type="checkbox"
            checked={eventForm.showBallotCountWhileVoting}
            onChange={(e) => setEventForm({ ...eventForm, showBallotCountWhileVoting: e.target.checked })}
            className="h-4 w-4 accent-[#6dd901]"
          />
          <span>Show total number of ballots cast (never per-contestant) on the voting page</span>
        </label>

        <div>
          <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Public QR URL Override (optional)</label>
          <input
            type="url"
            value={eventForm.publicUrlOverride}
            onChange={(e) => setEventForm({ ...eventForm, publicUrlOverride: e.target.value })}
            placeholder="https://your-event-domain.com"
            className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 font-mono-num text-xs text-[#f5f5f0]"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="cursor-pointer rounded-[10px] bg-[#6dd901] px-5 py-2.5 text-sm font-bold text-[#09090b] hover:bg-[#7ef00f] disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </form>

      {/* Security / Password */}
      <div className="space-y-4 lg:col-span-5">
        <form onSubmit={changePassword} className="space-y-4 rounded-[14px] border border-[#2a2a33] bg-[#121217] p-5">
          <div className="flex items-center gap-2 border-b border-[#23232c] pb-3">
            <Key size={18} weight="bold" className="text-[#6dd901]" />
            <h3 className="font-display text-2xl font-extrabold uppercase text-[#f5f5f0]">Admin Password</h3>
          </div>

          {dashboard.usingDefaultPassword && (
            <div className="rounded-[10px] border border-amber-500/45 bg-amber-950/30 p-3 text-xs text-amber-200">
              You are currently using the starter password. Change it before sharing the Wi-Fi or QR code tomorrow.
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Current Password</label>
            <input
              type="password"
              required
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 text-sm text-[#f5f5f0]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">New Password (min 6 chars)</label>
            <input
              type="password"
              required
              minLength={6}
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
              className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#191920] px-3 py-2 text-sm text-[#f5f5f0]"
            />
          </div>

          <button
            type="submit"
            disabled={pwSaving}
            className="cursor-pointer rounded-[10px] border border-[#3a4a2b] bg-[#1a2411] px-4 py-2 text-xs font-bold text-[#6dd901] hover:bg-[#223017]"
          >
            {pwSaving ? 'Updating...' : 'Update Password'}
          </button>
        </form>

        <div className="rounded-[14px] border border-[#2a2a33] bg-[#121217] p-5 text-xs text-[#a6a6b2] space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#f5f5f0]">
            <ShieldCheck size={17} weight="fill" className="text-[#6dd901]" />
            Server Security Status
          </div>
          <p>
            Storage engine:{' '}
            <strong className="font-mono-num text-[#6dd901]">
              {dashboard.storageKind === 'redis' ? 'UPSTASH REDIS' : 'LOCAL JSON DISK'}
            </strong>
          </p>
          <p>
            Reverse proxy IP trust:{' '}
            <strong className="font-mono-num text-[#e4e4ec]">
              {dashboard.network?.trustProxy ? 'ENABLED' : 'LOCAL LAN (SAFE)'}
            </strong>
          </p>
          {typeof dashboard.stats?.connectedClients === 'number' && (
            <p>
              Connected live viewers:{' '}
              <strong className="font-mono-num text-[#e4e4ec]">{dashboard.stats.connectedClients}</strong>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
