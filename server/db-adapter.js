import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Redis } from '@upstash/redis';
import { hashPassword } from './auth.js';
import { createSampleContestants } from './store.js';
import { computePublishedStandings, detectFingerprintMatch, findExistingBallotForViewer } from './voting-engine.js';

const KEY = {
  meta: 'gfd:meta',
  ballots: 'gfd:ballots',
  idxCookie: 'gfd:idx:cookie',
  idxDevice: 'gfd:idx:device',
  idxIp: 'gfd:idx:ip',
  idxFp: 'gfd:idx:fp',
  blocked: 'gfd:blocked',
  audit: 'gfd:audit',
  resultsCache: 'gfd:results_cache',
  photoPrefix: 'gfd:photo:',
};

// Atomic ballot insertion + duplicate check executed single-threaded inside Redis.
// KEYS: [idxCookie, idxDevice, idxIp, idxFp, ballots]
// ARGV: [checkIp, checkFp, cookieId, deviceToken, ip, fpHash, ballotId, ballotJson]
const SUBMIT_BALLOT_LUA = `
local checkIp = ARGV[1]
local checkFp = ARGV[2]
local cookieId = ARGV[3]
local deviceToken = ARGV[4]
local ip = ARGV[5]
local fpHash = ARGV[6]
local ballotId = ARGV[7]
local ballotJson = ARGV[8]

if cookieId ~= '' then
  local existing = redis.call('HGET', KEYS[1], cookieId)
  if existing then
    return {'DUP', 'cookie', existing}
  end
end

if deviceToken ~= '' then
  local existing = redis.call('HGET', KEYS[2], deviceToken)
  if existing then
    return {'DUP', 'device', existing}
  end
end

if checkIp == '1' and ip ~= '' and ip ~= 'unknown' then
  local existing = redis.call('HGET', KEYS[3], ip)
  if existing then
    return {'DUP', 'ip', existing}
  end
end

local fpSuspicious = '0'
if fpHash ~= '' then
  local existingFp = redis.call('HGET', KEYS[4], fpHash)
  if existingFp then
    fpSuspicious = '1'
    if checkFp == '1' then
      return {'DUP', 'fingerprint', existingFp}
    end
  end
end

redis.call('HSET', KEYS[5], ballotId, ballotJson)
if cookieId ~= '' then redis.call('HSET', KEYS[1], cookieId, ballotId) end
if deviceToken ~= '' then redis.call('HSET', KEYS[2], deviceToken, ballotId) end
if ip ~= '' and ip ~= 'unknown' then redis.call('HSET', KEYS[3], ip, ballotId) end
if fpHash ~= '' then redis.call('HSET', KEYS[4], fpHash, ballotId) end

return {'OK', ballotId, fpSuspicious}
`;

export function createInitialMeta() {
  const defaultPassword = process.env.ADMIN_PASSWORD || 'gfd-admin-2026';
  const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

  return {
    version: 1,
    seq: 1,
    event: {
      brandName: 'Ghori Fashion Designer',
      shortName: 'GFD',
      title: 'Farewell Event & Fashion Show',
      subtitle: 'Official Audience Vote',
      batchLabel: 'October Batch Finale',
      venueLabel: 'Main Runway Stage',
    },
    timer: {
      status: 'waiting',
      durationSeconds: 300,
      remainingMs: 300_000,
      startedAt: null,
      endsAt: null,
      endedAt: null,
    },
    settings: {
      minVotes: 2,
      maxVotes: 3,
      lockMode: 'strict_ip_device',
      rankingMode: 'auto',
      resultsApproved: false,
      resultsApprovedAt: null,
      resultsLayout: 'full',
      publicCountMode: 'hidden',
      resultsMessage: 'Congratulations to all finalists of the Ghori Fashion Designer Farewell Fashion Show.',
      showBallotCountWhileVoting: false,
      publicUrlOverride: process.env.PUBLIC_URL || '',
    },
    admin: {
      passwordHash: hashPassword(defaultPassword),
      sessionSecret,
      sessionVersion: 1,
      usingDefaultPassword: !process.env.ADMIN_PASSWORD,
      customPasswordSet: false,
      updatedAt: new Date().toISOString(),
    },
    contestants: createSampleContestants(),
  };
}

