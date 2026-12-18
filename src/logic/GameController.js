import { generateRoles, initializePlayData, calculateTeamVoteResult, calculateQuestResult } from './gameLogic.js';
import { ALIGNMENT_RATIO, ROLES } from './constants.js';
import { generateMarkdownHistory } from './markdownGen.js';
import { escapeHtml } from '../utils/domUtils.js';
import * as cryptoUtils from './crypto.js';

export class GameController {
  constructor(api, getAppState) {
    this.api = api;
    this.getAppState = getAppState; // () => appState
    this.isSavingHistory = false;
  }

  async decryptHostBackupRoles(pData) {
    if (!pData || !pData.hostBackupRoles || !pData.roomPrivateKey) return {};
    const roomPrivateKeyObj = await cryptoUtils.importPrivateKey(pData.roomPrivateKey);
    const dec = await cryptoUtils.decryptData(roomPrivateKeyObj, pData.hostBackupRoles);
    return dec && typeof dec === 'object' ? dec : {};
  }

  async startGame(options) {
    const appState = this.getAppState();
    const playerIds = Object.keys(appState.playersData).filter(id => appState.playersData[id].isOnline !== false);
    const playerCount = playerIds.length;

    // 정원 초과 검증
    const ratio = ALIGNMENT_RATIO[playerCount];
    if (!ratio) {
      alert(`게임 시작 오류: 5~10명일 때만 시작할 수 있습니다. (현재 ${playerCount}명)`);
      return;
    }
    const selectedEvilCount = (options.morgana ? 1 : 0) + (options.mordred ? 1 : 0) + (options.oberon ? 1 : 0) + 1; // 1은 필수 암살자
    const selectedGoodCount = (options.percival ? 1 : 0) + 1; // 1은 필수 멀린

    if (selectedEvilCount > ratio.evil) {
      alert(`직업 설정 오류: ${playerCount}인 게임의 악의 세력 정원은 ${ratio.evil}명입니다.\n(기본 암살자 포함 ${selectedEvilCount}명 선택됨)\n특수 직업을 줄여주세요.`);
      return;
    }
    if (selectedGoodCount > ratio.good) {
      alert(`직업 설정 오류: ${playerCount}인 게임의 선의 세력 정원은 ${ratio.good}명입니다.\n(기본 멀린 포함 ${selectedGoodCount}명 선택됨)\n특수 직업을 줄여주세요.`);
      return;
    }

    const roles = generateRoles(playerCount, options);
    const updates = {};
    const hostEncryptedRoles = {};

    // 플레이어별 직업 암호화를 병렬 처리해 시작 지연 최소화
    await Promise.all(playerIds.map(async (pId, i) => {
      const role = roles[i];
      const secretList = [];
      const knownAllyIds = [];
      const isEvil = [ROLES.ASSASSIN, ROLES.MORGANA, ROLES.MODRED, ROLES.OBERON, ROLES.MINION].includes(role);

      for (let j = 0; j < playerIds.length; j++) {
        if (i === j) continue;
        const targetId = playerIds[j];
        const targetRole = roles[j];
        const targetP = appState.playersData[targetId];
        const safeNick = escapeHtml(targetP?.nickname || '플레이어');
        const targetIsEvil = [ROLES.ASSASSIN, ROLES.MORGANA, ROLES.MODRED, ROLES.OBERON, ROLES.MINION].includes(targetRole);

        if (role === ROLES.MERLIN) {
          if (targetIsEvil && targetRole !== ROLES.MODRED) secretList.push(`😈 <b>${safeNick}</b> (악)`);
        } else if (role === ROLES.PERCIVAL) {
          if (targetRole === ROLES.MERLIN || targetRole === ROLES.MORGANA) secretList.push(`🧙‍♂️ <b>${safeNick}</b> (멀린 또는 모르가나)`);
        } else if (isEvil && role !== ROLES.OBERON) {
          if (targetIsEvil && targetRole !== ROLES.OBERON) {
            secretList.push(`🤝 <b>${safeNick}</b> (같은 편)`);
            knownAllyIds.push(targetId);
          }
        }
      }

      const payload = { role, secretList, knownAllyIds };
      const pubKeyPem = appState.playersData[pId]?.publicKey;
      if (pubKeyPem) {
        const encryptedPayload = await cryptoUtils.encryptData(pubKeyPem, payload);
        updates[`rooms/${appState.roomId}/players/${pId}/encryptedRole`] = encryptedPayload;
      }
      hostEncryptedRoles[pId] = role;
      updates[`rooms/${appState.roomId}/players/${pId}/role`] = null; // Remove plaintext role
      updates[`rooms/${appState.roomId}/players/${pId}/isReady`] = false;
    }));

    const newPlayData = initializePlayData(playerIds);
    newPlayData.showBoardVoteHistory = Boolean(options?.showBoardVoteHistory);

    const roomKeyPair = await cryptoUtils.generateKeyPair();
    const roomPubKeyPem = await cryptoUtils.exportPublicKey(roomKeyPair.publicKey);
    const roomPrivKeyPem = await cryptoUtils.exportPrivateKey(roomKeyPair.privateKey);

    newPlayData.roomPublicKey = roomPubKeyPem;
    newPlayData.roomPrivateKey = roomPrivKeyPem;
    newPlayData.hostBackupRoles = await cryptoUtils.encryptData(roomPubKeyPem, hostEncryptedRoles);

    // 단일 원자적 업데이트로 플레이어 암호화 직업·준비 초기화·playData·gameState 일괄 반영
    updates[`rooms/${appState.roomId}/playData`] = newPlayData;
    updates[`rooms/${appState.roomId}/gameState`] = 'team_selection';
    await this.api.updateRoot(updates);
  }

