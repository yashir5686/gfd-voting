const DEVICE_TOKEN_KEY = 'gfd_device_token_v1';
const FP_CACHE_KEY = 'gfd_fp_cache_v1';

export function getOrCreateDeviceToken() {
  try {
    let existing = window.localStorage.getItem(DEVICE_TOKEN_KEY);
    if (existing && /^[a-zA-Z0-9._:-]{16,120}$/.test(existing)) {
      return existing;
    }
    const raw =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(DEVICE_TOKEN_KEY, raw);
    return raw;
  } catch {
    return '';
  }
}

async function sha256Hex(input) {
  try {
    if (crypto?.subtle?.digest) {
      const data = new TextEncoder().encode(input);
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // fallback below
  }
  // Simple deterministic fallback hash for insecure http LAN contexts where crypto.subtle may be disabled
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export async function getBrowserFingerprint() {
  try {
    const cached = window.localStorage.getItem(FP_CACHE_KEY);
    if (cached && /^[a-f0-9]{16,64}$/.test(cached)) return cached;
  } catch {
    // ignore
  }

  const parts = [
    navigator.userAgent || '',
    navigator.platform || '',
    navigator.language || '',
    Array.isArray(navigator.languages) ? navigator.languages.join(',') : '',
    `${screen?.width || 0}x${screen?.height || 0}x${screen?.colorDepth || 0}`,
    String(window.devicePixelRatio || 1),
    String(navigator.hardwareConcurrency || 0),
    String(navigator.deviceMemory || 0),
    String(Intl?.DateTimeFormat?.().resolvedOptions?.().timeZone || ''),
    String(navigator.maxTouchPoints || 0),
  ];

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 40;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, 200, 40);
      ctx.fillStyle = '#6dd901';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('GFD-SHOW-FP-2026', 6, 24);
      parts.push(canvas.toDataURL().slice(-80));
    }
  } catch {
    // ignore
  }

  const hash = await sha256Hex(parts.join('|'));
  try {
    window.localStorage.setItem(FP_CACHE_KEY, hash);
  } catch {
    // ignore
  }
  return hash;
}

async function parseJsonSafe(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { error: text || `Request failed (${res.status})` };
  }
}

export async function fetchPublicState() {
  const deviceToken = getOrCreateDeviceToken();
  const fp = await getBrowserFingerprint();
  const res = await fetch('/api/state', {
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      'x-device-token': deviceToken,
      'x-device-fp': fp,
    },
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'Could not load event status.');
  return data;
}

export async function submitBallot(contestantIds) {
  const deviceToken = getOrCreateDeviceToken();
  const fingerprintHash = await getBrowserFingerprint();
  const res = await fetch('/api/vote', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'x-device-token': deviceToken,
      'x-device-fp': fingerprintHash,
    },
    body: JSON.stringify({
      contestantIds,
      deviceToken,
      fingerprintHash,
    }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.error || 'Vote could not be submitted.');
    err.code = data.code;
    err.status = res.status;
    err.ballot = data.ballot || null;
    throw err;
  }
  return data;
}

export async function adminRequest(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function formatMs(ms) {
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function initialsOf(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'GF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('No file selected.'));
    if (file.size > 15 * 1024 * 1024) {
      return reject(new Error('Please choose an image smaller than 15 MB.'));
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result);
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 900;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const scale = maxDim / Math.max(width, height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          let out = canvas.toDataURL('image/webp', 0.82);
          if (!out.startsWith('data:image/webp')) {
            out = canvas.toDataURL('image/jpeg', 0.82);
          }
          // If still somehow over ~680 KB encoded, step down quality once
          if (out.length > 900_000) {
            out = canvas.toDataURL('image/jpeg', 0.68);
          }
          resolve(out);
        } catch {
          resolve(rawUrl);
        }
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}