function normalizeMeta(raw) {
  const base = createInitialMeta();
  const merged = {
    ...base,
    ...raw,
    seq: Number(raw?.seq) || 1,
    event: { ...base.event, ...(raw?.event || {}) },
    timer: { ...base.timer, ...(raw?.timer || {}) },
    settings: { ...base.settings, ...(raw?.settings || {}) },
    admin: { ...base.admin, ...(raw?.admin || {}) },
    contestants: Array.isArray(raw?.contestants) ? raw.contestants : base.contestants,
  };
  if (process.env.SESSION_SECRET) {
    merged.admin.sessionSecret = process.env.SESSION_SECRET;
  }
  if (process.env.ADMIN_PASSWORD) {
    merged.admin.usingDefaultPassword = false;
  }
  return merged;
}

function safeParseJson(val, fallback = null) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

export function buildCachedPublicResults(meta, ballots) {
  const computed = computePublishedStandings(meta.contestants, ballots, meta.settings);
  const countMode = meta.settings?.publicCountMode || 'hidden';
  const layout = meta.settings?.resultsLayout || 'full';

  const mapEntry = (entry) => {
    const item = {
      id: entry.id,
      number: entry.number,
      name: entry.name,
      role: entry.role || '',
      lookTitle: entry.lookTitle || '',
      photoUrl: entry.photoUrl || null,
      publishedRank: entry.publishedRank,
      isWinner: entry.isWinner,
    };
    if (countMode === 'raw') item.voteCount = entry.rawVotes;
    else if (countMode === 'adjusted') item.voteCount = entry.adjustedVotes;
    return item;
  };

  const allMapped = computed.standings.map(mapEntry);
  const visibleStandings =
    layout === 'winner_only'
      ? allMapped.slice(0, computed.winner ? 1 : 0)
      : layout === 'podium'
        ? allMapped.slice(0, 3)
        : allMapped;

  return {
    approvedAt: meta.settings?.resultsApprovedAt || null,
    layout,
    showVoteCounts: countMode !== 'hidden',
    message: meta.settings?.resultsMessage || '',
    winner: computed.winner ? mapEntry(computed.winner) : null,
    standings: visibleStandings,
  };
}

export function hasRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return Boolean(url && token);
}

// =====================================================================
// UPSTASH REDIS ADAPTER (Vercel Serverless + Multi-Instance Safe)
// =====================================================================
export class RedisDbAdapter {
  constructor() {
    const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
    if (!url || !token) {
      throw new Error(
        'Missing Upstash Redis credentials. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in Vercel Environment Variables.',
      );
    }
    this.kind = 'redis';
    this.redis = new Redis({
      url,
      token,
      automaticDeserialization: false,
    });
  }

  async getMeta() {
    const raw = await this.redis.get(KEY.meta);
    if (raw) {
      return normalizeMeta(safeParseJson(raw, {}));
    }
    const init = createInitialMeta();
    const created = await this.redis.set(KEY.meta, JSON.stringify(init), { nx: true });
    if (created === 'OK') return init;
    const retry = await this.redis.get(KEY.meta);
    return normalizeMeta(safeParseJson(retry, init));
  }

  async saveMeta(meta, bumpSeq = true) {
    if (bumpSeq) {
      meta.seq = (Number(meta.seq) || 1) + 1;
    }
    await this.redis.set(KEY.meta, JSON.stringify(meta));
    return meta;
  }

  async syncExpiredTimer(meta) {
    if (meta.timer?.status === 'running' && meta.timer.endsAt && Date.now() >= meta.timer.endsAt) {
      meta.timer.status = 'ended';
      meta.timer.remainingMs = 0;
      meta.timer.endedAt = Date.now();
      await this.saveMeta(meta, true);
      await this.logAdmin('TIMER_ENDED', '5-minute voting countdown expired automatically');
      return true;
    }
    return false;
  }