  async processTeamVotes() {
    const appState = this.getAppState();
    const pData = appState.playData;
    if (!pData || appState.gameState !== 'team_voting') return;
    const result = calculateTeamVoteResult(pData.votes || {});

    const tlItem = { type: 'team_voted', passed: result.passed, approve: result.approve, reject: result.reject, votes: pData.votes || {} };
    const tl = [...(pData.timeline || []), tlItem];

    const updates = {
      [`rooms/${appState.roomId}/playData/lastVoteResult`]: result,
      [`rooms/${appState.roomId}/playData/confirmations`]: {},
      [`rooms/${appState.roomId}/playData/timeline`]: tl,
      [`rooms/${appState.roomId}/gameState`]: 'vote_result'
    };
    if (!result.passed) {
      updates[`rooms/${appState.roomId}/playData/voteTrack`] = (pData.voteTrack || 0) + 1;
    }

    await this.api.updateRoot(updates);
  }

  async processQuestVotes() {
    const appState = this.getAppState();
    const pData = appState.playData;
    if (!pData || appState.gameState !== 'quest_voting') return;

    const rawVotes = [];
    if (appState.myUserId === appState.currentHostId && pData.roomPrivateKey) {
      const roomPrivateKeyObj = await cryptoUtils.importPrivateKey(pData.roomPrivateKey);
      for (const [voterId, encVote] of Object.entries(pData.questVotes || {})) {
        if (typeof encVote === 'object' && encVote.encryptedAesKey) {
          const decryptedVoteStr = await cryptoUtils.decryptData(roomPrivateKeyObj, encVote);
          if (decryptedVoteStr) rawVotes.push(decryptedVoteStr);
          else console.warn(`원정 투표 복호화 실패 (voter: ${voterId})`);
        } else {
          rawVotes.push(encVote);
        }
      }
    } else {
      for (const encVote of Object.values(pData.questVotes || {})) {
        if (typeof encVote !== 'object') rawVotes.push(encVote);
      }
    }

    const result = calculateQuestResult(rawVotes, pData.currentQuest, pData.playerOrder.length);

    const qResults = [...(pData.questResults || []), result.successStatus];
    const qDetails = [...(pData.questDetails || []), { s: result.successCount, f: result.failCount }];

    const tlItem = {
      type: 'quest_result',
      result: result.successStatus,
      successCount: result.successCount,
      failCount: result.failCount,
      questVotes: pData.questVotes
    };
    const tl = [...(pData.timeline || []), tlItem];

    await this.api.updateRoot({
      [`rooms/${appState.roomId}/playData/lastQuestResult`]: result,
      [`rooms/${appState.roomId}/playData/confirmations`]: {},
      [`rooms/${appState.roomId}/playData/questResults`]: qResults,
      [`rooms/${appState.roomId}/playData/questDetails`]: qDetails,
      [`rooms/${appState.roomId}/playData/timeline`]: tl,
      [`rooms/${appState.roomId}/gameState`]: 'quest_result'
    });
  }

