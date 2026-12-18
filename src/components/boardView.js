// src/components/boardView.js
// 16:9 Landscape Read-Only Public Shared Board for Avalon.
// Displays ONLY public game state projected by boardSanitizer.js.

import { escapeHtml } from '../utils/domUtils.js';
import { QUEST_CAPACITY, ALIGNMENT_RATIO } from '../logic/constants.js';

const PHASE_LABELS = {
  lobby: '대기실',
  team_selection: '원정대 구성',
  team_voting: '찬반 투표',
  vote_result: '투표 결과',
  quest_voting: '원정 수행',
  quest_result: '원정 결과',
  assassin_phase: '암살',
  game_over: '종료'
};

let lastRenderedHash = '';

export function resetBoardRenderCache() {
  lastRenderedHash = '';
}

function getFullscreenIcon(isFullscreen) {
  if (isFullscreen) {
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>`;
  }
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>`;
}

function bindFullscreenToggle(root) {
  const btn = root.querySelector('#boardFullscreenBtn');
  if (!btn) return;
  if (!document.fullscreenEnabled) {
    btn.style.display = 'none';
    return;
  }

  const syncLabel = () => {
    const isFs = Boolean(document.fullscreenElement);
    btn.innerHTML = getFullscreenIcon(isFs);
    btn.setAttribute('aria-pressed', String(isFs));
    btn.setAttribute('aria-label', isFs ? '전체화면 종료' : '전체화면');
    btn.title = isFs ? '전체화면 종료' : '전체화면';
  };

  syncLabel();
  btn.onclick = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch (err) {
      console.warn('Fullscreen toggle failed:', err);
    }
  };

  if (!window.__avalonBoardFsBound) {
    window.__avalonBoardFsBound = true;
    document.addEventListener('fullscreenchange', () => {
      const currentBtn = document.getElementById('boardFullscreenBtn');
      if (!currentBtn) return;
      const isFs = Boolean(document.fullscreenElement);
      currentBtn.innerHTML = getFullscreenIcon(isFs);
      currentBtn.setAttribute('aria-pressed', String(isFs));
      currentBtn.setAttribute('aria-label', isFs ? '전체화면 종료' : '전체화면');
      currentBtn.title = isFs ? '전체화면 종료' : '전체화면';
    });
  }
}

function renderTopBar(roomId, phaseBadge, syncState = 'live') {
  const isLive = syncState === 'live';

  return `
    <header class="board-topbar">
      <div class="board-brand">
        <span class="board-wordmark">avalon</span>
      </div>
      <div class="board-room-meta">
        ${roomId ? `
          <span class="board-room-code-pill">
            ${isLive ? '<span class="board-sync-dot" aria-hidden="true"></span>' : ''}
            <strong>${escapeHtml(roomId)}</strong>
          </span>
        ` : ''}
      </div>
      <div class="board-topbar-right">
        ${phaseBadge ? `<span class="board-phase-badge">${escapeHtml(phaseBadge)}</span>` : ''}
        <button type="button" id="boardFullscreenBtn" class="board-icon-btn" aria-label="전체화면" title="전체화면">
          ${getFullscreenIcon(Boolean(document.fullscreenElement))}
        </button>
      </div>
    </header>
  `;
}

export function renderBoardEntry(container, callbacks) {
  resetBoardRenderCache();
  container.innerHTML = `
    <div class="board-stage">
      ${renderTopBar('', '', 'idle')}
      <div class="board-center-panel">
        <div class="board-state-card">
          <h2 class="board-state-title">공용 보드</h2>
          <form id="boardEntryForm" class="board-code-form">
            <input
              type="text"
              id="boardRoomCodeInput"
              class="board-code-input"
              placeholder="방 코드 6자리"
              maxlength="6"
              autocomplete="off"
              inputmode="numeric"
              aria-label="방 코드 입력"
            />
            <button type="submit" class="board-primary-btn">열기</button>
          </form>
          <button type="button" id="boardBackLobbyBtn" class="board-ghost-btn">로비</button>
        </div>
      </div>
    </div>
  `;

  bindFullscreenToggle(container);
  const input = container.querySelector('#boardRoomCodeInput');
  const form = container.querySelector('#boardEntryForm');
  const backBtn = container.querySelector('#boardBackLobbyBtn');

  if (input) input.focus();
  if (form) {
    form.onsubmit = (e) => {
      e.preventDefault();
      const code = input.value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!code) return;
      callbacks.onOpenRoom(code);
    };
  }
  if (backBtn) backBtn.onclick = () => callbacks.onGoLobby();
}

