import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './auth.js';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const DB_TMP_PATH = path.join(DATA_DIR, 'db.json.tmp');
const DB_BAK_PATH = path.join(DATA_DIR, 'db.json.bak');

export function createSampleContestants() {
  const now = new Date().toISOString();
  return [
    {
      id: 'c-01',
      number: '01',
      name: 'Aanya Mehra',
      role: 'Evening Couture',
      lookTitle: 'Velvet Meridian',
      photoUrl: null,
      accentHex: '#6dd901',
      order: 1,
      active: true,
      isSample: true,
      manualRank: null,
      voteAdjustment: 0,
      forcedWinner: false,
      blockedFromWinning: false,
      blockedBehavior: 'exclude_top1',
      hideInResults: false,
      createdAt: now,
    },
    {
      id: 'c-02',
      number: '02',
      name: 'Kabir Khan',
      role: 'Tailored Menswear',
      lookTitle: 'Nocturne Drape',
      photoUrl: null,
      accentHex: '#b601f9',
      order: 2,
      active: true,
      isSample: true,
      manualRank: null,
      voteAdjustment: 0,
      forcedWinner: false,
      blockedFromWinning: false,
      blockedBehavior: 'exclude_top1',
      hideInResults: false,
      createdAt: now,
    },
    {
      id: 'c-03',
      number: '03',
      name: 'Zoya Shaikh',
      role: 'Bridal Fusion',
      lookTitle: 'Silver Zardozi',
      photoUrl: null,
      accentHex: '#6dd901',
      order: 3,
      active: true,
      isSample: true,
      manualRank: null,
      voteAdjustment: 0,
      forcedWinner: false,
      blockedFromWinning: false,
      blockedBehavior: 'exclude_top1',
      hideInResults: false,
      createdAt: now,
    },
    {
      id: 'c-04',
      number: '04',
      name: 'Rohan Kulkarni',
      role: 'Street Avant-Garde',
      lookTitle: 'Modular Trench',
      photoUrl: null,
      accentHex: '#00d9e8',
      order: 4,
      active: true,
      isSample: true,
      manualRank: null,
      voteAdjustment: 0,
      forcedWinner: false,
      blockedFromWinning: false,
      blockedBehavior: 'exclude_top1',
      hideInResults: false,
      createdAt: now,
    },
    {
      id: 'c-05',
      number: '05',
      name: 'Meera Joshi',
      role: 'Handloom Revival',
      lookTitle: 'Indigo Pleat',
      photoUrl: null,
      accentHex: '#b601f9',
      order: 5,
      active: true,
      isSample: true,
      manualRank: null,
      voteAdjustment: 0,
      forcedWinner: false,
      blockedFromWinning: false,
      blockedBehavior: 'exclude_top1',
      hideInResults: false,
      createdAt: now,
    },
    {
      id: 'c-06',
      number: '06',
      name: 'Arjun Verma',
      role: 'Runway Finale',
      lookTitle: 'Carbon Asymmetric',
      photoUrl: null,
      accentHex: '#6dd901',
      order: 6,
      active: true,
      isSample: true,
      manualRank: null,
      voteAdjustment: 0,
      forcedWinner: false,
      blockedFromWinning: false,
      blockedBehavior: 'exclude_top1',
      hideInResults: false,
      createdAt: now,
    },
  ];
}

function createInitialDb() {
  const defaultPassword = process.env.ADMIN_PASSWORD || 'gfd-admin-2026';
  const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

  return {
    version: 1,
    event: {
      brandName: 'Ghori Fashion Designer',
      shortName: 'GFD',
      title: 'Farewell Event & Fashion Show',
      subtitle: 'Official Audience Vote',
      batchLabel: 'October Batch Finale',
      venueLabel: 'Main Runway Stage',
    },
    timer: {
      status: 'waiting', // waiting | running | paused | ended
      durationSeconds: 300, // 5 minutes
      remainingMs: 300_000,
      startedAt: null,
      endsAt: null,
      endedAt: null,
    },
    settings: {
      minVotes: 2,
      maxVotes: 3,
      lockMode: 'strict_ip_device', // strict_ip_device | device_only | strict_all
      rankingMode: 'auto', // auto | manual
      resultsApproved: false,
      resultsApprovedAt: null,
      resultsLayout: 'full', // winner_only | podium | full
      publicCountMode: 'hidden', // hidden | raw | adjusted
      resultsMessage: 'Congratulations to all finalists of the Ghori Fashion Designer Farewell Fashion Show.',
      showBallotCountWhileVoting: false,
      publicUrlOverride: process.env.PUBLIC_URL || '',
    },
    admin: {
      passwordHash: hashPassword(defaultPassword),
      sessionSecret,
      sessionVersion: 1,
      usingDefaultPassword: !process.env.ADMIN_PASSWORD,
      updatedAt: new Date().toISOString(),
    },
    contestants: createSampleContestants(),
    ballots: [],
    blockedAttempts: [],
    auditLog: [],
  };
}

export class JsonStore {
  constructor() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    this.db = this._load();
    this._saveSync();
  }

  _load() {
    if (fs.existsSync(DB_PATH)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
        return this._normalize(parsed);
      } catch (err) {
        console.error('[store] Failed to read db.json, trying backup:', err.message);
        if (fs.existsSync(DB_BAK_PATH)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(DB_BAK_PATH, 'utf8'));
            return this._normalize(parsed);
          } catch (bakErr) {
            console.error('[store] Backup also unreadable:', bakErr.message);
          }
        }
      }
    }
    return createInitialDb();
  }

  _normalize(raw) {
    const base = createInitialDb();
    const merged = {
      ...base,
      ...raw,
      event: { ...base.event, ...(raw.event || {}) },
      timer: { ...base.timer, ...(raw.timer || {}) },
      settings: { ...base.settings, ...(raw.settings || {}) },
      admin: { ...base.admin, ...(raw.admin || {}) },
      contestants: Array.isArray(raw.contestants) ? raw.contestants : base.contestants,
      ballots: Array.isArray(raw.ballots) ? raw.ballots : [],
      blockedAttempts: Array.isArray(raw.blockedAttempts) ? raw.blockedAttempts : [],
      auditLog: Array.isArray(raw.auditLog) ? raw.auditLog : [],
    };
    if (process.env.SESSION_SECRET) {
      merged.admin.sessionSecret = process.env.SESSION_SECRET;
    }
    if (process.env.ADMIN_PASSWORD) {
      merged.admin.usingDefaultPassword = false;
    }
    return merged;
  }

  _saveSync() {
    const payload = JSON.stringify(this.db, null, 2);
    if (fs.existsSync(DB_PATH)) {
      try {
        fs.copyFileSync(DB_PATH, DB_BAK_PATH);
      } catch {
        // non-fatal
      }
    }
    fs.writeFileSync(DB_TMP_PATH, payload, 'utf8');
    fs.renameSync(DB_TMP_PATH, DB_PATH);
  }

  save() {
    this._saveSync();
  }

  logAdmin(action, detail = '') {
    this.db.auditLog.unshift({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      action,
      detail,
    });
    if (this.db.auditLog.length > 200) {
      this.db.auditLog.length = 200;
    }
  }

  logBlockedAttempt({ ip, voterCookieId, deviceToken, fingerprintHash, code, reason }) {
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
    if (this.db.blockedAttempts.length > 500) {
      this.db.blockedAttempts.length = 500;
    }
  }
}

export function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const text = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch (err) {
    console.warn('[env] Failed to parse .env:', err.message);
  }
}
