import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import QRCode from 'qrcode';
import {
  createSimpleRateLimiter,
  extractClientIp,
  hashPassword,
  isRequestSecure,
  parseCookies,
  serializeCookie,
  signPayload,
  verifyPassword,
  verifySignedPayload,
} from './auth.js';
import { createDbAdapter, hasRedisConfig } from './db-adapter.js';
import { computePublishedStandings, getTimerSnapshot, validateBallotSubmission } from './voting-engine.js';

const VOTER_COOKIE = 'gfd_vid';
const ADMIN_COOKIE = 'gfd_admin';

function generateBallotCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'GFD-';
  for (let i = 0; i < 6; i++) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

function csvCell(val) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}

function sanitizeDeviceToken(val) {
  if (!val || typeof val !== 'string') return '';
  const cleaned = val.trim().slice(0, 128);
  return /^[a-zA-Z0-9._:-]+$/.test(cleaned) ? cleaned : '';
}

function sanitizeFingerprint(val) {
  if (!val || typeof val !== 'string') return '';
  const cleaned = val.trim().slice(0, 128);
  return /^[a-fA-F0-9]+$/.test(cleaned) ? cleaned.toLowerCase() : '';
}

function getLanAddresses(isServerless) {
  if (isServerless) return [];
  const ifaces = os.networkInterfaces();
  const out = [];
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] || []) {
      if (info.family === 'IPv4' && !info.internal) {
        out.push(info.address);
      }
    }
  }
  return out;
}

function computePhase(timer, resultsApproved) {
  if (resultsApproved && timer.status !== 'running') return 'results';
  if (timer.status === 'ended') return 'awaiting_results';
  if (resultsApproved) return 'results';
  return timer.status;
}

function buildPublicPayload(meta, results, viewerMatch, participationCount, realtimeMode, now = Date.now()) {
  const timer = getTimerSnapshot(meta.timer, now);
  const activeContestants = [...meta.contestants]
    .filter((c) => c.active !== false)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((c) => ({
      id: c.id,
      number: c.number,
      name: c.name,
      role: c.role || '',
      lookTitle: c.lookTitle || '',
      photoUrl: c.photoUrl || null,
      accentHex: c.accentHex || null,
    }));

  const minVotes = Math.max(1, Number(meta.settings?.minVotes) || 2);
  const maxVotes = Math.max(minVotes, Number(meta.settings?.maxVotes) || 3);
  const resultsApproved = Boolean(meta.settings?.resultsApproved);

  return {
    seq: Number(meta.seq) || 1,
    realtimeMode,
    event: {
      brandName: meta.event?.brandName || 'Ghori Fashion Designer',
      shortName: meta.event?.shortName || 'GFD',
      title: meta.event?.title || 'Farewell Event & Fashion Show',
      subtitle: meta.event?.subtitle || 'Official Audience Vote',
      batchLabel: meta.event?.batchLabel || 'October Batch Finale',
      venueLabel: meta.event?.venueLabel || '',
      logoUrl: '/gfdlogo.png',
    },
    rules: {
      minVotes,
      maxVotes,
      effectiveMinVotes: activeContestants.length > 0 ? Math.min(minVotes, activeContestants.length) : minVotes,
      durationSeconds: timer.durationSeconds,
      oneVotePerPerson: true,
    },
    timer,
    phase: computePhase(timer, resultsApproved),
    resultsApproved,
    results: resultsApproved ? results : null,
    contestants: activeContestants,
    viewer: viewerMatch
      ? {
          hasVoted: true,
          matchedBy: viewerMatch.matchedBy,
          ballot: {
            ballotCode: viewerMatch.ballot.ballotCode,
            submittedAt: viewerMatch.ballot.submittedAt,
            contestantIds: viewerMatch.ballot.contestantIds,
          },
        }
      : {
          hasVoted: false,
          matchedBy: null,
          ballot: null,
        },
    ...(meta.settings?.showBallotCountWhileVoting && typeof participationCount === 'number'
      ? { participationCount }
      : {}),
  };
}