  async handlePhaseTransition(currentState, pData) {
    const appState = this.getAppState();
    if (!pData || appState.gameState !== currentState) return;
    const base = `rooms/${appState.roomId}`;

    if (currentState === 'vote_result') {
      if (pData.lastVoteResult?.passed) {
        await this.api.updateRoot({
          [`${base}/playData/questVotes`]: null,
          [`${base}/playData/confirmations`]: null,
          [`${base}/gameState`]: 'quest_voting'
        });
      } else if (pData.voteTrack >= 5) {
        const revealedRoles = await this.decryptHostBackupRoles(pData);
        await this.api.updateRoot({
          [`${base}/playData/revealedRoles`]: revealedRoles,
          [`${base}/gameState`]: 'game_over'
        });
      } else {
        const nextLeader = (pData.leaderIndex + 1) % pData.playerOrder.length;
        await this.api.updateRoot({
          [`${base}/playData/leaderIndex`]: nextLeader,
          [`${base}/playData/proposedTeam`]: null,
          [`${base}/playData/votes`]: null,
          [`${base}/playData/confirmations`]: null,
          [`${base}/gameState`]: 'team_selection'
        });
      }
    } else if (currentState === 'quest_result') {
      const failsCount = (pData.questResults || []).filter(r => r === 'fail').length;
      const succCount = (pData.questResults || []).filter(r => r === 'success').length;

      if (failsCount >= 3) {
        const revealedRoles = await this.decryptHostBackupRoles(pData);
        await this.api.updateRoot({
          [`${base}/playData/revealedRoles`]: revealedRoles,
          [`${base}/gameState`]: 'game_over'
        });
      } else if (succCount >= 3) {
        await this.api.updateRoot({
          [`${base}/playData/confirmations`]: null,
          [`${base}/gameState`]: 'assassin_phase'
        });
      } else {
        const nextLeader = (pData.leaderIndex + 1) % pData.playerOrder.length;
        const tlItem = { type: 'quest_start', round: pData.currentQuest + 2 };
        await this.api.updateRoot({
          [`${base}/playData/currentQuest`]: pData.currentQuest + 1,
          [`${base}/playData/leaderIndex`]: nextLeader,
          [`${base}/playData/voteTrack`]: 0,
          [`${base}/playData/proposedTeam`]: null,
          [`${base}/playData/votes`]: null,
          [`${base}/playData/questVotes`]: null,
          [`${base}/playData/confirmations`]: null,
          [`${base}/playData/timeline`]: [...(pData.timeline || []), tlItem],
          [`${base}/gameState`]: 'team_selection'
        });
      }
    }
  }

  async assassinateTarget(targetId) {
    const appState = this.getAppState();
    const pData = appState.playData;
    if (!pData || appState.gameState !== 'assassin_phase') return;

    const assassinId = appState.myUserId;
    const revealedRoles = await this.decryptHostBackupRoles(pData);
    const targetRole = revealedRoles[targetId] || appState.playersData[targetId]?.role;
    const success = targetRole === ROLES.MERLIN;

    const tlItem = { type: 'assassination', assassinId, targetId, success };
    const tl = [...(pData.timeline || []), tlItem];
    const base = `rooms/${appState.roomId}`;

    await this.api.updateRoot({
      [`${base}/playData/revealedRoles`]: revealedRoles,
      [`${base}/playData/assassinatedTarget`]: targetId,
      [`${base}/playData/assassinationSuccess`]: success,
      [`${base}/playData/timeline`]: tl,
      [`${base}/gameState`]: 'game_over'
    });
  }

  async handleGameOver() {
    const appState = this.getAppState();
    if (this.isSavingHistory || (appState.playData && appState.playData.historySaved)) return;
    this.isSavingHistory = true;
    const pData = appState.playData;

    try {
      let rolesForHistory = pData.revealedRoles || {};
      if (Object.keys(rolesForHistory).length === 0 && appState.myUserId === appState.currentHostId) {
        rolesForHistory = await this.decryptHostBackupRoles(pData);
      }

      const fakePlayersData = JSON.parse(JSON.stringify(appState.playersData));
      for (const pId in fakePlayersData) {
        if (rolesForHistory[pId]) fakePlayersData[pId].role = rolesForHistory[pId];
        else fakePlayersData[pId].role = '??? (복호화 불가)';
      }

      const fakePlayData = JSON.parse(JSON.stringify(appState.playData));
      const decryptedTimeline = fakePlayData.timeline || [];
      if (appState.myUserId === appState.currentHostId && pData.roomPrivateKey) {
        const roomPrivateKeyObj = await cryptoUtils.importPrivateKey(pData.roomPrivateKey);
        for (let evt of decryptedTimeline) {
          if (evt.type === 'quest_result' && evt.questVotes) {
            const decryptedQVotes = {};
            for (const [vId, encVote] of Object.entries(evt.questVotes)) {
              if (typeof encVote === 'object' && encVote.encryptedAesKey) {
                const dVote = await cryptoUtils.decryptData(roomPrivateKeyObj, encVote);
                if (dVote) decryptedQVotes[vId] = dVote;
              } else {
                decryptedQVotes[vId] = encVote;
              }
            }
            evt.questVotes = decryptedQVotes;
          }
        }
      }
      fakePlayData.timeline = decryptedTimeline;

      const md = generateMarkdownHistory(appState.roomId, fakePlayersData, fakePlayData);
      const now = new Date();

      await this.api.saveGameHistory({
        roomId: appState.roomId,
        date: now.toLocaleDateString('ko-KR') + ' ' + now.toLocaleTimeString('ko-KR'),
        markdown: md
      });

      const finalUpdates = { historySaved: true };
      if (!pData.revealedRoles && Object.keys(rolesForHistory).length > 0) {
        finalUpdates.revealedRoles = rolesForHistory;
      }
      await this.api.updatePlayData(appState.roomId, finalUpdates);
    } finally {
      this.isSavingHistory = false;
    }
  }
}