  async getBallots() {
    const rawHash = await this.redis.hgetall(KEY.ballots);
    if (!rawHash || typeof rawHash !== 'object') return [];
    const list = Object.values(rawHash)
      .map((v) => safeParseJson(v, null))
      .filter(Boolean);
    list.sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
    return list;
  }

  async getBallotCount() {
    return (await this.redis.hlen(KEY.ballots)) || 0;
  }

  async findViewerBallot(meta, { ip, voterCookieId, deviceToken, fingerprintHash }) {
    const lockMode = meta.settings?.lockMode || 'strict_ip_device';
    const checkIp = lockMode === 'strict_ip_device' || lockMode === 'strict_all';
    const checkFp = lockMode === 'strict_all';

    const pipe = this.redis.pipeline();
    const checks = [];
    if (voterCookieId) {
      pipe.hget(KEY.idxCookie, voterCookieId);
      checks.push('cookie');
    }
    if (deviceToken) {
      pipe.hget(KEY.idxDevice, deviceToken);
      checks.push('device');
    }
    if (checkIp && ip && ip !== 'unknown') {
      pipe.hget(KEY.idxIp, ip);
      checks.push('ip');
    }
    if (checkFp && fingerprintHash) {
      pipe.hget(KEY.idxFp, fingerprintHash);
      checks.push('fingerprint');
    }
    if (checks.length === 0) return null;

    const results = await pipe.exec();
    for (let i = 0; i < checks.length; i++) {
      const ballotId = results[i];
      if (ballotId) {
        const rawBallot = await this.redis.hget(KEY.ballots, String(ballotId));
        const ballot = safeParseJson(rawBallot, null);
        if (ballot) {
          return { ballot, matchedBy: checks[i] };
        }
      }
    }
    return null;
  }

  async submitBallotAtomic(meta, ballot) {
    const lockMode = meta.settings?.lockMode || 'strict_ip_device';
    const checkIp = lockMode === 'strict_ip_device' || lockMode === 'strict_all' ? '1' : '0';
    const checkFp = lockMode === 'strict_all' ? '1' : '0';

    const res = await this.redis.eval(
      SUBMIT_BALLOT_LUA,
      [KEY.idxCookie, KEY.idxDevice, KEY.idxIp, KEY.idxFp, KEY.ballots],
      [
        checkIp,
        checkFp,
        ballot.voterCookieId || '',
        ballot.deviceToken || '',
        ballot.ip || '',
        ballot.fingerprintHash || '',
        ballot.id,
        JSON.stringify(ballot),
      ],
    );

    if (Array.isArray(res) && res[0] === 'DUP') {
      const matchedBy = String(res[1] || 'ip');
      const existingId = String(res[2] || '');
      const existingRaw = existingId ? await this.redis.hget(KEY.ballots, existingId) : null;
      return {
        ok: false,
        matchedBy,
        existingBallot: safeParseJson(existingRaw, null),
      };
    }

    const fpSuspicious = Array.isArray(res) && res[2] === '1';
    if (fpSuspicious) {
      ballot.fingerprintSuspicious = true;
      await this.redis.hset(KEY.ballots, { [ballot.id]: JSON.stringify(ballot) });
    }
    await this.redis.del(KEY.resultsCache);
    if (meta.settings?.showBallotCountWhileVoting) {
      meta.seq = (Number(meta.seq) || 1) + 1;
      await this.redis.set(KEY.meta, JSON.stringify(meta));
    }
    return { ok: true, ballot };
  }

