import { api } from './api/firebaseApp.js';
import * as cryptoUtils from './logic/crypto.js';
import { GameController } from './logic/GameController.js';
import { renderLobbyView } from './components/lobbyView.js';
import { renderHistoryView } from './components/historyView.js';
import { renderRoomView } from './components/roomView.js';
import { renderGamePhase } from './components/phases/GamePhaseManager.js';
import {
  renderBoardEntry,
  renderBoardLoading,
  renderBoardNotFound,
  renderBoardView,
  resetBoardRenderCache
} from './components/boardView.js';
import { parseBoardRoute, openPublicBoardWindow } from './utils/boardSanitizer.js';

const viewContainer = document.getElementById('view-container');
const boardRoot = document.getElementById('board-root');
const headerStatus = document.querySelector('.header-phase-pill');
const headerBoardBtn = document.getElementById('headerBoardBtn');
const modalOverlay = document.getElementById('modal-overlay');
const modalBody = document.getElementById('modal-body');

const HEARTBEAT_INTERVAL_MS = 45000; // 45초 (호스트 무응답 임계치 3분 대비 충분, 트래픽 18배 절감)

let appState = {
  view: 'lobby', // 'lobby', 'history', 'room', 'game', 'board'
  roomId: null,
  myUserId: null,
  myNickname: null,
  currentHostId: null,
  isHost: false,
  playersData: {},
  gameState: 'lobby',
  playData: null,
  historyItems: [],
  cryptoKeyPair: null,
  myDecryptedRole: null,
  myDecryptedSecrets: null,
  myKnownAllyIds: [],
  lastEncryptedRoleKey: null,

  historyLastKey: null,
  hasMoreHistory: true,
  isLoadingHistory: false
};

const gameController = new GameController(api, () => appState);

let isProcessingTransition = false;
let heartbeatInterval = null;
let activeBoardRoomId = null;

function resetDecryptedRoleState() {
  appState.myDecryptedRole = null;
  appState.myDecryptedSecrets = null;
  appState.myKnownAllyIds = [];
  appState.lastEncryptedRoleKey = null;
}

function generateSixDigitRoomCode() {
  const num = crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000;
  return num.toString();
}

async function createAndPersistPlayerKeyPair() {
  const keyPair = await cryptoUtils.generateKeyPair();
  const pubKeyPem = await cryptoUtils.exportPublicKey(keyPair.publicKey);
  const privKeyPem = await cryptoUtils.exportPrivateKey(keyPair.privateKey);
  appState.cryptoKeyPair = keyPair;
  return { pubKeyPem, privKeyPem };
}

function init() {
  if (headerBoardBtn) {
    headerBoardBtn.onclick = () => {
      if (appState.roomId) openPublicBoardWindow(appState.roomId);
    };
  }

  window.addEventListener('hashchange', handleRouteChange);
  handleRouteChange();
}

function handleRouteChange() {
  const route = parseBoardRoute(window.location.hash);
  if (route.isBoard) {
    enterBoardMode(route.roomId);
  } else {
    exitBoardMode();
    initPlayerApp();
  }
}

function enterBoardMode(roomId) {
  // Strictly read-only: stop any player heartbeat/listeners, never touch avalon_session
  api.unsubscribeAll();
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }

  document.body.classList.add('board-mode');
  if (boardRoot) boardRoot.classList.remove('hidden');
  appState.view = 'board';
  activeBoardRoomId = roomId;
  resetBoardRenderCache();

  const boardNavCallbacks = {
    onOpenRoom: (code) => {
      window.location.hash = `#/board/${encodeURIComponent(code)}`;
    },
    onGoLobby: () => {
      window.location.hash = '';
    }
  };

  if (!roomId) {
    renderBoardEntry(boardRoot, boardNavCallbacks);
    return;
  }

  renderBoardLoading(boardRoot, roomId);
  api.ensureAuth().finally(() => {
    if (appState.view !== 'board' || activeBoardRoomId !== roomId) return;
    api.subscribeToRoomBoard(roomId, (boardData) => {
      if (appState.view !== 'board' || activeBoardRoomId !== roomId) return;
      if (!boardData) {
        renderBoardNotFound(boardRoot, roomId, boardNavCallbacks, false);
        return;
      }
      if (boardData._error) {
        renderBoardNotFound(boardRoot, roomId, boardNavCallbacks, true);
        return;
      }
      renderBoardView(boardRoot, roomId, boardData);
    });
  });
}

