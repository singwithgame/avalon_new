// tests/unit.mjs
// Lightweight zero-dependency Node.js unit test suite for CI & local verification.
import assert from 'node:assert/strict';
import { ROLES, ALIGNMENT_RATIO } from '../src/logic/constants.js';
import {
  generateRoles,
  calculateTeamVoteResult,
  calculateQuestResult
} from '../src/logic/gameLogic.js';
import * as cryptoUtils from '../src/logic/crypto.js';
import { parseBoardRoute, sanitizeRoomForBoard } from '../src/utils/boardSanitizer.js';
import { renderQuestVoting } from '../src/components/phases/QuestVoting.js';
import { renderAssassin } from '../src/components/phases/Assassin.js';
import { renderGameOver } from '../src/components/phases/GameOver.js';
import { renderTeamVoting } from '../src/components/phases/TeamVoting.js';
import { renderConfirmBox } from '../src/components/phases/ConfirmBox.js';
import { renderTeamSelection } from '../src/components/phases/TeamSelection.js';
import { renderScoreboard } from '../src/components/phases/Scoreboard.js';

let passed = 0;
async function run(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('Running Avalon unit tests...');

await run('gameLogic: role generation respects alignment ratios (5~10 players)', () => {
  const evilSet = new Set([ROLES.ASSASSIN, ROLES.MORGANA, ROLES.MODRED, ROLES.OBERON, ROLES.MINION]);
  for (let count = 5; count <= 10; count++) {
    const roles = generateRoles(count, { percival: true, morgana: true, mordred: count >= 8, oberon: count >= 7 });
    assert.equal(roles.length, count);
    const evilCount = roles.filter(r => evilSet.has(r)).length;
    assert.equal(evilCount, ALIGNMENT_RATIO[count].evil);
    assert.equal(roles.length - evilCount, ALIGNMENT_RATIO[count].good);
    assert.ok(roles.includes(ROLES.MERLIN));
    assert.ok(roles.includes(ROLES.ASSASSIN));
  }
});

await run('gameLogic: 7+ player Round 4 requires 2 fails', () => {
  assert.equal(calculateQuestResult(['success', 'success', 'success', 'fail'], 3, 7).successStatus, 'success');
  assert.equal(calculateQuestResult(['success', 'success', 'fail', 'fail'], 3, 7).successStatus, 'fail');
  assert.equal(calculateQuestResult(['success', 'success', 'fail'], 3, 6).successStatus, 'fail');
  assert.equal(calculateQuestResult(['success', 'success', 'fail'], 2, 7).successStatus, 'fail');
});

await run('gameLogic: team vote majority strictly requires approve > reject', () => {
  assert.equal(calculateTeamVoteResult({ a: 'approve', b: 'approve', c: 'reject' }).passed, true);
  assert.equal(calculateTeamVoteResult({ a: 'approve', b: 'reject' }).passed, false);
});

await run('crypto: hybrid RSA-OAEP + AES-GCM encrypt/decrypt round-trip', async () => {
  const pair = await cryptoUtils.generateKeyPair();
  const pubPem = await cryptoUtils.exportPublicKey(pair.publicKey);
  const privPem = await cryptoUtils.exportPrivateKey(pair.privateKey);
  const importedPriv = await cryptoUtils.importPrivateKey(privPem);

  const payload = { role: ROLES.MERLIN, secretList: ['😈 <b>악당</b> (악)'], knownAllyIds: [] };
  const enc = await cryptoUtils.encryptData(pubPem, payload);
  assert.ok(enc && enc.encryptedAesKey && enc.encryptedData && enc.iv);

  const dec = await cryptoUtils.decryptData(importedPriv, enc);
  assert.deepEqual(dec, payload);
});

await run('boardSanitizer: parses board routes and strips all secrets', () => {
  assert.deepEqual(parseBoardRoute('#/board/481923'), { isBoard: true, roomId: '481923' });
  assert.deepEqual(parseBoardRoute('#/board'), { isBoard: true, roomId: null });
  assert.deepEqual(parseBoardRoute(''), { isBoard: false, roomId: null });

  const raw = {
    adminKey: 'ADMIN_SECRET',
    host: 'p1',
    gameState: 'team_voting',
    players: {
      p1: { nickname: '아서', isOnline: true, isReady: true, role: ROLES.MERLIN, encryptedRole: { iv: 'abc' }, publicKey: 'PUB' }
    },
    playData: {
      playerOrder: ['p1'],
      leaderIndex: 0,
      currentQuest: 0,
      voteTrack: 0,
      proposedTeam: ['p1'],
      votes: { p1: 'approve' },
      questVotes: { p1: { encryptedAesKey: 'ENC' } },
      roomPublicKey: 'RPUB',
      roomPrivateKey: 'RPRIV_SECRET',
      hostBackupRoles: { encryptedAesKey: 'BAK' },
      showBoardVoteHistory: false,
      timeline: [
        { type: 'team_voted', passed: true, approve: 1, reject: 0, votes: { p1: 'approve' } },
        { type: 'quest_result', result: 'success', successCount: 1, failCount: 0, questVotes: { p1: 'success' } }
      ]
    }
  };

  const safeOff = sanitizeRoomForBoard(raw);
  const text = JSON.stringify(safeOff);
  for (const forbidden of ['ADMIN_SECRET', '멀린', 'encryptedRole', 'RPRIV', 'hostBackupRoles', 'questVotes']) {
    assert.equal(text.includes(forbidden), false, `Leaked secret: ${forbidden}`);
  }
  assert.equal(safeOff.playData.revealedTeamVotes, null);
  assert.equal(safeOff.playData.timeline[0].votes, null);

  const safeOn = sanitizeRoomForBoard({
    ...raw,
    gameState: 'vote_result',
    playData: { ...raw.playData, showBoardVoteHistory: true }
  });
  assert.deepEqual(safeOn.playData.revealedTeamVotes, { p1: 'approve' });
  assert.deepEqual(safeOn.playData.timeline[0].votes, { p1: 'approve' });
});

await run('phase renderers: E2EE role support, XSS escaping, and missing-player safety', () => {
  const xss = '<img src=x onerror=alert(1)>';
  const players = {
    p1: { nickname: '아서', isOnline: true },
    p2: { nickname: xss, isOnline: true },
    p3: { nickname: '모르가나유저', isOnline: true }
  };

  // Evil player can submit Fail using decrypted myRole even when playersData[id].role is undefined
  const evilQuest = renderQuestVoting({ proposedTeam: ['p1', 'p2'] }, 'p2', players, ROLES.ASSASSIN);
  assert.equal(evilQuest.includes('disabled'), false);

  // Good player cannot submit Fail
  const goodQuest = renderQuestVoting({ proposedTeam: ['p1', 'p2'] }, 'p1', players, ROLES.MERLIN);
  assert.equal(goodQuest.includes('disabled'), true);

  // Already voted hides buttons
  const votedQuest = renderQuestVoting({ proposedTeam: ['p1'], questVotes: { p1: { iv: '1' } } }, 'p1', players, ROLES.MERLIN);
  assert.equal(votedQuest.includes('btnQuestSuccess'), false);

  // Assassin filters self & known allies
  const assHtml = renderAssassin({ playerOrder: ['p1', 'p2', 'p3'] }, players, ROLES.ASSASSIN, 'p2', ['p3']);
  assert.equal(assHtml.includes('value="p1"'), true);
  assert.equal(assHtml.includes('value="p2"'), false);
  assert.equal(assHtml.includes('value="p3"'), false);

  // GameOver uses revealedRoles & assassinationSuccess cleanly
  const overHtml = renderGameOver({
    playerOrder: ['p1', 'p2', 'p3'],
    questResults: ['success', 'success', 'success'],
    assassinatedTarget: 'p1',
    assassinationSuccess: true,
    revealedRoles: { p1: ROLES.MERLIN, p2: ROLES.ASSASSIN, p3: ROLES.MORGANA }
  }, players, true);
  assert.equal(overHtml.includes('멀린 암살 성공(아서)'), true);
  assert.equal(overHtml.includes('undefined'), false);

  // XSS escaping & missing player safety
  const tvHtml = renderTeamVoting({ proposedTeam: ['p1', 'p2', 'missing'] }, 'p1', players);
  assert.equal(tvHtml.includes('<img'), false);
  const cbHtml = renderConfirmBox('vote_result', {
    playerOrder: ['p1', 'p2'],
    lastVoteResult: { passed: true, approve: 2, reject: 0 },
    confirmations: { p1: true }
  }, 'p1', players, false);
  assert.equal(cbHtml.includes('<img'), false);
  // 1-tick skew safety: ConfirmBox must not throw when lastVoteResult / lastQuestResult has not arrived yet
  const cbSkewVote = renderConfirmBox('vote_result', { playerOrder: ['p1', 'p2'] }, 'p1', players, false);
  assert.equal(cbSkewVote.includes('불러오는 중'), true);
  const cbSkewQuest = renderConfirmBox('quest_result', { playerOrder: ['p1', 'p2'] }, 'p1', players, false);
  assert.equal(cbSkewQuest.includes('불러오는 중'), true);
  const tsHtml = renderTeamSelection({ playerOrder: ['p1', 'p2', 'missing'], leaderIndex: 0, currentQuest: 0 }, players, 'p1');
  assert.equal(tsHtml.includes('<img'), false);
  const sbHtml = renderScoreboard({ playerOrder: ['p1', 'p2', 'missing'], leaderIndex: 0, currentQuest: 0, voteTrack: 0 }, 5, players);
  assert.equal(sbHtml.includes('<img'), false);
});

console.log(`All ${passed} unit tests passed!`);