  async deleteBallot(ballotId) {
    const raw = await this.redis.hget(KEY.ballots, ballotId);
    const removed = safeParseJson(raw, null);
    if (!removed) return null;

    await this.redis.hdel(KEY.ballots, ballotId);
    const remaining = await this.getBallots();

    // Rebuild index references only for keys owned by the removed ballot
    const pipe = this.redis.pipeline();
    const syncIndex = (idxKey, fieldVal) => {
      if (!fieldVal || fieldVal === 'unknown') return;
      const replacement = remaining.find((b) => {
        if (idxKey === KEY.idxCookie) return b.voterCookieId === fieldVal;
        if (idxKey === KEY.idxDevice) return b.deviceToken === fieldVal;
        if (idxKey === KEY.idxIp) return b.ip === fieldVal;
        if (idxKey === KEY.idxFp) return b.fingerprintHash === fieldVal;
        return false;
      });
      if (replacement) pipe.hset(idxKey, { [fieldVal]: replacement.id });
      else pipe.hdel(idxKey, fieldVal);
    };

    syncIndex(KEY.idxCookie, removed.voterCookieId);
    syncIndex(KEY.idxDevice, removed.deviceToken);
    syncIndex(KEY.idxIp, removed.ip);
    syncIndex(KEY.idxFp, removed.fingerprintHash);
    pipe.del(KEY.resultsCache);
    await pipe.exec();

    return removed;
  }

  async resetVotes(meta) {
    const count = await this.getBallotCount();
    await this.redis.del(
      KEY.ballots,
      KEY.idxCookie,
      KEY.idxDevice,
      KEY.idxIp,
      KEY.idxFp,
      KEY.blocked,
      KEY.resultsCache,
    );
    meta.settings.resultsApproved = false;
    meta.settings.resultsApprovedAt = null;
    await this.saveMeta(meta, true);
    return count;
  }

  async getPublicResults(meta) {
    if (!meta.settings?.resultsApproved) return null;
    const cached = await this.redis.get(KEY.resultsCache);
    if (cached) {
      const parsed = safeParseJson(cached, null);
      if (parsed && parsed.approvedAt === (meta.settings?.resultsApprovedAt || null)) {
        return parsed;
      }
    }
    const ballots = await this.getBallots();
    const fresh = buildCachedPublicResults(meta, ballots);
    await this.redis.set(KEY.resultsCache, JSON.stringify(fresh));
    return fresh;
  }

  async invalidateResultsCache() {
    await this.redis.del(KEY.resultsCache);
  }

  async logBlockedAttempt({ ip, voterCookieId, deviceToken, fingerprintHash, code, reason }) {
    const entry = {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      ip: ip || 'unknown',
      voterCookieHash: voterCookieId ? crypto.createHash('sha256').update(voterCookieId).digest('hex').slice(0, 12) : null,
      deviceTokenHash: deviceToken ? crypto.createHash('sha256').update(deviceToken).digest('hex').slice(0, 12) : null,
      fingerprintHash: fingerprintHash ? String(fingerprintHash).slice(0, 16) : null,
      code,
      reason,
    };
    const pipe = this.redis.pipeline();
    pipe.lpush(KEY.blocked, JSON.stringify(entry));
    pipe.ltrim(KEY.blocked, 0, 499);
    await pipe.exec();
  }

  async getBlockedAttempts(limit = 150) {
    const rows = await this.redis.lrange(KEY.blocked, 0, limit - 1);
    return (rows || []).map((v) => safeParseJson(v, null)).filter(Boolean);
  }

  async getBlockedCount() {
    return (await this.redis.llen(KEY.blocked)) || 0;
  }

  async logAdmin(action, detail = '') {
    const entry = {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      action,
      detail,
    };
    const pipe = this.redis.pipeline();
    pipe.lpush(KEY.audit, JSON.stringify(entry));
    pipe.ltrim(KEY.audit, 0, 199);
    await pipe.exec();
  }

  async getAuditLog(limit = 80) {
    const rows = await this.redis.lrange(KEY.audit, 0, limit - 1);
    return (rows || []).map((v) => safeParseJson(v, null)).filter(Boolean);
  }