function exitBoardMode() {
  const wasBoard = document.body.classList.contains('board-mode');
  document.body.classList.remove('board-mode');
  if (boardRoot) {
    boardRoot.classList.add('hidden');
    boardRoot.innerHTML = '';
  }
  activeBoardRoomId = null;
  resetBoardRenderCache();
  if (wasBoard) {
    api.unsubscribeAll();
  }
}

async function initPlayerApp() {
  await api.ensureAuth();
  if (parseBoardRoute(window.location.hash).isBoard) return;

  const savedSession = localStorage.getItem('avalon_session');
  if (!savedSession) {
    renderLobby();
    return;
  }

  let sessionData = null;
  try {
    sessionData = JSON.parse(savedSession);
  } catch {
    localStorage.removeItem('avalon_session');
    renderLobby();
    return;
  }

  try {
    const room = await api.getRoom(sessionData.roomId);
    if (parseBoardRoute(window.location.hash).isBoard) return;
    if (room && room.players && room.players[sessionData.userId]) {
      appState.roomId = sessionData.roomId;
      appState.myUserId = sessionData.userId;
      appState.myNickname = sessionData.nickname;

      // 새로고침 / 모바일 백그라운드 복귀 시 저장된 개인키 복원
      if (sessionData.privateKeyPem) {
        try {
          const privateKey = await cryptoUtils.importPrivateKey(sessionData.privateKeyPem);
          appState.cryptoKeyPair = { privateKey };
        } catch (err) {
          console.warn("세션 개인키 복원 실패:", err);
        }
      }

      startRoomSync();
    } else {
      localStorage.removeItem('avalon_session');
      renderLobby();
    }
  } catch (err) {
    console.error("세션 복구 중 오류:", err);
    renderLobby();
  }
}

function updateHeader() {
  if (appState.view === 'lobby') headerStatus.innerText = '로비 (대기실)';
  else if (appState.view === 'history') headerStatus.innerText = '과거 기록 보관소';
  else if (appState.view === 'room') headerStatus.innerText = `접속 중 [${appState.roomId}]`;
  else headerStatus.innerText = `게임 진행 중 [${appState.roomId}]`;

  if (headerBoardBtn) {
    const showBoardShortcut = (appState.view === 'room' || appState.view === 'game') && Boolean(appState.roomId);
    headerBoardBtn.classList.toggle('hidden', !showBoardShortcut);
  }
}

