import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeSlash,
  Image as ImageIcon,
  PencilSimple,
  Plus,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import { adminRequest, initialsOf, readFileAsDataUrl } from '../../lib/api.js';

const EMPTY_FORM = {
  id: null,
  number: '',
  name: '',
  role: '',
  lookTitle: '',
  accentHex: '#6dd901',
  photoUrl: '',
  photoDataUrl: '',
  removePhoto: false,
  active: true,
};

export function AdminContestantsTab({ dashboard, onUpdate, notify, onOpenConfirm }) {
  const contestants = dashboard.contestants || [];
  const sampleCount = dashboard.stats?.sampleCount || 0;

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const openAdd = () => {
    const nextNum = String(contestants.length + 1).padStart(2, '0');
    setForm({ ...EMPTY_FORM, number: nextNum });
    setFormOpen(true);
  };

  const openEdit = (c) => {
    setForm({
      id: c.id,
      number: c.number || '',
      name: c.name || '',
      role: c.role || '',
      lookTitle: c.lookTitle || '',
      accentHex: c.accentHex || '#6dd901',
      photoUrl: c.photoUrl || '',
      photoDataUrl: '',
      removePhoto: false,
      active: c.active !== false,
    });
    setFormOpen(true);
  };

  const handlePhotoPick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setForm((prev) => ({ ...prev, photoDataUrl: dataUrl, removePhoto: false }));
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      notify('error', 'Contestant name is required.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        number: form.number.trim(),
        name: form.name.trim(),
        role: form.role.trim(),
        lookTitle: form.lookTitle.trim(),
        accentHex: form.accentHex,
        active: form.active,
        ...(form.photoDataUrl ? { photoDataUrl: form.photoDataUrl } : {}),
        ...(form.removePhoto ? { removePhoto: true } : {}),
        ...(!form.photoDataUrl && !form.removePhoto && form.photoUrl && /^https?:\/\//i.test(form.photoUrl)
          ? { photoUrl: form.photoUrl.trim() }
          : {}),
      };
      let next;
      if (form.id) {
        next = await adminRequest(`/api/admin/contestants/${form.id}`, { method: 'PUT', body: payload });
        notify('success', `Updated ${form.name}.`);
      } else {
        next = await adminRequest('/api/admin/contestants', { method: 'POST', body: payload });
        notify('success', `Added ${form.name}.`);
      }
      onUpdate(next);
      setFormOpen(false);
      setForm(EMPTY_FORM);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const moveOrder = async (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= contestants.length) return;
    const a = contestants[idx];
    const b = contestants[target];
    try {
      await adminRequest(`/api/admin/contestants/${a.id}`, { method: 'PUT', body: { order: b.order ?? target + 1 } });
      const next = await adminRequest(`/api/admin/contestants/${b.id}`, { method: 'PUT', body: { order: a.order ?? idx + 1 } });
      onUpdate(next);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const toggleActive = async (c) => {
    try {
      const next = await adminRequest(`/api/admin/contestants/${c.id}`, {
        method: 'PUT',
        body: { active: !(c.active !== false) },
      });
      onUpdate(next);
      notify('info', `${c.name} ${c.active !== false ? 'hidden from voting' : 'restored to voting'}.`);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleClearSamples = () => {
    onOpenConfirm({
      title: 'Clear Sample Contestants?',
      description: `Removes the ${sampleCount} placeholder sample entries so you can add your real contestants cleanly. Your own added contestants will not be touched.`,
      confirmLabel: 'Remove Samples',
      variant: 'danger',
      action: async () => {
        const next = await adminRequest('/api/admin/contestants/clear-samples', { method: 'POST' });
        onUpdate(next);
        notify('success', 'Sample contestants removed.');
      },
    });
  };

  const previewSrc = form.photoDataUrl || (!form.removePhoto ? form.photoUrl : '');

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl font-extrabold uppercase text-[#f5f5f0]">
            Contestants ({contestants.length})
          </h2>
          <p className="text-xs text-[#a6a6b2]">Add models/participants with photos directly from your phone or laptop.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sampleCount > 0 && (
            <button
              type="button"
              onClick={handleClearSamples}
              className="cursor-pointer rounded-[10px] border border-amber-500/45 bg-amber-950/35 px-3.5 py-2 text-xs font-bold text-amber-200 hover:bg-amber-900/45"
            >
              Clear {sampleCount} Samples
            </button>
          )}
          <button
            type="button"
            onClick={openAdd}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-[10px] bg-[#6dd901] px-4 py-2 text-sm font-bold text-[#09090b] hover:bg-[#7ef00f]"
          >
            <Plus size={16} weight="bold" />
            Add Contestant
          </button>
        </div>
      </div>

      {/* Add / Edit Form Panel */}
      {formOpen && (
        <form
          onSubmit={handleSave}
          className="rise-in rounded-[14px] border border-[#6dd901]/50 bg-[#141712] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-2xl font-extrabold uppercase text-[#f5f5f0]">
              {form.id ? 'Edit Contestant' : 'New Contestant'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#2f2f3b] text-[#a6a6b2] hover:text-[#f5f5f0]"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-12">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Look #</label>
              <input
                type="text"
                value={form.number}
                onChange={(e) => setForm({ ...form, number: e.target.value })}
                placeholder="01"
                maxLength={10}
                className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#0f1014] px-3 py-2 font-mono-num text-sm text-[#f5f5f0]"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Contestant Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Ayesha Khan"
                maxLength={80}
                className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#0f1014] px-3 py-2 text-sm text-[#f5f5f0]"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Look / Outfit Title</label>
              <input
                type="text"
                value={form.lookTitle}
                onChange={(e) => setForm({ ...form, lookTitle: e.target.value })}
                placeholder="e.g. Noir Velvet Gown"
                maxLength={80}
                className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#0f1014] px-3 py-2 text-sm text-[#f5f5f0]"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Category / Batch / Role</label>
              <input
                type="text"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                placeholder="e.g. Evening Couture"
                maxLength={80}
                className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#0f1014] px-3 py-2 text-sm text-[#f5f5f0]"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold text-[#d4d4dc] mb-1">Accent Color</label>
              <select
                value={form.accentHex}
                onChange={(e) => setForm({ ...form, accentHex: e.target.value })}
                className="w-full rounded-[10px] border border-[#2f2f3b] bg-[#0f1014] px-3 py-2 text-sm text-[#f5f5f0]"
              >
                <option value="#6dd901">GFD Acid Lime</option>
                <option value="#b601f9">GFD Violet</option>
                <option value="#00d9e8">Runway Cyan</option>
              </select>
            </div>

            <div className="sm:col-span-4 flex items-end pb-2">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-[#f5f5f0]">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                  className="h-4 w-4 accent-[#6dd901]"
                />
                <span>Visible for voting</span>
              </label>
            </div>

            {/* Photo Upload */}
            <div className="sm:col-span-12">
              <label className="block text-xs font-semibold text-[#d4d4dc] mb-1.5">Photo (optional, auto-compressed to WebP/JPEG for fast mobile &amp; Redis loading)</label>
              <div className="flex flex-wrap items-center gap-3">
                {previewSrc ? (
                  <img
                    src={previewSrc}
                    alt="Preview"
                    className="h-16 w-14 rounded-[8px] border border-[#3a4a2b] object-cover object-top"
                  />
                ) : (
                  <div className="flex h-16 w-14 items-center justify-center rounded-[8px] border border-dashed border-[#343440] bg-[#121217] text-[#8f8f9c]">
                    <ImageIcon size={20} />
                  </div>
                )}

                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-[10px] border border-[#333340] bg-[#1a1a22] px-3.5 py-2 text-xs font-semibold text-[#f5f5f0] hover:border-[#6dd901]">
                  <UploadSimple size={15} weight="bold" />
                  <span>Upload Image</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={handlePhotoPick} />
                </label>

                <input
                  type="url"
                  value={form.photoDataUrl ? '' : form.photoUrl}
                  onChange={(e) => setForm({ ...form, photoUrl: e.target.value, photoDataUrl: '', removePhoto: false })}
                  placeholder="Or paste https:// image URL"
                  className="flex-1 min-w-[200px] rounded-[10px] border border-[#2f2f3b] bg-[#0f1014] px-3 py-2 text-xs text-[#f5f5f0]"
                />

                {previewSrc && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, photoUrl: '', photoDataUrl: '', removePhoto: true })}
                    className="cursor-pointer rounded-[8px] border border-rose-500/40 bg-rose-950/35 px-2.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-900/45"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#263020]">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-[10px] border border-[#333340] bg-[#191920] px-4 py-2 text-sm font-semibold text-[#f5f5f0]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="cursor-pointer rounded-[10px] bg-[#6dd901] px-5 py-2 text-sm font-bold text-[#09090b] hover:bg-[#7ef00f] disabled:opacity-50"
            >
              {saving ? 'Saving...' : form.id ? 'Save Changes' : 'Add Contestant'}
            </button>
          </div>
        </form>
      )}

      {/* Contestants List */}
      <div className="overflow-hidden rounded-[14px] border border-[#2a2a33] bg-[#121217] divide-y divide-[#202028]">
        {contestants.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-[#f5f5f0]">No contestants added yet</p>
            <p className="mt-1 text-xs text-[#a6a6b2]">Click Add Contestant above to build your runway lineup.</p>
          </div>
        ) : (
          contestants.map((c, idx) => (
            <div key={c.id} className={`flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4 ${c.active === false ? 'opacity-55' : ''}`}>
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex flex-col gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveOrder(idx, -1)}
                    className="rounded p-0.5 text-[#a6a6b2] hover:bg-[#23232c] hover:text-[#f5f5f0] disabled:opacity-25"
                  >
                    <ArrowUp size={13} weight="bold" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === contestants.length - 1}
                    onClick={() => moveOrder(idx, 1)}
                    className="rounded p-0.5 text-[#a6a6b2] hover:bg-[#23232c] hover:text-[#f5f5f0] disabled:opacity-25"
                  >
                    <ArrowDown size={13} weight="bold" />
                  </button>
                </div>

                {c.photoUrl ? (
                  <img
                    src={c.photoUrl}
                    alt={c.name}
                    className="h-14 w-12 shrink-0 rounded-[8px] object-cover object-top border border-white/10"
                  />
                ) : (
                  <div
                    className="flex h-14 w-12 shrink-0 items-center justify-center rounded-[8px] border border-[#2f2f3b] font-display text-xl font-black text-[#f5f5f0]"
                    style={{ background: `linear-gradient(155deg, ${c.accentHex || '#6dd901'}28, #141419)` }}
                  >
                    {initialsOf(c.name)}
                  </div>
                )}

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-num text-xs font-bold text-[#6dd901]">#{c.number}</span>
                    <span className="truncate text-sm font-bold text-[#f5f5f0] sm:text-base">{c.name}</span>
                    {c.isSample && (
                      <span className="rounded-full border border-amber-500/40 bg-amber-950/35 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                        Sample
                      </span>
                    )}
                    {c.active === false && (
                      <span className="rounded-full border border-[#3a3a46] bg-[#202028] px-2 py-0.5 text-[10px] text-[#a6a6b2]">
                        Hidden
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#a6a6b2] truncate">
                    {[c.lookTitle, c.role].filter(Boolean).join(' · ') || 'No look details'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <span className="font-mono-num rounded-[6px] border border-[#2a2a33] bg-[#18181f] px-2 py-1 text-xs font-semibold text-[#e4e4ec]">
                  {c.rawVotes} votes
                </span>
                <button
                  type="button"
                  onClick={() => toggleActive(c)}
                  title={c.active === false ? 'Show for voting' : 'Hide from voting'}
                  className="cursor-pointer flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#30303b] bg-[#1a1a22] text-[#c7c7d1] hover:border-[#6dd901]"
                >
                  {c.active === false ? <EyeSlash size={15} /> : <Eye size={15} />}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(c)}
                  title="Edit contestant"
                  className="cursor-pointer flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#30303b] bg-[#1a1a22] text-[#f5f5f0] hover:border-[#6dd901]"
                >
                  <PencilSimple size={15} weight="bold" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onOpenConfirm({
                      title: `Delete ${c.name}?`,
                      description: 'This removes the contestant from the voting lineup permanently.',
                      confirmLabel: 'Delete',
                      variant: 'danger',
                      action: async () => {
                        const next = await adminRequest(`/api/admin/contestants/${c.id}`, { method: 'DELETE' });
                        onUpdate(next);
                        notify('success', `Deleted ${c.name}.`);
                      },
                    })
                  }
                  title="Delete contestant"
                  className="cursor-pointer flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#30303b] bg-[#1a1a22] text-rose-300 hover:border-rose-500"
                >
                  <Trash size={15} weight="bold" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