  async savePhoto(dataUrl) {
    const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || '').trim());
    if (!match) throw new Error('Only JPEG, PNG, or WebP images are supported.');
    const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
    const base64 = match[2];
    const bytes = Buffer.from(base64, 'base64').length;
    if (bytes > 750 * 1024) {
      throw new Error('Compressed image is still too large (max 750 KB). Please pick a smaller image.');
    }
    const id = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    await this.redis.set(`${KEY.photoPrefix}${id}`, JSON.stringify({ mime, base64 }));
    return `/api/photo/${id}`;
  }

  async getPhoto(photoId) {
    if (!/^[a-zA-Z0-9-]+$/.test(photoId)) return null;
    const raw = await this.redis.get(`${KEY.photoPrefix}${photoId}`);
    const parsed = safeParseJson(raw, null);
    if (!parsed || !parsed.base64 || !parsed.mime) return null;
    return {
      mime: parsed.mime,
      buffer: Buffer.from(parsed.base64, 'base64'),
    };
  }

  async deletePhoto(photoUrl) {
    if (!photoUrl || !photoUrl.startsWith('/api/photo/')) return;
    const id = photoUrl.slice('/api/photo/'.length).trim();
    if (/^[a-zA-Z0-9-]+$/.test(id)) {
      await this.redis.del(`${KEY.photoPrefix}${id}`);
    }
  }
}