// ========================
// Views Navigation
// ========================
function renderLobby() {
  appState.view = 'lobby';
  resetDecryptedRoleState();
  updateHeader();
  renderLobbyView(viewContainer, {
    onJoin: async (nickname, roomCode) => {
      const authUid = await api.ensureAuth();
      const room = await api.getRoom(roomCode);
      if (!room) return alert("존재하지 않는 방입니다.");
      if (room.gameState !== 'lobby') return alert("이미 게임이 진행 중입니다.");

      const existingPlayers = Object.values(room.players || {});
      if (existingPlayers.length >= 10) {
        return alert("방 정원(최대 10명)이 가득 찼습니다.");
      }
      const normalizedNick = nickname.trim().toLowerCase();
      if (existingPlayers.some(p => String(p?.nickname || '').trim().toLowerCase() === normalizedNick)) {
        return alert("이미 같은 닉네임이 방에 있습니다. 다른 닉네임을 입력해주세요.");
      }

      const { pubKeyPem, privKeyPem } = await createAndPersistPlayerKeyPair();
      const userId = (authUid && !room.players?.[authUid])
        ? authUid
        : ('p_' + Date.now() + Math.floor(Math.random() * 1000));
      await api.joinRoom(roomCode, userId, nickname, pubKeyPem);

      localStorage.setItem('avalon_session', JSON.stringify({
        roomId: roomCode,
        userId,
        nickname,
        privateKeyPem: privKeyPem
      }));
      appState.roomId = roomCode;
      appState.myUserId = userId;
      appState.myNickname = nickname;
      startRoomSync();
    },
    onCreateRoom: (nickname) => {
      modalBody.innerHTML = `
        <h3 style="color: var(--gold-primary); margin-top:0;">방 생성 권한 확인</h3>
        <p style="font-size: 0.9rem; margin-bottom: 15px;">관리자 비밀번호를 입력하세요.</p>
        <input type="password" id="adminPwd" class="input-modern" style="text-align: center; letter-spacing: 5px;">
        <div class="action-row" style="margin-top: 15px;">
          <button id="btnConfirmPwd" class="btn-primary">확인</button>
          <button id="btnCancelPwd" class="btn-danger">취소</button>
        </div>
      `;
      modalOverlay.classList.remove('hidden');

      const pwdInput = document.getElementById('adminPwd');
      pwdInput.focus();
      pwdInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') document.getElementById('btnConfirmPwd').click();
      });

      document.getElementById('btnCancelPwd').onclick = () => modalOverlay.classList.add('hidden');
      const confirmPwdBtn = document.getElementById('btnConfirmPwd');
      confirmPwdBtn.onclick = async () => {
        if (confirmPwdBtn.disabled) return;
        confirmPwdBtn.disabled = true;
        try {
          const authUid = await api.ensureAuth();
          const pwd = document.getElementById('adminPwd').value;
          let newCode = '';
          let created = false;
          let authFailed = false;

          // 충돌 시 최대 5회 재추첨
          for (let attempt = 0; attempt < 5; attempt++) {
            newCode = generateSixDigitRoomCode();
            const res = await api.createRoom(newCode, pwd);
            if (res.ok) {
              created = true;
              break;
            }
            if (res.reason !== 'exists') {
              authFailed = true;
              break;
            }
          }

          if (created) {
            modalOverlay.classList.add('hidden');

            const { pubKeyPem, privKeyPem } = await createAndPersistPlayerKeyPair();
            const userId = authUid || ('p_' + Date.now() + Math.floor(Math.random() * 1000));
            await api.joinRoom(newCode, userId, nickname, pubKeyPem);

            localStorage.setItem('avalon_session', JSON.stringify({
              roomId: newCode,
              userId,
              nickname,
              privateKeyPem: privKeyPem
            }));
            appState.roomId = newCode;
            appState.myUserId = userId;
            appState.myNickname = nickname;
            startRoomSync();
          } else if (authFailed) {
            alert("방 생성에 실패했습니다. 비밀번호를 확인해주세요.");
          } else {
            alert("방 코드 생성에 실패했습니다. 다시 시도해주세요.");
          }
        } finally {
          confirmPwdBtn.disabled = false;
        }
      };
    },
    onOpenHistory: () => {
      modalBody.innerHTML = `
        <h3 style="color: var(--gold-primary); margin-top:0;">게임 기록 조회 권한</h3>
        <p style="font-size: 0.9rem; margin-bottom: 15px;">관리자 비밀번호를 입력하세요.</p>
        <input type="password" id="historyPwd" class="input-modern" style="text-align: center; letter-spacing: 5px;">
        <div class="action-row" style="margin-top: 15px;">
          <button id="btnConfirmHistoryPwd" class="btn-primary">확인</button>
          <button id="btnCancelHistoryPwd" class="btn-danger">취소</button>
        </div>
      `;
      modalOverlay.classList.remove('hidden');

      const historyPwdInput = document.getElementById('historyPwd');
      historyPwdInput.focus();
      historyPwdInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') document.getElementById('btnConfirmHistoryPwd').click();
      });

      document.getElementById('btnCancelHistoryPwd').onclick = () => modalOverlay.classList.add('hidden');
      const confirmHistoryBtn = document.getElementById('btnConfirmHistoryPwd');
      confirmHistoryBtn.onclick = async () => {
        if (confirmHistoryBtn.disabled) return;
        const pwd = document.getElementById('historyPwd').value;
        if (!pwd) return alert("비밀번호를 입력하세요.");

        confirmHistoryBtn.disabled = true;
        try {
          await api.ensureAuth();
          const isValid = await api.verifyAdmin(pwd);
          if (!isValid) {
            alert("비밀번호가 일치하지 않거나 조회 권한이 없습니다.");
            return;
          }

          modalOverlay.classList.add('hidden');

          appState.view = 'history';
          updateHeader();

          appState.historyItems = [];
          appState.historyLastKey = null;
          appState.hasMoreHistory = true;
          appState.isLoadingHistory = false;

          const refreshHistoryView = (isInitial = false) => {
            if (appState.view !== 'history') return;
            renderHistoryView(viewContainer, appState.historyItems, {
              onClose: () => { appState.historyItems = []; renderLobby(); },
              onDelete: async (id) => {
                await api.deleteGameHistory(id);
                appState.historyItems = appState.historyItems.filter(([key]) => key !== id);
                refreshHistoryView(true);
              },
              onLoadMore: async () => {
                if (appState.isLoadingHistory || !appState.hasMoreHistory) return;
                appState.isLoadingHistory = true;
                try {
                  const data = await api.fetchHistoryPage(10, appState.historyLastKey);
                  let entries = Object.entries(data).sort((a, b) => a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0));
                  if (appState.historyLastKey) {
                    entries = entries.filter(([key]) => key !== appState.historyLastKey);
                  }
                  if (entries.length === 0) {
                    appState.hasMoreHistory = false;
                  } else {
                    entries.reverse();
                    appState.historyLastKey = entries[entries.length - 1][0];
                    appState.historyItems.push(...entries);
                  }
                  refreshHistoryView(false);
                } finally {
                  appState.isLoadingHistory = false;
                }
              },
              hasMore: appState.hasMoreHistory,
              isInitial: isInitial
            });
          };

          appState.isLoadingHistory = true;
          refreshHistoryView(true);

          try {
            const data = await api.fetchHistoryPage(10);
            let entries = Object.entries(data).sort((a, b) => a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0));
            if (entries.length < 10) appState.hasMoreHistory = false;
            entries.reverse();
            if (entries.length > 0) {
              appState.historyLastKey = entries[entries.length - 1][0];
              appState.historyItems = entries;
            }
            refreshHistoryView(true);
          } catch (err) {
            console.error("Failed to fetch history:", err);
            alert("게임 기록을 불러오는 중 오류가 발생했습니다: " + err.message);
          } finally {
            appState.isLoadingHistory = false;
          }
        } finally {
          confirmHistoryBtn.disabled = false;
        }
      };
    },
    onOpenBoard: (code) => {
      openPublicBoardWindow(code);
    }
  });
}

