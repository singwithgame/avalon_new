// src/utils/boardSanitizer.js
// Strictly projects raw Firebase room snapshots into public-only board data.
// Guarantees that NO private roles, encrypted payloads, private keys, admin keys,
// unrevealed team votes, or individual quest cards can ever reach the Public Board UI.

export const BOARD_HASH_REGEX = /^#\/board(?:\/([^/?#]+))?\/?$/i;

export function parseBoardRoute(hash = '') {
  const match = String(hash || '').trim().match(BOARD_HASH_REGEX);
  if (!match) return { isBoard: false, roomId: null };
  const rawId = match[1] ? decodeURIComponent(match[1]).trim().toUpperCase() : '';
  const safeId = rawId.replace(/[^A-Z0-9_-]/g, '');
  return { isBoard: true, roomId: safeId || null };
}

export function buildBoardUrl(roomId = '') {
  const base = `${window.location.origin}${window.location.pathname}`;
  const cleanId = String(roomId || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  return cleanId ? `${base}#/board/${encodeURIComponent(cleanId)}` : `${base}#/board`;
}

export function openPublicBoardWindow(roomId = '') {
  const url = buildBoardUrl(roomId);
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function sanitizeRoomForBoard(rawRoom) {
  if (!rawRoom || typeof rawRoom !== 'object') return null;

  const gameState = typeof rawRoom.gameState === 'string' ? rawRoom.gameState : 'lobby';
  const hostId = typeof rawRoom.host === 'string' ? rawRoom.host : null;

  // Public-only player projection (explicitly drops role, encryptedRole, publicKey, lastActive)
  const publicPlayers = {};
  if (rawRoom.players && typeof rawRoom.players === 'object') {
    for (const [id, p] of Object.entries(rawRoom.players)) {
      if (!p || typeof p !== 'object') continue;
      publicPlayers[id] = {
        nickname: typeof p.nickname === 'string' ? p.nickname : '플레이어',
        isOnline: p.isOnline !== false,
        isReady: Boolean(p.isReady)
      };
    }
  }

  // Public-only playData projection (explicitly drops roomPublicKey, roomPrivateKey, hostBackupRoles, raw questVotes)
  let publicPlayData = null;
  if (rawRoom.playData && typeof rawRoom.playData === 'object') {
    const p = rawRoom.playData;
    const playerOrder = Array.isArray(p.playerOrder) ? p.playerOrder.filter(id => Boolean(publicPlayers[id])) : [];
    const proposedTeam = Array.isArray(p.proposedTeam) ? p.proposedTeam.filter(id => Boolean(publicPlayers[id])) : [];
    const questResults = Array.isArray(p.questResults)
      ? p.questResults.filter(r => r === 'success' || r === 'fail')
      : [];
    const questDetails = Array.isArray(p.questDetails)
      ? p.questDetails.map(d => ({
          s: Number(d?.s) || 0,
          f: Number(d?.f) || 0
        }))
      : [];

    const showBoardVoteHistory = Boolean(p.showBoardVoteHistory);
    const confirmedIds = p.confirmations && typeof p.confirmations === 'object'
      ? Object.keys(p.confirmations).filter(id => Boolean(p.confirmations[id]))
      : [];

    // During team_voting, ONLY expose who has submitted a vote — NEVER the vote value!
    const votedPlayerIds = p.votes && typeof p.votes === 'object'
      ? Object.keys(p.votes)
      : [];

    // Individual team approve/reject votes are ONLY public once revealed in vote_result
    let revealedTeamVotes = null;
    if (gameState === 'vote_result' && p.votes && typeof p.votes === 'object') {
      revealedTeamVotes = {};
      for (const [voterId, val] of Object.entries(p.votes)) {
        if (val === 'approve' || val === 'reject') {
          revealedTeamVotes[voterId] = val;
        }
      }
    }

    // During quest_voting, ONLY expose the aggregate count of submitted secret cards — NEVER values or who clicked first
    const questVotedCount = p.questVotes && typeof p.questVotes === 'object'
      ? Object.keys(p.questVotes).length
      : 0;

    // Sanitize timeline events strictly to public information
    const publicTimeline = [];
    if (Array.isArray(p.timeline)) {
      for (const evt of p.timeline) {
        if (!evt || typeof evt !== 'object') continue;
        if (evt.type === 'quest_start') {
          publicTimeline.push({
            type: 'quest_start',
            round: Number(evt.round) || 1
          });
        } else if (evt.type === 'team_proposed') {
          publicTimeline.push({
            type: 'team_proposed',
            leaderId: typeof evt.leaderId === 'string' ? evt.leaderId : null,
            team: Array.isArray(evt.team) ? [...evt.team] : [],
            attempt: Number(evt.attempt) || 1
          });
        } else if (evt.type === 'team_voted') {
          let safeVotes = null;
          if (showBoardVoteHistory && evt.votes && typeof evt.votes === 'object') {
            safeVotes = {};
            for (const [voterId, val] of Object.entries(evt.votes)) {
              if (val === 'approve' || val === 'reject') {
                safeVotes[voterId] = val;
              }
            }
          }
          publicTimeline.push({
            type: 'team_voted',
            passed: Boolean(evt.passed),
            approve: Number(evt.approve) || 0,
            reject: Number(evt.reject) || 0,
            votes: safeVotes
          });
        } else if (evt.type === 'quest_result') {
          // Deliberately omits evt.questVotes so individual quest cards are NEVER exposed
          publicTimeline.push({
            type: 'quest_result',
            result: evt.result === 'success' ? 'success' : 'fail',
            successCount: Number(evt.successCount) || 0,
            failCount: Number(evt.failCount) || 0
          });
        } else if (evt.type === 'assassination' && gameState === 'game_over') {
          publicTimeline.push({
            type: 'assassination',
            assassinId: typeof evt.assassinId === 'string' ? evt.assassinId : null,
            targetId: typeof evt.targetId === 'string' ? evt.targetId : null,
            success: Boolean(evt.success)
          });
        }
      }
    }

    publicPlayData = {
      playerOrder,
      leaderIndex: Number(p.leaderIndex) || 0,
      currentQuest: Number(p.currentQuest) || 0,
      voteTrack: Number(p.voteTrack) || 0,
      questResults,
      questDetails,
      proposedTeam,
      confirmedIds,
      votedPlayerIds,
      revealedTeamVotes,
      questVotedCount,
      showBoardVoteHistory,
      lastVoteResult: p.lastVoteResult && typeof p.lastVoteResult === 'object'
        ? {
            passed: Boolean(p.lastVoteResult.passed),
            approve: Number(p.lastVoteResult.approve) || 0,
            reject: Number(p.lastVoteResult.reject) || 0
          }
        : null,
      lastQuestResult: p.lastQuestResult && typeof p.lastQuestResult === 'object'
        ? {
            successStatus: p.lastQuestResult.successStatus === 'success' ? 'success' : 'fail',
            successCount: Number(p.lastQuestResult.successCount) || 0,
            failCount: Number(p.lastQuestResult.failCount) || 0
          }
        : null,
      assassinatedTarget: gameState === 'game_over' && typeof p.assassinatedTarget === 'string'
        ? p.assassinatedTarget
        : null,
      timeline: publicTimeline
    };
  }

  return {
    gameState,
    hostId,
    players: publicPlayers,
    playData: publicPlayData
  };
}