// =====================================================================
// LOCAL JSON ADAPTER (Zero-dependency Localhost / LAN / Persistent Disk)
// =====================================================================
export class LocalJsonDbAdapter {
  constructor() {
    this.kind = 'local';
    this.dataDir = path.resolve(process.cwd(), 'data');
    this.uploadsDir = path.join(this.dataDir, 'uploads');
    this.dbPath = path.join(this.dataDir, 'db.json');
    this.tmpPath = path.join(this.dataDir, 'db.json.tmp');
    this.bakPath = path.join(this.dataDir, 'db.json.bak');
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.uploadsDir, { recursive: true });
    this.db = this._load();
    this._saveSync();
  }

  _load() {
    for (const candidate of [this.dbPath, this.bakPath]) {
      if (fs.existsSync(candidate)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
          const meta = normalizeMeta(parsed);
          return {
            ...meta,
            ballots: Array.isArray(parsed.ballots) ? parsed.ballots : [],
            blockedAttempts: Array.isArray(parsed.blockedAttempts) ? parsed.blockedAttempts : [],
            auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
          };
        } catch (err) {
          console.error('[local-store] Failed to read', candidate, err.message);
        }
      }
    }
    const meta = createInitialMeta();
    return { ...meta, ballots: [], blockedAttempts: [], auditLog: [] };
  }

  _saveSync() {
    if (fs.existsSync(this.dbPath)) {
      try {
        fs.copyFileSync(this.dbPath, this.bakPath);
      } catch {}
    }
    fs.writeFileSync(this.tmpPath, JSON.stringify(this.db, null, 2), 'utf8');
    fs.renameSync(this.tmpPath, this.dbPath);
  }

  async getMeta() {
    return {
      version: this.db.version,
      seq: this.db.seq || 1,
      event: this.db.event,
      timer: this.db.timer,
      settings: this.db.settings,
      admin: this.db.admin,
      contestants: this.db.contestants,
    };
  }

  async saveMeta(meta, bumpSeq = true) {
    if (bumpSeq) meta.seq = (Number(meta.seq) || 1) + 1;
    this.db.version = meta.version;
    this.db.seq = meta.seq;
    this.db.event = meta.event;
    this.db.timer = meta.timer;
    this.db.settings = meta.settings;
    this.db.admin = meta.admin;
    this.db.contestants = meta.contestants;
    this._saveSync();
    return meta;
  }

  async syncExpiredTimer(meta) {
    if (meta.timer?.status === 'running' && meta.timer.endsAt && Date.now() >= meta.timer.endsAt) {
      meta.timer.status = 'ended';
      meta.timer.remainingMs = 0;
      meta.timer.endedAt = Date.now();
      await this.saveMeta(meta, true);
      await this.logAdmin('TIMER_ENDED', '5-minute voting countdown expired automatically');
      return true;
    }
    return false;
  }

  async getBallots() {
    return this.db.ballots;
  }

  async getBallotCount() {
    return this.db.ballots.length;
  }

  async findViewerBallot(meta, viewer) {
    return findExistingBallotForViewer({ settings: meta.settings, ballots: this.db.ballots }, viewer);
  }

  async submitBallotAtomic(meta, ballot) {
    const existing = findExistingBallotForViewer(
      { settings: meta.settings, ballots: this.db.ballots },
      {
        ip: ballot.ip,
        voterCookieId: ballot.voterCookieId,
        deviceToken: ballot.deviceToken,
        fingerprintHash: ballot.fingerprintHash,
      },
    );
    if (existing) {
      return { ok: false, matchedBy: existing.matchedBy, existingBallot: existing.ballot };
    }
    ballot.fingerprintSuspicious = Boolean(detectFingerprintMatch({ ballots: this.db.ballots }, ballot.fingerprintHash));
    this.db.ballots.unshift(ballot);
    if (meta.settings?.showBallotCountWhileVoting) {
      this.db.seq = (Number(this.db.seq) || 1) + 1;
    }
    this._saveSync();
    return { ok: true, ballot };
  }

  async deleteBallot(ballotId) {
    const idx = this.db.ballots.findIndex((b) => b.id === ballotId);
    if (idx === -1) return null;
    const [removed] = this.db.ballots.splice(idx, 1);
    this._saveSync();
    return removed;
  }

  async resetVotes(meta) {
    const count = this.db.ballots.length;
    this.db.ballots = [];
    this.db.blockedAttempts = [];
    meta.settings.resultsApproved = false;
    meta.settings.resultsApprovedAt = null;
    await this.saveMeta(meta, true);
    return count;
  }

  async getPublicResults(meta) {
    if (!meta.settings?.resultsApproved) return null;
    return buildCachedPublicResults(meta, this.db.ballots);
  }

  async invalidateResultsCache() {
    // No external cache on local adapter
  }

  async logBlockedAttempt({ ip, voterCookieId, deviceToken, fingerprintHash, code, reason }) {
    this.db.blockedAttempts.unshift({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      ip: ip || 'unknown',
      voterCookieHash: voterCookieId ? crypto.createHash('sha256').update(voterCookieId).digest('hex').slice(0, 12) : null,
      deviceTokenHash: deviceToken ? crypto.createHash('sha256').update(deviceToken).digest('hex').slice(0, 12) : null,
      fingerprintHash: fingerprintHash ? String(fingerprintHash).slice(0, 16) : null,
      code,
      reason,
    });
    if (this.db.blockedAttempts.length > 500) this.db.blockedAttempts.length = 500;
    this._saveSync();
  }

  async getBlockedAttempts(limit = 150) {
    return this.db.blockedAttempts.slice(0, limit);
  }

  async getBlockedCount() {
    return this.db.blockedAttempts.length;
  }

  async logAdmin(action, detail = '') {
    this.db.auditLog.unshift({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      action,
      detail,
    });
    if (this.db.auditLog.length > 200) this.db.auditLog.length = 200;
    this._saveSync();
  }

  async getAuditLog(limit = 80) {
    return this.db.auditLog.slice(0, limit);
  }

  async savePhoto(dataUrl) {
    const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || '').trim());
    if (!match) throw new Error('Only JPEG, PNG, or WebP images are supported.');
    const mime = match[1];
    const ext = mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg';
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 5 * 1024 * 1024) throw new Error('Image must be 5 MB or smaller.');
    const filename = `look-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(this.uploadsDir, filename), buffer);
    return `/uploads/${filename}`;
  }

  async getPhoto(photoId) {
    const safe = path.basename(photoId);
    const full = path.join(this.uploadsDir, safe);
    if (!fs.existsSync(full)) return null;
    const ext = path.extname(full).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return { mime, buffer: fs.readFileSync(full) };
  }

  async deletePhoto(photoUrl) {
    if (!photoUrl || !photoUrl.startsWith('/uploads/')) return;
    const full = path.join(this.uploadsDir, path.basename(photoUrl));
    if (fs.existsSync(full)) {
      try {
        fs.unlinkSync(full);
      } catch {}
    }
  }
}

export function createDbAdapter({ isServerless = false } = {}) {
  if (isServerless || hasRedisConfig() || process.env.VERCEL === '1') {
    return new RedisDbAdapter();
  }
  return new LocalJsonDbAdapter();
}