function scheduleHostTransition(delayMs, fn) {
  isProcessingTransition = true;
  setTimeout(() => {
    Promise.resolve()
      .then(fn)
      .catch((err) => console.error("단계 전환 처리 중 오류:", err))
      .finally(() => { isProcessingTransition = false; });
  }, delayMs);
}

function startRoomSync() {
  api.unsubscribeAll();
  api.setupPresence(appState.roomId, appState.myUserId);

  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(() => {
    if (appState.roomId && appState.myUserId) api.updateHeartbeat(appState.roomId, appState.myUserId);
  }, HEARTBEAT_INTERVAL_MS);

  api.subscribeToHost(appState.roomId, (hostId) => {
    appState.currentHostId = hostId;
    appState.isHost = hostId === appState.myUserId;
    refreshCurrentView();
  });

  api.subscribeToPlayers(appState.roomId, async (players) => {
    const oldPlayers = appState.playersData || {};
    const newPlayers = players || {};

    let changed = false;
    const oldKeys = Object.keys(oldPlayers);
    const newKeys = Object.keys(newPlayers);
    if (oldKeys.length !== newKeys.length) changed = true;
    else {
      for (const key of newKeys) {
        if (!oldPlayers[key] ||
            oldPlayers[key].isOnline !== newPlayers[key].isOnline ||
            oldPlayers[key].isReady !== newPlayers[key].isReady ||
            oldPlayers[key].role !== newPlayers[key].role ||
            oldPlayers[key].nickname !== newPlayers[key].nickname ||
            JSON.stringify(oldPlayers[key].encryptedRole) !== JSON.stringify(newPlayers[key].encryptedRole)) {
          changed = true;
          break;
        }
      }
    }

    appState.playersData = newPlayers;
    api.claimHost(appState.roomId, appState.currentHostId, appState.myUserId, appState.playersData);

    // 복호화 로직 (새 판이 시작되어 encryptedRole이 갱신될 때마다 재복호화)
    const myData = appState.playersData[appState.myUserId];
    const encKey = myData?.encryptedRole?.iv || null;
    if (myData && myData.encryptedRole && appState.cryptoKeyPair?.privateKey && encKey !== appState.lastEncryptedRoleKey) {
      const decrypted = await cryptoUtils.decryptData(appState.cryptoKeyPair.privateKey, myData.encryptedRole);
      if (decrypted) {
        appState.myDecryptedRole = decrypted.role;
        appState.myDecryptedSecrets = decrypted.secretList;
        appState.myKnownAllyIds = decrypted.knownAllyIds || [];
        appState.lastEncryptedRoleKey = encKey;
        changed = true;
      }
    }

    // 만약 내가 방에서 튕겼다면 로비로 쫓겨남
    if (!appState.playersData[appState.myUserId]) {
      api.unsubscribeAll();
      if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
      }
      localStorage.removeItem('avalon_session');
      appState.roomId = null;
      renderLobby();
      return;
    }

    if (changed) {
      refreshCurrentView();
    }
  });

  api.subscribeToGameState(appState.roomId, (state) => {
    if (!state) return;
    appState.gameState = state;
    appState.view = state === 'lobby' ? 'room' : 'game';

    // 대기실로 복귀하면 모든 클라이언트(비방장 포함)의 이전 판 복호화 직업 초기화
    if (state === 'lobby') {
      resetDecryptedRoleState();
    }

    checkAndSaveHistory();

    updateHeader();
    refreshCurrentView();
  });

  api.subscribeToPlayData(appState.roomId, (pData) => {
    appState.playData = pData;

    if (pData && appState.gameState !== 'lobby' && appState.isHost && !isProcessingTransition) {
      const total = pData.playerOrder?.length || 0;
      const isConfirmPhase = appState.gameState === 'vote_result' || appState.gameState === 'quest_result';

      if (total > 0 && isConfirmPhase && pData.confirmations && Object.keys(pData.confirmations).length === total) {
        const snapshotState = appState.gameState;
        scheduleHostTransition(1000, () => gameController.handlePhaseTransition(snapshotState, appState.playData));
      } else if (total > 0 && appState.gameState === 'team_voting' && pData.votes && Object.keys(pData.votes).length === total) {
        scheduleHostTransition(500, () => gameController.processTeamVotes());
      } else if (appState.gameState === 'quest_voting' && pData.questVotes && pData.proposedTeam?.length > 0 && Object.keys(pData.questVotes).length === pData.proposedTeam.length) {
        scheduleHostTransition(1000, () => gameController.processQuestVotes());
      }
    }
    checkAndSaveHistory();
    refreshCurrentView();
  });
}