export function renderBoardLoading(container, roomId) {
  resetBoardRenderCache();
  container.innerHTML = `
    <div class="board-stage">
      ${renderTopBar(roomId, '', 'loading')}
      <div class="board-center-panel">
        <div class="board-state-card">
          <h2 class="board-state-title">불러오는 중...</h2>
        </div>
      </div>
    </div>
  `;
  bindFullscreenToggle(container);
}

export function renderBoardNotFound(container, roomId, callbacks, isError = false) {
  resetBoardRenderCache();
  container.innerHTML = `
    <div class="board-stage">
      ${renderTopBar(roomId, '', 'idle')}
      <div class="board-center-panel">
        <div class="board-state-card">
          <h2 class="board-state-title">${isError ? '연결 실패' : '방을 찾을 수 없습니다'}</h2>
          <form id="boardRetryForm" class="board-code-form">
            <input
              type="text"
              id="boardRetryCodeInput"
              class="board-code-input"
              value="${escapeHtml(roomId || '')}"
              placeholder="방 코드 6자리"
              maxlength="6"
              autocomplete="off"
              inputmode="numeric"
              aria-label="방 코드 입력"
            />
            <button type="submit" class="board-primary-btn">열기</button>
          </form>
          <button type="button" id="boardNotFoundLobbyBtn" class="board-ghost-btn">로비</button>
        </div>
      </div>
    </div>
  `;

  bindFullscreenToggle(container);
  const form = container.querySelector('#boardRetryForm');
  const input = container.querySelector('#boardRetryCodeInput');
  const backBtn = container.querySelector('#boardNotFoundLobbyBtn');
  if (form) {
    form.onsubmit = (e) => {
      e.preventDefault();
      const code = input.value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!code) return;
      callbacks.onOpenRoom(code);
    };
  }
  if (backBtn) backBtn.onclick = () => callbacks.onGoLobby();
}

function getGridColumns(count) {
  if (count <= 5) return Math.max(count, 1);
  if (count === 6) return 3;
  if (count <= 8) return 4;
  return 5;
}

