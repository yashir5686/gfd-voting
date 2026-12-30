export function getTimerSnapshot(timer, now = Date.now()) {
  if (!timer) {
    return {
      status: 'waiting',
      durationSeconds: 300,
      remainingMs: 300_000,
      startedAt: null,
      endsAt: null,
      serverNow: now,
    };
  }
  let status = timer.status || 'waiting';
  let remainingMs = typeof timer.remainingMs === 'number' ? timer.remainingMs : (timer.durationSeconds || 300) * 1000;

  if (status === 'running' && timer.endsAt) {
    remainingMs = Math.max(0, timer.endsAt - now);
    if (remainingMs <= 0) {
      status = 'ended';
      remainingMs = 0;
    }
  } else if (status === 'ended') {
    remainingMs = 0;
  }

  return {
    status,
    durationSeconds: timer.durationSeconds || 300,
    remainingMs,
    startedAt: timer.startedAt || null,
    endsAt: status === 'running' ? timer.endsAt : null,
    endedAt: timer.endedAt || (status === 'ended' ? timer.endsAt || now : null),
    serverNow: now,
  };
}

export function computeRawTally(contestants, ballots) {
  const counts = new Map();
  for (const c of contestants) {
    counts.set(c.id, 0);
  }
  let totalVotesCast = 0;
  for (const b of ballots) {
    const unique = new Set(Array.isArray(b.contestantIds) ? b.contestantIds : []);
    for (const cid of unique) {
      if (counts.has(cid)) {
        counts.set(cid, counts.get(cid) + 1);
        totalVotesCast += 1;
      }
    }
  }

  const totalBallots = ballots.length;
  const rows = contestants.map((c) => {
    const rawVotes = counts.get(c.id) || 0;
    return {
      ...c,
      rawVotes,
      adjustedVotes: Math.max(0, rawVotes + (Number(c.voteAdjustment) || 0)),
      rawPercentOfBallots: totalBallots > 0 ? Math.round((rawVotes / totalBallots) * 1000) / 10 : 0,
      rawPercentOfVotes: totalVotesCast > 0 ? Math.round((rawVotes / totalVotesCast) * 1000) / 10 : 0,
    };
  });

  const sortedRaw = [...rows].sort((a, b) => {
    if (b.rawVotes !== a.rawVotes) return b.rawVotes - a.rawVotes;
    if ((a.order ?? 0) !== (b.order ?? 0)) return (a.order ?? 0) - (b.order ?? 0);
    return String(a.id).localeCompare(String(b.id));
  });

  const rawRankMap = new Map();
  sortedRaw.forEach((item, idx) => {
    rawRankMap.set(item.id, idx + 1);
  });

  const enriched = rows
    .map((r) => ({ ...r, rawRank: rawRankMap.get(r.id) }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  return {
    totalBallots,
    totalVotesCast,
    contestants: enriched,
    rawRanked: sortedRaw.map((r, i) => ({ ...r, rawRank: i + 1 })),
  };
}

export function computePublishedStandings(contestants, ballots, settings = {}) {
  const tally = computeRawTally(contestants, ballots);
  const rankingMode = settings.rankingMode === 'manual' ? 'manual' : 'auto';
  const eligible = tally.contestants.filter((c) => c.active !== false && !c.hideInResults);
  const hiddenFromResults = tally.contestants.filter((c) => c.active === false || c.hideInResults);

  // Base sort order
  const ordered = [...eligible].sort((a, b) => {
    if (rankingMode === 'manual') {
      const hasA = Number.isFinite(Number(a.manualRank)) && Number(a.manualRank) > 0;
      const hasB = Number.isFinite(Number(b.manualRank)) && Number(b.manualRank) > 0;
      if (hasA && hasB && Number(a.manualRank) !== Number(b.manualRank)) {
        return Number(a.manualRank) - Number(b.manualRank);
      }
      if (hasA !== hasB) return hasA ? -1 : 1;
    }
    if (b.adjustedVotes !== a.adjustedVotes) return b.adjustedVotes - a.adjustedVotes;
    if (b.rawVotes !== a.rawVotes) return b.rawVotes - a.rawVotes;
    if ((a.order ?? 0) !== (b.order ?? 0)) return (a.order ?? 0) - (b.order ?? 0);
    return String(a.id).localeCompare(String(b.id));
  });

  // Partition by exclusion rule
  const normal = [];
  const excludeTop1 = [];
  const excludePodium = [];
  const pushBottom = [];

  for (const c of ordered) {
    if (c.blockedFromWinning) {
      const behavior = c.blockedBehavior || 'exclude_top1';
      if (behavior === 'push_bottom') {
        pushBottom.push(c);
      } else if (behavior === 'exclude_podium') {
        excludePodium.push(c);
      } else {
        excludeTop1.push(c);
      }
    } else {
      normal.push(c);
    }
  }

  // Reconstruct ordered list while guaranteeing blocked contestants never violate their rule
  let forcedWinner = normal.find((c) => c.forcedWinner === true) || null;
  const remainingNormal = forcedWinner ? normal.filter((c) => c.id !== forcedWinner.id) : [...normal];

  // Track original base priority index so non-winner positions preserve intended ranking
  const baseIndex = new Map(ordered.map((c, idx) => [c.id, idx]));
  const result = [];

  if (forcedWinner) {
    result.push(forcedWinner);
  }

  // Helper: pick highest baseIndex among normal items for slot 0 if no forced winner
  if (!forcedWinner && remainingNormal.length > 0) {
    result.push(remainingNormal.shift());
  }

  // Slots 1 and 2 (2nd & 3rd place): eligible = remainingNormal + excludeTop1 (never excludePodium or pushBottom)
  const midPool = [...remainingNormal, ...excludeTop1].sort((a, b) => baseIndex.get(a.id) - baseIndex.get(b.id));
  const afterPodiumPool = [...excludePodium].sort((a, b) => baseIndex.get(a.id) - baseIndex.get(b.id));

  // If there are no non-blocked contestants to take slot 0, keep blocked entries sorted below with winner=null
  if (result.length === 0) {
    result.push(...midPool, ...afterPodiumPool, ...pushBottom);
  } else {
    while (result.length < 3 && midPool.length > 0) {
      result.push(midPool.shift());
    }
    const rest = [...midPool, ...afterPodiumPool].sort((a, b) => baseIndex.get(a.id) - baseIndex.get(b.id));
    result.push(...rest, ...pushBottom);
  }

  const warnings = [];
  if (eligible.length === 0) {
    warnings.push('No active visible contestants are included in the public results.');
  } else if (result[0]?.blockedFromWinning) {
    warnings.push('Every visible contestant is currently excluded from winning, so no winner will be crowned.');
  }

  const forcedConflict = eligible.find((c) => c.forcedWinner && c.blockedFromWinning);
  if (forcedConflict) {
    warnings.push(`${forcedConflict.name} cannot be both Final Winner and Excluded from Winning.`);
  }

  const standings = result.map((c, idx) => ({
    ...c,
    publishedRank: idx + 1,
    isWinner: idx === 0 && !c.blockedFromWinning,
  }));

  const winner = standings.find((s) => s.isWinner) || null;

  return {
    ...tally,
    rankingMode,
    standings,
    winner,
    hiddenFromResults,
    warnings,
  };
}

export function findExistingBallotForViewer(db, { ip, voterCookieId, deviceToken, fingerprintHash }) {
  const lockMode = db.settings?.lockMode || 'strict_ip_device';
  const checkIp = lockMode === 'strict_ip_device' || lockMode === 'strict_all';
  const checkFingerprint = lockMode === 'strict_all';

  for (const b of db.ballots) {
    if (voterCookieId && b.voterCookieId && b.voterCookieId === voterCookieId) {
      return { ballot: b, matchedBy: 'cookie' };
    }
    if (deviceToken && b.deviceToken && b.deviceToken === deviceToken) {
      return { ballot: b, matchedBy: 'device' };
    }
    if (checkIp && ip && ip !== 'unknown' && b.ip === ip) {
      return { ballot: b, matchedBy: 'ip' };
    }
    if (checkFingerprint && fingerprintHash && b.fingerprintHash && b.fingerprintHash === fingerprintHash) {
      return { ballot: b, matchedBy: 'fingerprint' };
    }
  }
  return null;
}

export function detectFingerprintMatch(db, fingerprintHash, excludeBallotId = null) {
  if (!fingerprintHash) return null;
  return db.ballots.find((b) => b.id !== excludeBallotId && b.fingerprintHash === fingerprintHash) || null;
}

export function validateBallotSubmission({ db, contestantIds, ip, voterCookieId, deviceToken, fingerprintHash, now = Date.now() }) {
  const timerSnap = getTimerSnapshot(db.timer, now);
  if (timerSnap.status === 'waiting') {
    return {
      ok: false,
      status: 403,
      code: 'VOTING_NOT_STARTED',
      message: 'Voting has not started yet. Please wait for the host to start the countdown.',
      reason: 'Before timer started',
    };
  }
  if (timerSnap.status === 'paused') {
    return {
      ok: false,
      status: 403,
      code: 'VOTING_PAUSED',
      message: 'Voting is temporarily paused. Please try again when the countdown resumes.',
      reason: 'Timer paused',
    };
  }
  if (timerSnap.status === 'ended') {
    return {
      ok: false,
      status: 403,
      code: 'VOTING_CLOSED',
      message: 'Time is up. Voting has closed and no further ballots can be accepted.',
      reason: 'After timer ended',
    };
  }

  const existing = findExistingBallotForViewer(db, { ip, voterCookieId, deviceToken, fingerprintHash });
  if (existing) {
    const labelMap = {
      ip: 'Your IP address has already submitted a ballot for this event.',
      cookie: 'This browser has already submitted a ballot for this event.',
      device: 'This device has already submitted a ballot for this event.',
      fingerprint: 'A matching device signature has already submitted a ballot for this event.',
    };
    return {
      ok: false,
      status: 409,
      code: 'DUPLICATE_VOTER',
      message: labelMap[existing.matchedBy] || 'You have already voted. Duplicate votes are not allowed.',
      reason: `Matched existing ballot ${existing.ballot.ballotCode} by ${existing.matchedBy}`,
      matchedBy: existing.matchedBy,
      existingBallot: existing.ballot,
    };
  }

  if (!Array.isArray(contestantIds)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_SELECTION',
      message: 'Please select contestants before submitting your vote.',
      reason: 'Non-array contestantIds',
    };
  }

  const cleaned = contestantIds.map((id) => String(id || '').trim()).filter(Boolean);
  const uniqueSet = new Set(cleaned);
  if (uniqueSet.size !== cleaned.length) {
    return {
      ok: false,
      status: 400,
      code: 'DUPLICATE_CONTESTANT',
      message: 'You can vote for each contestant only once.',
      reason: 'Duplicate contestant ID in ballot',
    };
  }

  const minVotes = Math.max(1, Number(db.settings?.minVotes) || 2);
  const maxVotes = Math.max(minVotes, Number(db.settings?.maxVotes) || 3);

  const activeContestants = db.contestants.filter((c) => c.active !== false);
  const activeMap = new Map(activeContestants.map((c) => [c.id, c]));

  for (const cid of cleaned) {
    if (!activeMap.has(cid)) {
      return {
        ok: false,
        status: 400,
        code: 'UNKNOWN_CONTESTANT',
        message: 'One of your selected contestants is no longer available. Please refresh.',
        reason: `Unknown/inactive contestant ${cid}`,
      };
    }
  }

  const effectiveMin = Math.min(minVotes, activeContestants.length);
  if (cleaned.length < effectiveMin) {
    return {
      ok: false,
      status: 400,
      code: 'TOO_FEW_VOTES',
      message: `Please vote for at least ${effectiveMin} contestants to submit your ballot.`,
      reason: `Submitted ${cleaned.length}, min ${effectiveMin}`,
    };
  }
  if (cleaned.length > maxVotes) {
    return {
      ok: false,
      status: 400,
      code: 'TOO_MANY_VOTES',
      message: `You can cast at most ${maxVotes} votes.`,
      reason: `Submitted ${cleaned.length}, max ${maxVotes}`,
    };
  }

  return {
    ok: true,
    contestantIds: cleaned,
  };
}

export function buildPublicState(db, viewerMatch = null, now = Date.now()) {
  const timer = getTimerSnapshot(db.timer, now);
  const activeContestants = [...db.contestants]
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

  const minVotes = Math.max(1, Number(db.settings?.minVotes) || 2);
  const maxVotes = Math.max(minVotes, Number(db.settings?.maxVotes) || 3);
  const resultsApproved = Boolean(db.settings?.resultsApproved);

  let results = null;
  if (resultsApproved) {
    const computed = computePublishedStandings(db.contestants, db.ballots, db.settings);
    const countMode = db.settings?.publicCountMode || 'hidden';
    const layout = db.settings?.resultsLayout || 'full';

    const mapPublicEntry = (entry) => {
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
      if (countMode === 'raw') {
        item.voteCount = entry.rawVotes;
      } else if (countMode === 'adjusted') {
        item.voteCount = entry.adjustedVotes;
      }
      return item;
    };

    const allMapped = computed.standings.map(mapPublicEntry);
    const visibleStandings =
      layout === 'winner_only'
        ? allMapped.slice(0, computed.winner ? 1 : 0)
        : layout === 'podium'
          ? allMapped.slice(0, 3)
          : allMapped;

    results = {
      approvedAt: db.settings?.resultsApprovedAt || null,
      layout,
      showVoteCounts: countMode !== 'hidden',
      message: db.settings?.resultsMessage || '',
      winner: computed.winner ? mapPublicEntry(computed.winner) : null,
      standings: visibleStandings,
    };
  }

  return {
    event: {
      brandName: db.event?.brandName || 'Ghori Fashion Designer',
      shortName: db.event?.shortName || 'GFD',
      title: db.event?.title || 'Farewell Event & Fashion Show',
      subtitle: db.event?.subtitle || 'Official Audience Vote',
      batchLabel: db.event?.batchLabel || 'October Batch Finale',
      venueLabel: db.event?.venueLabel || '',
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
    phase:
      resultsApproved && timer.status !== 'running'
        ? 'results'
        : timer.status === 'ended'
          ? 'awaiting_results'
          : resultsApproved
            ? 'results'
            : timer.status,
    resultsApproved,
    results,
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
    ...(db.settings?.showBallotCountWhileVoting ? { participationCount: db.ballots.length } : {}),
  };
}