function checkAndSaveHistory() {
  if (appState.gameState === 'game_over' && appState.isHost && appState.playData && !appState.playData.historySaved) {
    const succCount = (appState.playData.questResults || []).filter(r => r === 'success').length;
    if (succCount >= 3 && !appState.playData.assassinatedTarget) {
      return;
    }
    gameController.handleGameOver();
  }
}

function refreshCurrentView() {
  if (appState.view === 'room') {
    renderRoomView(viewContainer, appState.roomId, appState.myUserId, appState.playersData, appState.isHost, appState.currentHostId, {
      onToggleReady: (val) => api.setPlayerReady(appState.roomId, appState.myUserId, val),
      onResetRoom: async () => {
        const updates = {
          [`rooms/${appState.roomId}/playData`]: null,
          [`rooms/${appState.roomId}/gameState`]: 'lobby'
        };
        for (const id of Object.keys(appState.playersData)) {
          updates[`rooms/${appState.roomId}/players/${id}/isReady`] = false;
          updates[`rooms/${appState.roomId}/players/${id}/encryptedRole`] = null;
        }
        await api.updateRoot(updates);
      },
      onDeleteRoom: async () => {
        const targetRoomId = appState.roomId;
        if (!targetRoomId) return;
        try {
          await api.updateRoot({
            [`rooms/${targetRoomId}`]: null
          });
        } catch (err) {
          // DB 규칙이 루트 삭제를 막는 경우 하위 노드(players/playData/host)를 정리해 전원 로비로 퇴장
          console.warn("방 루트 삭제 권한 거부, 하위 데이터 초기화로 폴백:", err?.message);
          await api.updateRoot({
            [`rooms/${targetRoomId}/players`]: null,
            [`rooms/${targetRoomId}/playData`]: null,
            [`rooms/${targetRoomId}/host`]: null,
            [`rooms/${targetRoomId}/gameState`]: 'lobby'
          });
        }
      },
      onStartGame: async (options) => {
        await gameController.startGame(options);
      },
      onOpenBoard: (roomId) => {
        openPublicBoardWindow(roomId);
      },
      onLeaveRoom: async () => {
        const leaveRoomId = appState.roomId;
        const leaveUserId = appState.myUserId;
        api.unsubscribeAll();
        if (heartbeatInterval) {
          clearInterval(heartbeatInterval);
          heartbeatInterval = null;
        }
        localStorage.removeItem('avalon_session');
        appState.roomId = null;
        appState.myUserId = null;
        appState.playersData = {};
        appState.playData = null;
        resetDecryptedRoleState();
        if (leaveRoomId && leaveUserId) {
          await api.leaveRoom(leaveRoomId, leaveUserId);
        }
        renderLobby();
      }
    });
  } else if (appState.view === 'game' && appState.playData) {
    renderGamePhase(
      viewContainer,
      appState.gameState,
      appState.playData,
      appState.myUserId,
      appState.playersData,
      appState.isHost,
      appState.myDecryptedRole,
      appState.myDecryptedSecrets,
      {
        onSubmitTeam: (teamIds) => {
          const tlItem = { type: 'team_proposed', leaderId: appState.myUserId, team: teamIds, attempt: (appState.playData.voteTrack || 0) + 1 };
          const tl = [...(appState.playData.timeline || []), tlItem];
          api.updateRoot({
            [`rooms/${appState.roomId}/playData/proposedTeam`]: teamIds,
            [`rooms/${appState.roomId}/playData/timeline`]: tl,
            [`rooms/${appState.roomId}/gameState`]: 'team_voting'
          });
        },
        onTeamVote: (voteStr) => {
          api.updatePlayData(appState.roomId, { [`votes/${appState.myUserId}`]: voteStr });
        },
        onQuestVote: async (voteStr) => {
          const roomPubKey = appState.playData?.roomPublicKey;
          if (roomPubKey) {
            const encVote = await cryptoUtils.encryptData(roomPubKey, voteStr);
            api.updatePlayData(appState.roomId, { [`questVotes/${appState.myUserId}`]: encVote });
          } else {
            const hostPubKey = appState.playersData[appState.currentHostId]?.publicKey;
            if (hostPubKey) {
              const encVote = await cryptoUtils.encryptData(hostPubKey, voteStr);
              api.updatePlayData(appState.roomId, { [`questVotes/${appState.myUserId}`]: encVote });
            }
          }
        },
        onConfirmResult: () => {
          api.submitConfirmation(appState.roomId, appState.myUserId);
        },
        onAssassinate: async (targetId) => {
          await gameController.assassinateTarget(targetId);
        },
        onRestart: () => {
          handleRestart();
        }
      },
      appState.myKnownAllyIds
    );
  }
}

async function handleRestart() {
  resetDecryptedRoleState();
  const updates = {
    [`rooms/${appState.roomId}/playData`]: null,
    [`rooms/${appState.roomId}/gameState`]: 'lobby'
  };
  for (const id of Object.keys(appState.playersData)) {
    updates[`rooms/${appState.roomId}/players/${id}/isReady`] = false;
    updates[`rooms/${appState.roomId}/players/${id}/encryptedRole`] = null;
  }
  await api.updateRoot(updates);
}

// Start
document.addEventListener('DOMContentLoaded', init);