export function createApp({ mode = process.env.VERCEL === '1' ? 'serverless' : 'server', port = Number(process.env.PORT) || 3000 } = {}) {
  const isServerless = mode === 'serverless' || process.env.VERCEL === '1';
  const usePolling = isServerless || hasRedisConfig();
  const realtimeMode = usePolling && isServerless ? 'poll' : 'sse';
  const trustProxyEnv = String(process.env.TRUST_PROXY || (isServerless ? '1' : 'false')).toLowerCase();

  let adapter = null;
  let adapterInitError = null;
  try {
    adapter = createDbAdapter({ isServerless });
  } catch (err) {
    adapterInitError = err;
    console.error('[db] Initialization failed:', err.message);
  }

  const app = express();

  if (trustProxyEnv === 'true' || trustProxyEnv === '1') {
    app.set('trust proxy', 1);
  } else if (/^\d+$/.test(trustProxyEnv) && Number(trustProxyEnv) > 0) {
    app.set('trust proxy', Number(trustProxyEnv));
  } else {
    app.set('trust proxy', false);
  }

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  const loginLimiter = createSimpleRateLimiter({ windowMs: 15 * 60_000, max: 12 });
  const voteLimiter = createSimpleRateLimiter({ windowMs: 60_000, max: 40 });

  // SSE registry (active only in long-running server mode)
  const sseClients = new Set();

  async function broadcastRefresh(reason = 'update') {
    if (isServerless || !adapter) return;
    const meta = await adapter.getMeta();
    const timer = getTimerSnapshot(meta.timer);
    const payload = JSON.stringify({
      type: 'refresh',
      seq: meta.seq,
      reason,
      timer,
      resultsApproved: Boolean(meta.settings?.resultsApproved),
    });
    for (const res of sseClients) {
      try {
        res.write(`data: ${payload}\n\n`);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  // Guard API routes if Redis env vars are missing on Vercel
  const ensureDb = (req, res, next) => {
    if (!adapter) {
      return res.status(503).json({
        error:
          adapterInitError?.message ||
          'Database not configured. Link Upstash Redis in Vercel Storage/Marketplace and redeploy.',
      });
    }
    next();
  };

  function getOrIssueVoterCookieId(req, res, secret) {
    const cookies = parseCookies(req.headers.cookie);
    const raw = cookies[VOTER_COOKIE];
    if (raw) {
      const parsed = verifySignedPayload(raw, secret);
      if (parsed && typeof parsed.vid === 'string' && parsed.vid.length >= 16) {
        return parsed.vid;
      }
    }
    const newVid = crypto.randomUUID();
    const signed = signPayload({ vid: newVid, iat: Date.now() }, secret);
    res.append(
      'Set-Cookie',
      serializeCookie(VOTER_COOKIE, signed, {
        maxAge: 60 * 60 * 24 * 30,
        httpOnly: true,
        secure: isRequestSecure(req),
        sameSite: 'Lax',
      }),
    );
    return newVid;
  }

  function isAdminAuth(req, meta) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[ADMIN_COOKIE];
    if (!token) return false;
    const parsed = verifySignedPayload(token, meta.admin.sessionSecret);
    if (!parsed || parsed.role !== 'admin') return false;
    if (parsed.v !== meta.admin.sessionVersion) return false;
    if (!parsed.exp || Date.now() > parsed.exp) return false;
    return true;
  }

  function issueAdminCookie(req, res, meta) {
    const token = signPayload(
      {
        role: 'admin',
        v: meta.admin.sessionVersion,
        iat: Date.now(),
        exp: Date.now() + 1000 * 60 * 60 * 12,
      },
      meta.admin.sessionSecret,
    );
    res.append(
      'Set-Cookie',
      serializeCookie(ADMIN_COOKIE, token, {
        maxAge: 60 * 60 * 12,
        httpOnly: true,
        secure: isRequestSecure(req),
        sameSite: 'Lax',
      }),
    );
  }

  async function requireAdmin(req, res, next) {
    try {
      const meta = await adapter.getMeta();
      if (!isAdminAuth(req, meta)) {
        return res.status(401).json({ error: 'Admin authentication required.' });
      }
      req.gfdMeta = meta;
      next();
    } catch (err) {
      res.status(500).json({ error: err.message || 'Auth check failed.' });
    }
  }

  function getRequestOrigin(req) {
    const host = req.headers['x-forwarded-host'] || req.get('host') || `localhost:${port}`;
    const proto = isRequestSecure(req) ? 'https' : 'http';
    return `${proto}://${host}`;
  }

  async function buildAdminDashboard(req, metaIn = null) {
    const meta = metaIn || (await adapter.getMeta());
    await adapter.syncExpiredTimer(meta);
    const [ballots, blockedAttempts, auditLog] = await Promise.all([
      adapter.getBallots(),
      adapter.getBlockedAttempts(150),
      adapter.getAuditLog(80),
    ]);
    const blockedCount = await adapter.getBlockedCount();

    const computed = computePublishedStandings(meta.contestants, ballots, meta.settings);
    const byId = new Map(meta.contestants.map((c) => [c.id, c]));

    const fpCounts = new Map();
    for (const b of ballots) {
      if (b.fingerprintHash) {
        fpCounts.set(b.fingerprintHash, (fpCounts.get(b.fingerprintHash) || 0) + 1);
      }
    }

    const enrichedBallots = ballots.map((b) => ({
      id: b.id,
      ballotCode: b.ballotCode,
      ip: b.ip,
      submittedAt: b.submittedAt,
      contestantIds: b.contestantIds,
      contestantNames: (b.contestantIds || []).map((id) => byId.get(id)?.name || 'Removed'),
      deviceTokenShort: b.deviceToken ? crypto.createHash('sha256').update(b.deviceToken).digest('hex').slice(0, 8) : null,
      fingerprintShort: b.fingerprintHash ? b.fingerprintHash.slice(0, 10) : null,
      sharedFingerprintFlag: b.fingerprintHash ? (fpCounts.get(b.fingerprintHash) || 0) > 1 : false,
      userAgent: b.userAgent || '',
    }));

    const uniqueIps = new Set(ballots.map((b) => b.ip).filter((ip) => ip && ip !== 'unknown'));
    const lanIps = getLanAddresses(isServerless);
    const origin = getRequestOrigin(req);
    const suggestedUrls = [];
    if (meta.settings.publicUrlOverride) suggestedUrls.push(meta.settings.publicUrlOverride);
    if (!suggestedUrls.includes(origin)) suggestedUrls.push(origin);
    for (const ip of lanIps) {
      const candidate = `http://${ip}:${port}`;
      if (!suggestedUrls.includes(candidate)) suggestedUrls.push(candidate);
    }

    return {
      storageKind: adapter.kind,
      event: meta.event,
      timer: getTimerSnapshot(meta.timer),
      settings: meta.settings,
      usingDefaultPassword: Boolean(meta.admin.usingDefaultPassword),
      stats: {
        totalBallots: computed.totalBallots,
        totalVotesCast: computed.totalVotesCast,
        uniqueIps: uniqueIps.size,
        blockedAttempts: blockedCount,
        activeContestants: meta.contestants.filter((c) => c.active !== false).length,
        sampleCount: meta.contestants.filter((c) => c.isSample).length,
        connectedClients: isServerless ? null : sseClients.size,
        flaggedBallots: enrichedBallots.filter((b) => b.sharedFingerprintFlag).length,
      },
      contestants: computed.contestants,
      rawRanked: computed.rawRanked,
      publishedPreview: {
        rankingMode: computed.rankingMode,
        winner: computed.winner,
        standings: computed.standings,
        hiddenFromResults: computed.hiddenFromResults,
        warnings: computed.warnings,
      },
      ballots: enrichedBallots,
      blockedAttempts,
      auditLog,
      network: {
        port,
        isServerless,
        trustProxy: Boolean(app.get('trust proxy')),
        lanIps,
        suggestedUrls,
        defaultQrUrl: meta.settings.publicUrlOverride || (lanIps[0] ? `http://${lanIps[0]}:${port}` : origin),
      },
    };
  }

  // Wrap async route handlers cleanly for Express 5
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // Local uploads static serving (only relevant for local adapter)
  if (!isServerless && adapter?.kind === 'local') {
    app.use(
      '/uploads',
      express.static(adapter.uploadsDir, {
        index: false,
        dotfiles: 'ignore',
        maxAge: '7d',
        setHeaders: (res) => {
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Security-Policy', "default-src 'none'");
        },
      }),
    );
  }

  // ---------- PHOTO STREAM FROM REDIS ----------
  app.get(
    '/api/photo/:id',
    ensureDb,
    wrap(async (req, res) => {
      const photo = await adapter.getPhoto(String(req.params.id || ''));
      if (!photo) return res.status(404).end();
      res.setHeader('Content-Type', photo.mime);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(photo.buffer);
    }),
  );

  // ---------- REALTIME SYNC ----------
  app.get('/api/events', ensureDb, (req, res) => {
    if (isServerless) {
      return res.status(204).end();
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    adapter
      .getMeta()
      .then((meta) => {
        res.write(
          `data: ${JSON.stringify({
            type: 'connected',
            seq: meta.seq,
            timer: getTimerSnapshot(meta.timer),
            resultsApproved: Boolean(meta.settings?.resultsApproved),
          })}\n\n`,
        );
      })
      .catch(() => {});

    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
  });

  // Ultra-lightweight sync ping for Vercel polling (reads ONLY gfd:meta!)
  app.get(
    '/api/pulse',
    ensureDb,
    wrap(async (req, res) => {
      const meta = await adapter.getMeta();
      await adapter.syncExpiredTimer(meta);
      const timer = getTimerSnapshot(meta.timer);
      const resultsApproved = Boolean(meta.settings?.resultsApproved);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        seq: Number(meta.seq) || 1,
        timer,
        phase: computePhase(timer, resultsApproved),
        resultsApproved,
        serverNow: Date.now(),
      });
    }),
  );

  // ---------- PUBLIC STATE ----------
  app.get(
    '/api/state',
    ensureDb,
    wrap(async (req, res) => {
      const meta = await adapter.getMeta();
      await adapter.syncExpiredTimer(meta);
      const ip = extractClientIp(req, { isServerless });
      const voterCookieId = getOrIssueVoterCookieId(req, res, meta.admin.sessionSecret);
      const deviceToken = sanitizeDeviceToken(req.headers['x-device-token'] || req.query.deviceToken);
      const fingerprintHash = sanitizeFingerprint(req.headers['x-device-fp'] || req.query.fp);

      const [viewerMatch, results, participationCount] = await Promise.all([
        adapter.findViewerBallot(meta, { ip, voterCookieId, deviceToken, fingerprintHash }),
        meta.settings?.resultsApproved ? adapter.getPublicResults(meta) : Promise.resolve(null),
        meta.settings?.showBallotCountWhileVoting ? adapter.getBallotCount() : Promise.resolve(undefined),
      ]);

      res.setHeader('Cache-Control', 'no-store');
      res.json(buildPublicPayload(meta, results, viewerMatch, participationCount, realtimeMode));
    }),
  );

  // ---------- VOTE SUBMISSION ----------
  app.post(
    '/api/vote',
    ensureDb,
    wrap(async (req, res) => {
      const ip = extractClientIp(req, { isServerless });
      const rl = voteLimiter.check(ip);
      if (!rl.allowed) {
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: `Too many attempts. Please wait ${rl.retryAfterSec}s before trying again.`,
        });
      }

      const meta = await adapter.getMeta();
      await adapter.syncExpiredTimer(meta);

      const voterCookieId = getOrIssueVoterCookieId(req, res, meta.admin.sessionSecret);
      const deviceToken = sanitizeDeviceToken(req.body?.deviceToken || req.headers['x-device-token']);
      const fingerprintHash = sanitizeFingerprint(req.body?.fingerprintHash || req.headers['x-device-fp']);
      const contestantIds = req.body?.contestantIds;

      // Validate timer + selection bounds + unique contestant IDs + active status
      const check = validateBallotSubmission({
        db: { timer: meta.timer, settings: meta.settings, contestants: meta.contestants, ballots: [] },
        contestantIds,
        ip,
        voterCookieId,
        deviceToken,
        fingerprintHash,
      });

      if (!check.ok) {
        if (check.code === 'VOTING_CLOSED' || check.code === 'DUPLICATE_CONTESTANT') {
          await adapter.logBlockedAttempt({
            ip,
            voterCookieId,
            deviceToken,
            fingerprintHash,
            code: check.code,
            reason: check.reason,
          });
        }
        return res.status(check.status).json({
          code: check.code,
          error: check.message,
        });
      }

      const ballot = {
        id: crypto.randomUUID(),
        ballotCode: generateBallotCode(),
        contestantIds: check.contestantIds,
        ip,
        voterCookieId,
        deviceToken: deviceToken || null,
        fingerprintHash: fingerprintHash || null,
        fingerprintSuspicious: false,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 220),
        submittedAt: new Date().toISOString(),
      };

      // ATOMIC duplicate check + insert (Lua script on Redis, sync section locally)
      const saveResult = await adapter.submitBallotAtomic(meta, ballot);
      if (!saveResult.ok) {
        const labelMap = {
          ip: 'Your IP address has already submitted a ballot for this event.',
          cookie: 'This browser has already submitted a ballot for this event.',
          device: 'This device has already submitted a ballot for this event.',
          fingerprint: 'A matching device signature has already submitted a ballot for this event.',
        };
        await adapter.logBlockedAttempt({
          ip,
          voterCookieId,
          deviceToken,
          fingerprintHash,
          code: 'DUPLICATE_VOTER',
          reason: `Matched existing ballot ${saveResult.existingBallot?.ballotCode || ''} by ${saveResult.matchedBy}`,
        });
        return res.status(409).json({
          code: 'DUPLICATE_VOTER',
          error: labelMap[saveResult.matchedBy] || 'You have already voted. Duplicate votes are not allowed.',
          ...(saveResult.existingBallot
            ? {
                ballot: {
                  ballotCode: saveResult.existingBallot.ballotCode,
                  submittedAt: saveResult.existingBallot.submittedAt,
                  contestantIds: saveResult.existingBallot.contestantIds,
                },
              }
            : {}),
        });
      }

      const participationCount = meta.settings?.showBallotCountWhileVoting
        ? await adapter.getBallotCount()
        : undefined;
      const results = meta.settings?.resultsApproved ? await adapter.getPublicResults(meta) : null;

      res.status(201).json({
        ok: true,
        ballot: {
          ballotCode: ballot.ballotCode,
          submittedAt: ballot.submittedAt,
          contestantIds: ballot.contestantIds,
        },
        state: buildPublicPayload(meta, results, { ballot, matchedBy: 'cookie' }, participationCount, realtimeMode),
      });

      if (meta.settings?.showBallotCountWhileVoting) {
        broadcastRefresh('vote').catch(() => {});
      }
    }),
  );

  // ---------- ADMIN AUTH ----------
  app.get(
    '/api/admin/me',
    ensureDb,
    wrap(async (req, res) => {
      const meta = await adapter.getMeta();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        authenticated: isAdminAuth(req, meta),
        usingDefaultPassword: Boolean(meta.admin.usingDefaultPassword),
      });
    }),
  );

  app.post(
    '/api/admin/login',
    ensureDb,
    wrap(async (req, res) => {
      const ip = extractClientIp(req, { isServerless });
      const rl = loginLimiter.check(ip);
      if (!rl.allowed) {
        return res.status(429).json({
          error: `Too many login attempts. Please wait ${Math.ceil(rl.retryAfterSec / 60)} min.`,
        });
      }

      const meta = await adapter.getMeta();
      const password = String(req.body?.password || '');
      const envPass = process.env.ADMIN_PASSWORD;
      let ok = false;
      if (envPass) {
        const a = Buffer.from(password);
        const b = Buffer.from(envPass);
        ok = a.length === b.length && crypto.timingSafeEqual(a, b);
        if (!ok && meta.admin.customPasswordSet === true && verifyPassword(password, meta.admin.passwordHash)) {
          ok = true;
        }
      } else {
        ok = verifyPassword(password, meta.admin.passwordHash);
      }

      if (!ok) {
        return res.status(401).json({ error: 'Incorrect admin password.' });
      }

      loginLimiter.reset(ip);
      issueAdminCookie(req, res, meta);
      await adapter.logAdmin('ADMIN_LOGIN', `Signed in from ${ip}`);
      res.json({
        ok: true,
        usingDefaultPassword: Boolean(meta.admin.usingDefaultPassword),
      });
    }),
  );

  app.post('/api/admin/logout', (req, res) => {
    res.append(
      'Set-Cookie',
      serializeCookie(ADMIN_COOKIE, '', {
        maxAge: 0,
        httpOnly: true,
        secure: isRequestSecure(req),
        sameSite: 'Lax',
      }),
    );
    res.json({ ok: true });
  });

  // ---------- PROTECTED ADMIN API ----------
  app.get(
    '/api/admin/dashboard',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await buildAdminDashboard(req, req.gfdMeta));
    }),
  );

  app.get(
    '/api/admin/qr',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const lanIps = getLanAddresses(isServerless);
      const origin = getRequestOrigin(req);
      const rawUrl = String(
        req.query.url ||
          meta.settings.publicUrlOverride ||
          (lanIps[0] ? `http://${lanIps[0]}:${port}` : origin),
      ).trim();

      if (!/^https?:\/\//i.test(rawUrl)) {
        return res.status(400).json({ error: 'QR URL must start with http:// or https://' });
      }

      const svg = await QRCode.toString(rawUrl, {
        type: 'svg',
        margin: 2,
        errorCorrectionLevel: 'H',
        color: { dark: '#09090b', light: '#f5f5f0' },
      });
      const pngDataUrl = await QRCode.toDataURL(rawUrl, {
        width: 1024,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: { dark: '#09090b', light: '#f5f5f0' },
      });

      res.json({ url: rawUrl, svg, pngDataUrl });
    }),
  );

  app.post(
    '/api/admin/timer',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      await adapter.syncExpiredTimer(meta);
      const action = String(req.body?.action || '').trim();
      const now = Date.now();
      const t = meta.timer;

      switch (action) {
        case 'start': {
          const dur = Number(req.body?.durationSeconds) || t.durationSeconds || 300;
          const clamped = Math.max(15, Math.min(3600, Math.round(dur)));
          t.durationSeconds = clamped;
          t.status = 'running';
          t.startedAt = now;
          t.endsAt = now + clamped * 1000;
          t.remainingMs = clamped * 1000;
          t.endedAt = null;
          meta.settings.resultsApproved = false;
          meta.settings.resultsApprovedAt = null;
          await adapter.invalidateResultsCache();
          await adapter.logAdmin('TIMER_START', `Started ${Math.floor(clamped / 60)}m ${clamped % 60}s voting window`);
          break;
        }
        case 'pause': {
          if (t.status !== 'running') return res.status(400).json({ error: 'Timer is not currently running.' });
          t.remainingMs = Math.max(0, (t.endsAt || now) - now);
          t.endsAt = null;
          t.status = 'paused';
          await adapter.logAdmin('TIMER_PAUSE', `Paused with ${Math.ceil(t.remainingMs / 1000)}s left`);
          break;
        }
        case 'resume': {
          if (t.status !== 'paused') return res.status(400).json({ error: 'Timer is not paused.' });
          const rem = Math.max(1000, t.remainingMs || 60_000);
          t.status = 'running';
          t.endsAt = now + rem;
          t.remainingMs = rem;
          t.endedAt = null;
          await adapter.logAdmin('TIMER_RESUME', `Resumed with ${Math.ceil(rem / 1000)}s left`);
          break;
        }
        case 'extend': {
          const addSec = Math.max(-300, Math.min(1800, Math.round(Number(req.body?.seconds) || 60)));
          if (t.status === 'running' && t.endsAt) {
            t.endsAt = Math.max(now + 1000, t.endsAt + addSec * 1000);
            t.remainingMs = Math.max(0, t.endsAt - now);
          } else if (t.status === 'paused') {
            t.remainingMs = Math.max(1000, (t.remainingMs || 0) + addSec * 1000);
          } else {
            t.durationSeconds = Math.max(15, Math.min(3600, (t.durationSeconds || 300) + addSec));
            t.remainingMs = t.durationSeconds * 1000;
          }
          await adapter.logAdmin('TIMER_ADJUST', `Adjusted timer by ${addSec >= 0 ? '+' : ''}${addSec}s`);
          break;
        }
        case 'set_duration': {
          const dur = Math.max(15, Math.min(3600, Math.round(Number(req.body?.durationSeconds) || 300)));
          t.durationSeconds = dur;
          if (t.status === 'waiting' || t.status === 'ended') t.remainingMs = dur * 1000;
          await adapter.logAdmin('TIMER_DURATION', `Set default timer to ${Math.floor(dur / 60)}m ${dur % 60}s`);
          break;
        }
        case 'end': {
          t.status = 'ended';
          t.remainingMs = 0;
          t.endsAt = null;
          t.endedAt = now;
          await adapter.logAdmin('TIMER_END', 'Admin ended voting early; result window opened');
          break;
        }
        case 'reset': {
          const dur = Number(req.body?.durationSeconds) || t.durationSeconds || 300;
          t.durationSeconds = Math.max(15, Math.min(3600, Math.round(dur)));
          t.status = 'waiting';
          t.remainingMs = t.durationSeconds * 1000;
          t.startedAt = null;
          t.endsAt = null;
          t.endedAt = null;
          await adapter.logAdmin('TIMER_RESET', `Reset timer to ${Math.floor(t.durationSeconds / 60)}m ${t.durationSeconds % 60}s (waiting)`);
          break;
        }
        default:
          return res.status(400).json({ error: 'Unknown timer action.' });
      }

      await adapter.saveMeta(meta, true);
      await broadcastRefresh(`timer_${action}`);
      res.json(await buildAdminDashboard(req, meta));
    }),
  );

  app.post(
    '/api/admin/contestants',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const name = String(req.body?.name || '').trim().slice(0, 80);
      if (!name) return res.status(400).json({ error: 'Contestant name is required.' });

      const nextOrder =
        meta.contestants.length > 0
          ? Math.max(...meta.contestants.map((c) => Number(c.order) || 0)) + 1
          : 1;
      const rawNumber = String(req.body?.number || String(nextOrder).padStart(2, '0')).trim().slice(0, 12);

      let photoUrl = null;
      if (req.body?.photoDataUrl) {
        photoUrl = await adapter.savePhoto(req.body.photoDataUrl);
      } else if (req.body?.photoUrl && /^https?:\/\//i.test(String(req.body.photoUrl).trim())) {
        photoUrl = String(req.body.photoUrl).trim().slice(0, 500);
      }

      const contestant = {
        id: `c-${crypto.randomUUID().slice(0, 8)}`,
        number: rawNumber,
        name,
        role: String(req.body?.role || '').trim().slice(0, 80),
        lookTitle: String(req.body?.lookTitle || '').trim().slice(0, 80),
        photoUrl,
        accentHex: ['#6dd901', '#b601f9', '#00d9e8'].includes(req.body?.accentHex) ? req.body.accentHex : '#6dd901',
        order: Number.isFinite(Number(req.body?.order)) ? Number(req.body.order) : nextOrder,
        active: req.body?.active !== false,
        isSample: false,
        manualRank: null,
        voteAdjustment: 0,
        forcedWinner: false,
        blockedFromWinning: false,
        blockedBehavior: 'exclude_top1',
        hideInResults: false,
        createdAt: new Date().toISOString(),
      };

      meta.contestants.push(contestant);
      await adapter.invalidateResultsCache();
      await adapter.saveMeta(meta, true);
      await adapter.logAdmin('CONTESTANT_ADD', `Added #${contestant.number} ${contestant.name}`);
      await broadcastRefresh('contestants');
      res.status(201).json(await buildAdminDashboard(req, meta));
    }),
  );

  app.put(
    '/api/admin/contestants/:id',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const c = meta.contestants.find((item) => item.id === req.params.id);
      if (!c) return res.status(404).json({ error: 'Contestant not found.' });

      const body = req.body || {};
      if (typeof body.name === 'string') {
        const trimmed = body.name.trim().slice(0, 80);
        if (!trimmed) return res.status(400).json({ error: 'Contestant name cannot be empty.' });
        c.name = trimmed;
        c.isSample = false;
      }
      if (typeof body.number === 'string') c.number = body.number.trim().slice(0, 12) || c.number;
      if (typeof body.role === 'string') c.role = body.role.trim().slice(0, 80);
      if (typeof body.lookTitle === 'string') c.lookTitle = body.lookTitle.trim().slice(0, 80);
      if (typeof body.accentHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accentHex)) c.accentHex = body.accentHex;
      if (Number.isFinite(Number(body.order))) c.order = Number(body.order);
      if (typeof body.active === 'boolean') c.active = body.active;
      if (typeof body.hideInResults === 'boolean') c.hideInResults = body.hideInResults;

      if (body.removePhoto === true) {
        await adapter.deletePhoto(c.photoUrl);
        c.photoUrl = null;
      } else if (body.photoDataUrl) {
        const nextUrl = await adapter.savePhoto(body.photoDataUrl);
        await adapter.deletePhoto(c.photoUrl);
        c.photoUrl = nextUrl;
      } else if (typeof body.photoUrl === 'string') {
        const u = body.photoUrl.trim();
        if (!u) {
          await adapter.deletePhoto(c.photoUrl);
          c.photoUrl = null;
        } else if (/^(https?:\/\/|\/uploads\/|\/api\/photo\/)/i.test(u)) {
          c.photoUrl = u.slice(0, 500);
        }
      }

      if (body.manualRank === null || body.manualRank === '') {
        c.manualRank = null;
      } else if (body.manualRank !== undefined && Number.isFinite(Number(body.manualRank))) {
        c.manualRank = Math.max(1, Math.round(Number(body.manualRank)));
      }

      if (body.voteAdjustment !== undefined && Number.isFinite(Number(body.voteAdjustment))) {
        c.voteAdjustment = Math.max(-9999, Math.min(9999, Math.round(Number(body.voteAdjustment))));
      }

      if (typeof body.blockedBehavior === 'string' && ['exclude_top1', 'exclude_podium', 'push_bottom'].includes(body.blockedBehavior)) {
        c.blockedBehavior = body.blockedBehavior;
      }

      if (typeof body.blockedFromWinning === 'boolean') {
        c.blockedFromWinning = body.blockedFromWinning;
        if (c.blockedFromWinning) c.forcedWinner = false;
      }

      if (typeof body.forcedWinner === 'boolean') {
        if (body.forcedWinner) {
          for (const other of meta.contestants) other.forcedWinner = false;
          c.forcedWinner = true;
          c.blockedFromWinning = false;
        } else {
          c.forcedWinner = false;
        }
      }

      await adapter.invalidateResultsCache();
      await adapter.saveMeta(meta, true);
      await adapter.logAdmin('CONTESTANT_UPDATE', `Updated #${c.number} ${c.name}`);
      await broadcastRefresh('contestants');
      res.json(await buildAdminDashboard(req, meta));
    }),
  );

  app.delete(
    '/api/admin/contestants/:id',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const idx = meta.contestants.findIndex((item) => item.id === req.params.id);
      if (idx === -1) return res.status(404).json({ error: 'Contestant not found.' });
      const [removed] = meta.contestants.splice(idx, 1);
      await adapter.deletePhoto(removed.photoUrl);
      await adapter.invalidateResultsCache();
      await adapter.saveMeta(meta, true);
      await adapter.logAdmin('CONTESTANT_DELETE', `Removed #${removed.number} ${removed.name}`);
      await broadcastRefresh('contestants');
      res.json(await buildAdminDashboard(req, meta));
    }),
  );

  app.post(
    '/api/admin/contestants/clear-samples',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const toDelete = meta.contestants.filter((c) => c.isSample);
      for (const c of toDelete) await adapter.deletePhoto(c.photoUrl);
      meta.contestants = meta.contestants.filter((c) => !c.isSample);
      await adapter.invalidateResultsCache();
      await adapter.saveMeta(meta, true);
      await adapter.logAdmin('CLEAR_SAMPLES', `Removed ${toDelete.length} sample contestants`);
      await broadcastRefresh('contestants');
      res.json(await buildAdminDashboard(req, meta));
    }),
  );

  app.put(
    '/api/admin/results-control',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const body = req.body || {};
      const s = meta.settings;

      if (body.rankingMode === 'auto' || body.rankingMode === 'manual') s.rankingMode = body.rankingMode;
      if (['winner_only', 'podium', 'full'].includes(body.resultsLayout)) s.resultsLayout = body.resultsLayout;
      if (['hidden', 'raw', 'adjusted'].includes(body.publicCountMode)) s.publicCountMode = body.publicCountMode;
      if (typeof body.resultsMessage === 'string') s.resultsMessage = body.resultsMessage.trim().slice(0, 300);

      if (typeof body.forcedWinnerId === 'string' || body.forcedWinnerId === null) {
        for (const c of meta.contestants) {
          c.forcedWinner = Boolean(body.forcedWinnerId && c.id === body.forcedWinnerId);
          if (c.forcedWinner) c.blockedFromWinning = false;
        }
      }

      if (Array.isArray(body.overrides)) {
        const byId = new Map(meta.contestants.map((c) => [c.id, c]));
        for (const ov of body.overrides) {
          const c = byId.get(ov.id);
          if (!c) continue;
          if (ov.manualRank === null || ov.manualRank === '') {
            c.manualRank = null;
          } else if (ov.manualRank !== undefined && Number.isFinite(Number(ov.manualRank))) {
            c.manualRank = Math.max(1, Math.round(Number(ov.manualRank)));
          }
          if (ov.voteAdjustment !== undefined && Number.isFinite(Number(ov.voteAdjustment))) {
            c.voteAdjustment = Math.max(-9999, Math.min(9999, Math.round(Number(ov.voteAdjustment))));
          }
          if (typeof ov.blockedFromWinning === 'boolean') {
            c.blockedFromWinning = ov.blockedFromWinning;
            if (c.blockedFromWinning) c.forcedWinner = false;
          }
          if (['exclude_top1', 'exclude_podium', 'push_bottom'].includes(ov.blockedBehavior)) {
            c.blockedBehavior = ov.blockedBehavior;
          }
          if (typeof ov.hideInResults === 'boolean') c.hideInResults = ov.hideInResults;
        }
      }

      await adapter.invalidateResultsCache();
      await adapter.saveMeta(meta, true);
      await adapter.logAdmin('RESULTS_CONFIG', `Updated ranking & display rules (mode: ${s.rankingMode})`);
      await broadcastRefresh('results_config');
      res.json(await buildAdminDashboard(req, meta));
    }),
  );

  app.post(
    '/api/admin/results/approve',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const s = meta.settings;
      if (typeof req.body?.resultsMessage === 'string') s.resultsMessage = req.body.resultsMessage.trim().slice(0, 300);
      if (['winner_only', 'podium', 'full'].includes(req.body?.resultsLayout)) s.resultsLayout = req.body.resultsLayout;
      if (['hidden', 'raw', 'adjusted'].includes(req.body?.publicCountMode)) s.publicCountMode = req.body.publicCountMode;
      s.resultsApproved = true;
      s.resultsApprovedAt = new Date().toISOString();

      await adapter.invalidateResultsCache();
      await adapter.saveMeta(meta, true);
      const ballots = await adapter.getBallots();
      const computed = computePublishedStandings(meta.contestants, ballots, s);
      await adapter.logAdmin(
        'RESULTS_APPROVED',
        `Approved & published results (Winner: ${computed.winner ? computed.winner.name : 'None'})`,
      );
      await broadcastRefresh('results_approved');
      res.json(await buildAdminDashboard(req, meta));
    }),
  );

  app.post(
    '/api/admin/results/unpublish',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      meta.settings.resultsApproved = false;
      meta.settings.resultsApprovedAt = null;
      await adapter.invalidateResultsCache();
      await adapter.saveMeta(meta, true);
      await adapter.logAdmin('RESULTS_UNPUBLISHED', 'Held results back from public display');
      await broadcastRefresh('results_unpublished');
      res.json(await buildAdminDashboard(req, meta));
    }),
  );

  app.put(
    '/api/admin/settings',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const body = req.body || {};
      const ev = meta.event;
      const s = meta.settings;

      if (typeof body.brandName === 'string' && body.brandName.trim()) ev.brandName = body.brandName.trim().slice(0, 80);
      if (typeof body.shortName === 'string' && body.shortName.trim()) ev.shortName = body.shortName.trim().slice(0, 12);
      if (typeof body.title === 'string' && body.title.trim()) ev.title = body.title.trim().slice(0, 100);
      if (typeof body.subtitle === 'string') ev.subtitle = body.subtitle.trim().slice(0, 100);
      if (typeof body.batchLabel === 'string') ev.batchLabel = body.batchLabel.trim().slice(0, 60);
      if (typeof body.venueLabel === 'string') ev.venueLabel = body.venueLabel.trim().slice(0, 80);

      if (Number.isFinite(Number(body.minVotes))) s.minVotes = Math.max(1, Math.min(10, Math.round(Number(body.minVotes))));
      if (Number.isFinite(Number(body.maxVotes))) s.maxVotes = Math.max(s.minVotes, Math.min(10, Math.round(Number(body.maxVotes))));
      if (['strict_ip_device', 'device_only', 'strict_all'].includes(body.lockMode)) s.lockMode = body.lockMode;
      if (typeof body.showBallotCountWhileVoting === 'boolean') s.showBallotCountWhileVoting = body.showBallotCountWhileVoting;
      if (typeof body.publicUrlOverride === 'string') {
        const val = body.publicUrlOverride.trim();
        if (!val || /^https?:\/\//i.test(val)) s.publicUrlOverride = val.slice(0, 240);
      }

      await adapter.saveMeta(meta, true);
      await adapter.logAdmin('SETTINGS_UPDATE', `Updated event/voting settings (lockMode: ${s.lockMode})`);
      await broadcastRefresh('settings');
      res.json(await buildAdminDashboard(req, meta));
    }),
  );

  app.put(
    '/api/admin/password',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
      const envPass = process.env.ADMIN_PASSWORD;
      const currentValid =
        verifyPassword(currentPassword, meta.admin.passwordHash) ||
        Boolean(envPass && currentPassword === envPass);
      if (!currentValid) {
        return res.status(403).json({ error: 'Current password is incorrect.' });
      }
      meta.admin.passwordHash = hashPassword(newPassword);
      meta.admin.customPasswordSet = true;
      meta.admin.usingDefaultPassword = false;
      meta.admin.sessionVersion = (meta.admin.sessionVersion || 1) + 1;
      meta.admin.updatedAt = new Date().toISOString();
      await adapter.saveMeta(meta, false);
      await adapter.logAdmin('PASSWORD_CHANGED', 'Admin password updated; previous sessions invalidated');
      issueAdminCookie(req, res, meta);
      res.json({ ok: true });
    }),
  );

  app.delete(
    '/api/admin/ballots/:id',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const removed = await adapter.deleteBallot(req.params.id);
      if (!removed) return res.status(404).json({ error: 'Ballot not found.' });
      await adapter.logAdmin('BALLOT_VOIDED', `Voided ballot ${removed.ballotCode} (${removed.ip})`);
      await broadcastRefresh('ballot_voided');
      res.json(await buildAdminDashboard(req, meta));
    }),
  );

  app.post(
    '/api/admin/votes/reset',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      if (req.body?.confirm !== 'RESET') {
        return res.status(400).json({ error: 'Type RESET to confirm clearing all votes.' });
      }
      const cleared = await adapter.resetVotes(meta);
      await adapter.logAdmin('VOTES_RESET', `Cleared ${cleared} ballots and blocked attempt logs`);
      await broadcastRefresh('votes_reset');
      res.json(await buildAdminDashboard(req, meta));
    }),
  );

  app.get(
    '/api/admin/export.csv',
    ensureDb,
    requireAdmin,
    wrap(async (req, res) => {
      const meta = req.gfdMeta;
      const ballots = await adapter.getBallots();
      const computed = computePublishedStandings(meta.contestants, ballots, meta.settings);
      const byId = new Map(meta.contestants.map((c) => [c.id, c]));

      const lines = [];
      lines.push(
        ['SECTION', 'PUBLISHED_RANK', 'RAW_RANK', 'NUMBER', 'NAME', 'ROLE', 'ACCURATE_RAW_VOTES', 'ADJUSTMENT', 'DISPLAY_VOTES', 'FORCED_WINNER', 'BLOCKED_FROM_WINNING', 'HIDDEN_IN_RESULTS']
          .map(csvCell)
          .join(','),
      );
      for (const s of computed.standings) {
        lines.push(
          [
            'STANDINGS',
            s.publishedRank,
            s.rawRank,
            s.number,
            s.name,
            s.role,
            s.rawVotes,
            s.voteAdjustment || 0,
            s.adjustedVotes,
            s.forcedWinner ? 'YES' : 'NO',
            s.blockedFromWinning ? 'YES' : 'NO',
            s.hideInResults ? 'YES' : 'NO',
          ]
            .map(csvCell)
            .join(','),
        );
      }
      lines.push('');
      lines.push(['BALLOT_CODE', 'SUBMITTED_AT', 'IP_ADDRESS', 'CONTESTANTS', 'SUSPICIOUS_SHARED_FP'].map(csvCell).join(','));
      for (const b of ballots) {
        lines.push(
          [
            b.ballotCode,
            b.submittedAt,
            b.ip,
            (b.contestantIds || []).map((id) => byId.get(id)?.name || id).join(' | '),
            b.fingerprintSuspicious ? 'YES' : 'NO',
          ]
            .map(csvCell)
            .join(','),
        );
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="gfd-voting-export.csv"');
      res.send(lines.join('\r\n'));
    }),
  );

  // Static serving in local/VPS server mode (Vercel serves dist/ directly via CDN)
  if (!isServerless) {
    const distDir = path.resolve(process.cwd(), 'dist');
    const publicDir = path.resolve(process.cwd(), 'public');
    if (fs.existsSync(distDir)) app.use(express.static(distDir, { index: false, maxAge: '1h' }));
    if (fs.existsSync(publicDir)) app.use(express.static(publicDir, { index: false, maxAge: '1h' }));

    app.use((req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API route not found.' });
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache');
        return res.sendFile(indexHtml);
      }
      res
        .status(503)
        .type('html')
        .send('<h1>Frontend not built yet</h1><p>Run <code>npm run build</code> first, then <code>npm start</code>.</p>');
    });
  } else {
    app.use((req, res) => {
      res.status(404).json({ error: 'API route not found.' });
    });
  }

  // Error handler
  app.use((err, req, res, _next) => {
    console.error('[server-error]', err);
    if (res.headersSent) return;
    res.status(400).json({ error: err?.message || 'Unexpected server error.' });
  });

  return { app, adapter, broadcastRefresh, sseClients };
}