function renderLobbyBoard(roomId, boardData) {
  const playerEntries = Object.entries(boardData.players || {});
  const totalCount = playerEntries.length;
  const readyCount = playerEntries.filter(([, p]) => p.isOnline && p.isReady).length;
  const onlineCount = playerEntries.filter(([, p]) => p.isOnline).length;
  const ratio = ALIGNMENT_RATIO[totalCount] || null;
  const questCaps = QUEST_CAPACITY[totalCount] || null;
  const cols = getGridColumns(Math.max(totalCount, 5));

  const playersCards = totalCount > 0
    ? playerEntries.map(([id, p], idx) => {
        const isHost = id === boardData.hostId;
        const statusClass = !p.isOnline ? 'is-offline' : (p.isReady ? 'is-ready' : 'is-waiting');
        const statusText = !p.isOnline ? '오프라인' : (p.isReady ? '준비' : '대기');
        return `
          <div class="board-player-card ${statusClass} ${isHost ? 'is-leader' : ''}">
            <div class="board-player-card-top">
              <span class="board-seat-num">${idx + 1}</span>
              ${isHost ? '<span class="board-tag-gold">방장</span>' : ''}
              <span class="board-online-dot ${p.isOnline ? 'online' : 'offline'}"></span>
            </div>
            <div class="board-player-nick">${escapeHtml(p.nickname)}</div>
            <div class="board-player-status-pill ${statusClass}">${statusText}</div>
          </div>
        `;
      }).join('')
    : `<div class="board-empty-roster">대기 중</div>`;

  const referenceRows = [5, 6, 7, 8, 9, 10].map(n => {
    const r = ALIGNMENT_RATIO[n];
    const q = QUEST_CAPACITY[n];
    const isActive = n === totalCount;
    return `
      <tr class="${isActive ? 'is-current-count' : ''}">
        <td><strong>${n}인</strong></td>
        <td><span class="board-good-text">${r.good}</span> : <span class="board-evil-text">${r.evil}</span></td>
        <td>${q.map((size, i) => (n >= 7 && i === 3) ? `<span class="board-two-fail-cell">${size}*</span>` : size).join(' · ')}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="board-body">
      <section class="board-main-col board-lobby-col">
        <div class="board-lobby-hero">
          <div class="board-lobby-code-block">
            <span class="board-eyebrow">방 코드</span>
            <div class="board-hero-code">${escapeHtml(roomId)}</div>
          </div>
          <div class="board-lobby-stats">
            <div class="board-stat-box">
              <span class="board-stat-label">인원</span>
              <strong class="board-stat-value">${onlineCount}명</strong>
            </div>
            <div class="board-stat-box">
              <span class="board-stat-label">준비</span>
              <strong class="board-stat-value ${totalCount >= 5 && readyCount === totalCount ? 'board-good-text' : ''}">${readyCount} <span class="board-stat-sub">/ ${totalCount}</span></strong>
            </div>
            <div class="board-stat-box">
              <span class="board-stat-label">선 · 악</span>
              <strong class="board-stat-value">
                ${ratio
                  ? `<span class="board-good-text">${ratio.good}</span> : <span class="board-evil-text">${ratio.evil}</span>`
                  : `<span class="board-stat-sub">-</span>`}
              </strong>
            </div>
          </div>
          ${questCaps ? `
            <div class="board-lobby-quest-preview">
              <span class="board-preview-label">원정 정원</span>
              <div class="board-preview-pills">
                ${questCaps.map((size, i) => `
                  <span class="board-preview-pill">
                    ${i + 1}R <strong>${size}명</strong>${(totalCount >= 7 && i === 3) ? ' <em class="board-evil-text">(실패2)</em>' : ''}
                  </span>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>

        <div class="board-players-panel">
          <div class="board-panel-header">
            <h3 class="board-panel-title">플레이어</h3>
          </div>
          <div class="board-players-grid" style="--player-cols: ${cols};">
            ${playersCards}
          </div>
        </div>
      </section>

      <aside class="board-side-col">
        <div class="board-log-panel">
          <div class="board-panel-header">
            <h3 class="board-panel-title">인원별 구성</h3>
          </div>
          <div class="board-guide-content">
            <div class="board-ref-table-wrap">
              <table class="board-ref-table">
                <thead>
                  <tr>
                    <th>인원</th>
                    <th>선 : 악</th>
                    <th>1R · 2R · 3R · 4R · 5R</th>
                  </tr>
                </thead>
                <tbody>
                  ${referenceRows}
                </tbody>
              </table>
              <div class="board-ref-footnote">* 7인 이상 4R 실패 2장</div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  `;
}

function renderQuestTrack(playData) {
  const totalPlayers = playData.playerOrder.length;
  const capacities = QUEST_CAPACITY[totalPlayers] || [2, 3, 2, 3, 3];
  const results = playData.questResults || [];
  const details = playData.questDetails || [];
  const goodWins = results.filter(r => r === 'success').length;
  const evilWins = results.filter(r => r === 'fail').length;
  const voteTrack = playData.voteTrack || 0;

  const questNodes = capacities.map((qSize, i) => {
    const res = results[i];
    const det = details[i];
    const requiresTwoFails = totalPlayers >= 7 && i === 3;
    let stateClass = 'is-upcoming';
    let centerText = `${qSize}명`;
    let subText = requiresTwoFails ? '실패 2장' : '';

    if (res === 'success') {
      stateClass = 'is-good';
      centerText = '성공';
      subText = det ? `성공 ${det.s} · 실패 ${det.f}` : '';
    } else if (res === 'fail') {
      stateClass = 'is-evil';
      centerText = '실패';
      subText = det ? `성공 ${det.s} · 실패 ${det.f}` : '';
    } else if (i === playData.currentQuest) {
      stateClass = 'is-active';
      subText = requiresTwoFails ? '진행 · 실패 2장' : '진행 중';
    }

    return `
      <div class="board-quest-node ${stateClass}">
        <div class="board-quest-round">${i + 1}R</div>
        <div class="board-quest-circle">
          <span class="board-quest-circle-main">${centerText}</span>
          ${res ? `<span class="board-quest-circle-cap">${qSize}인</span>` : ''}
        </div>
        <div class="board-quest-sub ${requiresTwoFails && !res ? 'is-two-fail' : ''}">${subText || '&nbsp;'}</div>
      </div>
    `;
  }).join('');

  const rejectionDots = Array.from({ length: 5 }, (_, idx) => {
    const filled = idx < voteTrack;
    const isFifth = idx === 4;
    return `<span class="board-rej-dot ${filled ? 'is-filled' : ''} ${isFifth ? 'is-fatal' : ''}">${idx + 1}</span>`;
  }).join('');

  return `
    <div class="board-tracks-panel">
      <div class="board-tracks-header">
        <div class="board-score-summary">
          <span class="board-score-chip is-good">선 <strong>${goodWins}</strong></span>
          <span class="board-score-divider">:</span>
          <span class="board-score-chip is-evil">악 <strong>${evilWins}</strong></span>
        </div>
        <div class="board-rejection-strip ${voteTrack >= 4 ? 'is-danger' : ''}">
          <span class="board-rej-label">부결</span>
          <div class="board-rej-dots">${rejectionDots}</div>
          <strong class="board-rej-count">${voteTrack} / 5</strong>
        </div>
      </div>
      <div class="board-quest-track">
        ${questNodes}
      </div>
    </div>
  `;
}

function getGameOverSummary(playData, players) {
  const failCount = (playData.questResults || []).filter(r => r === 'fail').length;
  if (playData.voteTrack >= 5) {
    return { winner: 'evil', headline: '악 진영 승리', sub: '투표 5연속 부결' };
  }
  if (failCount >= 3) {
    return { winner: 'evil', headline: '악 진영 승리', sub: '원정 3회 실패' };
  }
  const assEvt = [...(playData.timeline || [])].reverse().find(e => e.type === 'assassination');
  if (assEvt) {
    const targetName = escapeHtml(players[assEvt.targetId]?.nickname || '대상');
    if (assEvt.success) {
      return { winner: 'evil', headline: '악 진영 승리', sub: `멀린 암살 성공 (${targetName})` };
    }
    return { winner: 'good', headline: '선 진영 승리', sub: `멀린 암살 실패 (${targetName})` };
  }
  return { winner: 'good', headline: '선 진영 승리', sub: '원정 3회 성공' };
}

function renderPhaseSpotlight(gameState, playData, players) {
  const roundNum = (playData.currentQuest || 0) + 1;
  const attemptNum = (playData.voteTrack || 0) + 1;
  const totalPlayers = playData.playerOrder.length;
  const reqSize = (QUEST_CAPACITY[totalPlayers] || [])[playData.currentQuest] || 0;
  const leaderId = playData.playerOrder[playData.leaderIndex];
  const leaderName = escapeHtml(players[leaderId]?.nickname || '대장');
  const proposedTeam = playData.proposedTeam || [];
  const teamChipsHtml = proposedTeam.length > 0
    ? `<div class="board-team-chips">${proposedTeam.map(id => `<span class="board-team-chip">${escapeHtml(players[id]?.nickname || '?')}</span>`).join('')}</div>`
    : '';

  if (gameState === 'team_selection') {
    return `
      <div class="board-spotlight is-gold">
        <div class="board-spotlight-copy">
          <span class="board-eyebrow">${roundNum}R · ${attemptNum}차</span>
          <h2 class="board-spotlight-title"><strong>${leaderName}</strong> 원정대 구성</h2>
        </div>
        <div class="board-spotlight-aside">
          <span class="board-metric-pill">필요 <strong>${reqSize}명</strong></span>
        </div>
      </div>
    `;
  }

  if (gameState === 'team_voting') {
    const votedCount = (playData.votedPlayerIds || []).length;
    return `
      <div class="board-spotlight">
        <div class="board-spotlight-copy">
          <span class="board-eyebrow">${roundNum}R · ${attemptNum}차</span>
          <h2 class="board-spotlight-title">찬반 투표</h2>
          ${teamChipsHtml}
        </div>
        <div class="board-spotlight-aside">
          <span class="board-metric-pill">완료 <strong>${votedCount} / ${totalPlayers}</strong></span>
        </div>
      </div>
    `;
  }

  if (gameState === 'vote_result' && playData.lastVoteResult) {
    const { passed, approve, reject } = playData.lastVoteResult;
    const confirmedCount = (playData.confirmedIds || []).length;
    return `
      <div class="board-spotlight ${passed ? 'is-good' : 'is-evil'}">
        <div class="board-spotlight-copy">
          <span class="board-eyebrow">${roundNum}R · 투표</span>
          <h2 class="board-spotlight-title">${passed ? '<span class="board-good-text">가결</span>' : '<span class="board-evil-text">부결</span>'}</h2>
          ${teamChipsHtml}
        </div>
        <div class="board-spotlight-aside">
          <span class="board-metric-pill is-good">찬성 <strong>${approve}</strong></span>
          <span class="board-metric-pill is-evil">반대 <strong>${reject}</strong></span>
          <span class="board-metric-pill">확인 <strong>${confirmedCount}/${totalPlayers}</strong></span>
        </div>
      </div>
    `;
  }

  if (gameState === 'quest_voting') {
    const submittedCount = playData.questVotedCount || 0;
    const teamSize = proposedTeam.length;
    return `
      <div class="board-spotlight is-good">
        <div class="board-spotlight-copy">
          <span class="board-eyebrow">${roundNum}R · 원정</span>
          <h2 class="board-spotlight-title">원정 수행 중</h2>
          ${teamChipsHtml}
        </div>
        <div class="board-spotlight-aside">
          <span class="board-metric-pill is-good">제출 <strong>${submittedCount} / ${teamSize}</strong></span>
        </div>
      </div>
    `;
  }

  if (gameState === 'quest_result' && playData.lastQuestResult) {
    const { successStatus, successCount, failCount } = playData.lastQuestResult;
    const isSuccess = successStatus === 'success';
    const confirmedCount = (playData.confirmedIds || []).length;
    return `
      <div class="board-spotlight ${isSuccess ? 'is-good' : 'is-evil'}">
        <div class="board-spotlight-copy">
          <span class="board-eyebrow">${roundNum}R · 원정</span>
          <h2 class="board-spotlight-title">${isSuccess ? '<span class="board-good-text">원정 성공</span>' : '<span class="board-evil-text">원정 실패</span>'}</h2>
          ${teamChipsHtml}
        </div>
        <div class="board-spotlight-aside">
          <span class="board-metric-pill is-good">성공 <strong>${successCount}</strong></span>
          <span class="board-metric-pill is-evil">실패 <strong>${failCount}</strong></span>
          <span class="board-metric-pill">확인 <strong>${confirmedCount}/${totalPlayers}</strong></span>
        </div>
      </div>
    `;
  }

  if (gameState === 'assassin_phase') {
    return `
      <div class="board-spotlight is-evil">
        <div class="board-spotlight-copy">
          <span class="board-eyebrow">최종</span>
          <h2 class="board-spotlight-title">암살 단계</h2>
        </div>
        <div class="board-spotlight-aside">
          <span class="board-metric-pill is-evil">어새신 지목 중</span>
        </div>
      </div>
    `;
  }

  if (gameState === 'game_over') {
    const summary = getGameOverSummary(playData, players);
    return `
      <div class="board-spotlight ${summary.winner === 'good' ? 'is-good' : 'is-evil'}">
        <div class="board-spotlight-copy">
          <span class="board-eyebrow">종료</span>
          <h2 class="board-spotlight-title">${summary.headline}</h2>
          <p class="board-spotlight-sub">${summary.sub}</p>
        </div>
      </div>
    `;
  }

  return `
    <div class="board-spotlight">
      <div class="board-spotlight-copy">
        <h2 class="board-spotlight-title">진행 중</h2>
      </div>
    </div>
  `;
}

function renderPlayersGrid(gameState, playData, players) {
  const order = playData.playerOrder || [];
  const total = order.length;
  const cols = getGridColumns(total);
  const leaderId = order[playData.leaderIndex];
  const nextLeaderId = total > 0 ? order[(playData.leaderIndex + 1) % total] : null;
  const proposedSet = new Set(playData.proposedTeam || []);
  const votedSet = new Set(playData.votedPlayerIds || []);
  const confirmedSet = new Set(playData.confirmedIds || []);
  const revealedVotes = playData.revealedTeamVotes || null;
  const showTeamMembership = ['team_voting', 'vote_result', 'quest_voting', 'quest_result'].includes(gameState);

  const cardsHtml = order.map((id, idx) => {
    const p = players[id] || { nickname: '플레이어', isOnline: false };
    const isLeader = id === leaderId && gameState !== 'game_over';
    const isNextLeader = id === nextLeaderId && gameState !== 'game_over' && gameState !== 'assassin_phase';
    const isOnTeam = showTeamMembership && proposedSet.has(id);
    const isAssassinated = gameState === 'game_over' && playData.assassinatedTarget === id;

    let statusText = p.isOnline ? '대기' : '오프라인';
    let statusClass = p.isOnline ? 'is-neutral' : 'is-offline';

    if (gameState === 'team_selection') {
      if (isLeader) {
        statusText = '구성 중';
        statusClass = 'is-gold';
      }
    } else if (gameState === 'team_voting') {
      if (votedSet.has(id)) {
        statusText = '투표 완료';
        statusClass = 'is-done';
      } else {
        statusText = '투표 중';
        statusClass = 'is-waiting';
      }
    } else if (gameState === 'vote_result') {
      const v = revealedVotes ? revealedVotes[id] : null;
      const conf = confirmedSet.has(id) ? ' · 확인' : '';
      if (v === 'approve') {
        statusText = `찬성${conf}`;
        statusClass = 'is-good';
      } else if (v === 'reject') {
        statusText = `반대${conf}`;
        statusClass = 'is-evil';
      } else {
        statusText = confirmedSet.has(id) ? '확인' : '대기';
        statusClass = confirmedSet.has(id) ? 'is-done' : 'is-waiting';
      }
    } else if (gameState === 'quest_voting') {
      if (isOnTeam) {
        statusText = '원정 중';
        statusClass = 'is-good';
      } else {
        statusText = '대기';
        statusClass = 'is-neutral';
      }
    } else if (gameState === 'quest_result') {
      if (confirmedSet.has(id)) {
        statusText = '확인';
        statusClass = 'is-done';
      } else {
        statusText = '대기';
        statusClass = 'is-waiting';
      }
    } else if (gameState === 'assassin_phase') {
      statusText = '대기';
      statusClass = 'is-waiting';
    } else if (gameState === 'game_over') {
      if (isAssassinated) {
        statusText = '암살 대상';
        statusClass = 'is-evil';
      } else {
        statusText = p.isOnline ? '종료' : '오프라인';
        statusClass = 'is-neutral';
      }
    }

    const cardClasses = [
      'board-player-card',
      !p.isOnline ? 'is-offline' : '',
      isLeader ? 'is-leader' : '',
      isOnTeam ? 'is-on-team' : '',
      isAssassinated ? 'is-assassinated' : ''
    ].filter(Boolean).join(' ');

    return `
      <div class="${cardClasses}">
        <div class="board-player-card-top">
          <span class="board-seat-num">${idx + 1}</span>
          <div class="board-card-tags">
            ${isLeader ? '<span class="board-tag-gold">대장</span>' : (isNextLeader ? '<span class="board-tag-muted">다음</span>' : '')}
            ${isOnTeam ? '<span class="board-tag-team">원정대</span>' : ''}
          </div>
          <span class="board-online-dot ${p.isOnline ? 'online' : 'offline'}"></span>
        </div>
        <div class="board-player-nick">${escapeHtml(p.nickname)}</div>
        <div class="board-player-status-pill ${statusClass}">${statusText}</div>
      </div>
    `;
  }).join('');

  return `
    <div class="board-players-panel">
      <div class="board-panel-header">
        <h3 class="board-panel-title">플레이어</h3>
      </div>
      <div class="board-players-grid" style="--player-cols: ${cols};">
        ${cardsHtml}
      </div>
    </div>
  `;
}

function renderPublicLog(playData, players) {
  const timeline = playData.timeline || [];
  let currentRound = 1;
  const formattedEntries = [];

  for (const evt of timeline) {
    if (evt.type === 'quest_start') {
      currentRound = evt.round;
      continue;
    }

    if (evt.type === 'team_proposed') {
      const leaderName = escapeHtml(players[evt.leaderId]?.nickname || '대장');
      const teamNames = (evt.team || []).map(id => escapeHtml(players[id]?.nickname || '?')).join(', ');
      formattedEntries.push(`
        <article class="board-log-item is-proposal">
          <div class="board-log-meta">
            <span class="board-log-round">${currentRound}R · ${evt.attempt}차</span>
          </div>
          <div class="board-log-body">
            <div><strong>대장</strong> ${leaderName}</div>
            <div><strong>대원</strong> ${teamNames}</div>
          </div>
        </article>
      `);
    } else if (evt.type === 'team_voted') {
      const hasVotes = Boolean(playData.showBoardVoteHistory && evt.votes);
      let votesHtml = '';
      if (hasVotes) {
        const approveNames = [];
        const rejectNames = [];
        for (const [voterId, val] of Object.entries(evt.votes)) {
          const nick = escapeHtml(players[voterId]?.nickname || '?');
          if (val === 'approve') approveNames.push(nick);
          else rejectNames.push(nick);
        }
        votesHtml = `
          <div class="board-log-votes">
            <div class="board-log-vote-row"><span class="board-good-text">찬성</span> ${approveNames.length ? approveNames.join(', ') : '-'}</div>
            <div class="board-log-vote-row"><span class="board-evil-text">반대</span> ${rejectNames.length ? rejectNames.join(', ') : '-'}</div>
          </div>
        `;
      }
      formattedEntries.push(`
        <article class="board-log-item ${evt.passed ? 'is-good' : 'is-evil'}">
          <div class="board-log-meta">
            <span class="board-log-round">${currentRound}R · 투표</span>
            <span class="board-log-badge ${evt.passed ? 'is-good' : 'is-evil'}">${evt.passed ? '가결' : '부결'} ${evt.approve}:${evt.reject}</span>
          </div>
          ${votesHtml}
        </article>
      `);
    } else if (evt.type === 'quest_result') {
      const isSuccess = evt.result === 'success';
      formattedEntries.push(`
        <article class="board-log-item is-quest ${isSuccess ? 'is-good' : 'is-evil'}">
          <div class="board-log-meta">
            <span class="board-log-round">${currentRound}R · 원정</span>
            <span class="board-log-badge ${isSuccess ? 'is-good' : 'is-evil'}">${isSuccess ? '성공' : '실패'}</span>
          </div>
          <div class="board-log-body">
            <div>성공 <strong class="board-good-text">${evt.successCount}</strong> · 실패 <strong class="board-evil-text">${evt.failCount}</strong></div>
          </div>
        </article>
      `);
    } else if (evt.type === 'assassination') {
      const targetName = escapeHtml(players[evt.targetId]?.nickname || '대상');
      formattedEntries.push(`
        <article class="board-log-item is-quest ${evt.success ? 'is-evil' : 'is-good'}">
          <div class="board-log-meta">
            <span class="board-log-round">암살</span>
            <span class="board-log-badge ${evt.success ? 'is-evil' : 'is-good'}">${evt.success ? '성공' : '실패'}</span>
          </div>
          <div class="board-log-body">
            <div>대상 <strong>${targetName}</strong></div>
          </div>
        </article>
      `);
    }
  }

  formattedEntries.reverse();

  return `
    <aside class="board-side-col">
      <div class="board-log-panel">
        <div class="board-panel-header">
          <h3 class="board-panel-title">진행 기록</h3>
        </div>
        <div class="board-log-list" id="boardLogList">
          ${formattedEntries.length > 0
            ? formattedEntries.join('')
            : '<div class="board-log-empty">기록 없음</div>'}
        </div>
      </div>
    </aside>
  `;
}

export function renderBoardView(container, roomId, boardData) {
  const hashKey = JSON.stringify({ roomId, boardData });
  if (hashKey === lastRenderedHash && container.querySelector('.board-stage')) {
    return;
  }
  lastRenderedHash = hashKey;

  const prevLogList = container.querySelector('#boardLogList');
  const prevScrollTop = prevLogList ? prevLogList.scrollTop : 0;

  const gameState = boardData.gameState || 'lobby';
  const playData = boardData.playData;
  const isLobby = gameState === 'lobby' || !playData || !Array.isArray(playData.playerOrder) || playData.playerOrder.length === 0;

  const phaseText = isLobby
    ? PHASE_LABELS.lobby
    : (gameState === 'assassin_phase' || gameState === 'game_over')
      ? (PHASE_LABELS[gameState] || gameState)
      : `${(playData.currentQuest || 0) + 1}R · ${PHASE_LABELS[gameState] || gameState}`;

  const bodyHtml = isLobby
    ? renderLobbyBoard(roomId, boardData)
    : `
      <div class="board-body">
        <section class="board-main-col">
          ${renderQuestTrack(playData)}
          ${renderPhaseSpotlight(gameState, playData, boardData.players)}
          ${renderPlayersGrid(gameState, playData, boardData.players)}
        </section>
        ${renderPublicLog(playData, boardData.players)}
      </div>
    `;

  container.innerHTML = `
    <div class="board-stage">
      ${renderTopBar(roomId, phaseText, 'live')}
      ${bodyHtml}
    </div>
  `;

  bindFullscreenToggle(container);

  const nextLogList = container.querySelector('#boardLogList');
  if (nextLogList && prevScrollTop > 0) {
    nextLogList.scrollTop = prevScrollTop;
  }
}
