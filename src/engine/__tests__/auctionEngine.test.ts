import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GLOBAL_BID_INCREMENTS_INR,
  OFFICIAL_PLAYERS,
  OFFICIAL_STARTING_PURSE_INR,
  ONE_CRORE_INR,
  SUPPLIED_CAPTAIN_PORTRAITS,
  formatINR,
} from '../../config/tournamentConfig';
import {
  cloneDefaultState,
  loadAuctionState,
  saveAuctionState,
} from '../../data/defaultState';
import {
  acknowledgeSaleAndProceed,
  autoCompleteRemainingSquad,
  buildAnalyticsJSON,
  buildResultsCSV,
  completeSpin,
  computeAuctionAnalytics,
  computeFinancialSnapshot,
  enterAuction,
  evaluateForceBuy,
  executeForceBuyCoinFlip,
  finalizeBidSale,
  getNextValidBid,
  isOneTeamFull,
  pauseAuction,
  placeBid,
  quickDrawPlayer,
  releasePlayerFromTeam,
  resumeAuction,
  setGlobalBidIncrement,
  skipActivePlayer,
  startSpin,
  verifyAuctionInvariants,
} from '../auctionEngine';
import type { AuctionState } from '../../types/auction';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
  (globalThis as unknown as { localStorage: typeof mock }).localStorage = mock;
  return mock;
}

function drawAndEnterAuction(state: AuctionState, playerId: string): AuctionState {
  const s1 = startSpin(state);
  assert.equal(s1.ok, true, s1.error);
  const s2 = completeSpin(s1.state, playerId);
  assert.equal(s2.ok, true, s2.error);
  const s3 = enterAuction(s2.state);
  assert.equal(s3.ok, true, s3.error);
  return s3.state;
}

test('1. Global increments (₹5 Cr, ₹2 Cr, ₹1 Cr), switching mid-auction, and invalid increment rejection', () => {
  assert.deepEqual([...GLOBAL_BID_INCREMENTS_INR], [50_000_000, 20_000_000, 10_000_000]);

  const badInc = setGlobalBidIncrement(cloneDefaultState(), 5_000_000);
  assert.equal(badInc.ok, false);
  assert.match(badInc.error ?? '', /Only ₹5 Cr, ₹2 Cr, or ₹1 Cr/);

  let s = drawAndEnterAuction(cloneDefaultState(), 'p1');
  s = placeBid(s, 'alpha').state; // ₹25 Cr
  s = setGlobalBidIncrement(s, 50_000_000).state; // +₹5 Cr
  assert.equal(getNextValidBid(s), 30 * ONE_CRORE_INR);
  s = placeBid(s, 'bravo').state;
  s = setGlobalBidIncrement(s, 20_000_000).state; // +₹2 Cr
  assert.equal(getNextValidBid(s), 32 * ONE_CRORE_INR);
  s = placeBid(s, 'alpha').state;
  s = setGlobalBidIncrement(s, 10_000_000).state; // +₹1 Cr
  assert.equal(getNextValidBid(s), 33 * ONE_CRORE_INR);
  s = placeBid(s, 'bravo').state;

  const sold = finalizeBidSale(s);
  assert.equal(sold.ok, true);
  assert.equal(sold.record?.method, 'NORMAL_SOLD');
  assert.equal(sold.record?.price, 33 * ONE_CRORE_INR);
  assert.equal(sold.state.teams.bravo.purse, 67 * ONE_CRORE_INR);
});

test('2. Immediate Automatic Squad Completion at 1× Base Price when one team fills all 4 slots (no manual confirmation)', () => {
  let s = cloneDefaultState();
  // Team Ajay drafts the 4 cheapest players (Vansh 10, Manish 8, Prashanth 5, Deepak 5 = ₹28 Cr)
  // Leaving Ankur(25), Sreekar(20), Sai(15), Harsh(10) -> 1× sum = ₹70 Cr <= Team Arpit's ₹100 Cr!
  for (const pid of ['p5', 'p6', 'p7']) {
    s = drawAndEnterAuction(s, pid);
    s = placeBid(s, 'alpha').state;
    s = finalizeBidSale(s).state;
    s = acknowledgeSaleAndProceed(s).state;
  }

  // On the 4th player (p8 Deepak), finalizing sale IMMEDIATELY locks Team Ajay and auto-assigns p1..p4 at 1× base price!
  s = drawAndEnterAuction(s, 'p8');
  s = placeBid(s, 'alpha').state;
  const fourthSold = finalizeBidSale(s);
  assert.equal(fourthSold.ok, true, fourthSold.error);
  const immediateState = fourthSold.state;

  assert.equal(immediateState.teams.alpha.players.length, 4);
  assert.equal(immediateState.teams.alpha.spent, 28 * ONE_CRORE_INR);
  assert.equal(immediateState.teams.bravo.players.length, 4);
  assert.equal(immediateState.teams.bravo.spent, 70 * ONE_CRORE_INR);
  assert.equal(immediateState.teams.bravo.purse, 30 * ONE_CRORE_INR);
  assert.equal(immediateState.autoAssignedBatch.length, 4);
  assert.equal(immediateState.purchaseHistory.length, 8);

  for (const pid of ['p1', 'p2', 'p3', 'p4']) {
    const p = immediateState.players.find((pl) => pl.id === pid)!;
    assert.equal(p.status, 'SOLD');
    assert.equal(p.soldTo, 'bravo');
    assert.equal(p.soldPrice, p.basePrice); // exact 1× original base price
    assert.equal(p.soldMethod, 'AUTO_SOLD_BASE_PRICE');
  }

  const finalState = acknowledgeSaleAndProceed(immediateState).state;
  assert.equal(finalState.status, 'COMPLETED');

  const inv = verifyAuctionInvariants(finalState);
  assert.equal(inv.ok, true, inv.violations.join('; '));

  const csv = buildResultsCSV(finalState);
  assert.ok(csv.includes('NORMAL SOLD'));
  assert.ok(csv.includes('AUTO SOLD — BASE PRICE'));
});

test('3. Stops automatic assignment with clear Admin Warning if remaining team cannot afford a base price (no negative purse)', () => {
  // Construct an edge-case state (e.g. custom budget setup) where Team Ajay has 4/4,
  // Team Arpit has 2/4 with ₹12 Cr left, and remaining unsold players are Prashanth (₹5 Cr) and Ankur (₹25 Cr).
  let s = cloneDefaultState();
  s.teams.alpha.players = ['p2', 'p3', 'p4', 'p5'];
  s.teams.alpha.spent = 75 * ONE_CRORE_INR;
  s.teams.alpha.purse = 25 * ONE_CRORE_INR;

  s.teams.bravo.players = ['p6', 'p8'];
  s.teams.bravo.spent = 88 * ONE_CRORE_INR;
  s.teams.bravo.purse = 12 * ONE_CRORE_INR;

  s.players = s.players.map((p) => {
    if (['p2', 'p3', 'p4', 'p5'].includes(p.id)) {
      return { ...p, status: 'SOLD', soldTo: 'alpha', soldPrice: p.basePrice, soldMethod: 'NORMAL_SOLD' };
    }
    if (['p6', 'p8'].includes(p.id)) {
      return { ...p, status: 'SOLD', soldTo: 'bravo', soldPrice: 44 * ONE_CRORE_INR, soldMethod: 'NORMAL_SOLD' };
    }
    return p;
  });

  // Remaining AVAILABLE: p1 (Ankur ₹25 Cr) and p7 (Prashanth ₹5 Cr).
  // Ankur is first in pool and costs ₹25 Cr > ₹12 Cr -> MUST stop before going negative and emit adminWarning!
  const res = autoCompleteRemainingSquad(s);
  assert.ok(res.state.adminWarning);
  assert.match(res.state.adminWarning ?? '', /cannot afford Ankur's base price/i);
  assert.equal(res.state.teams.bravo.purse, 12 * ONE_CRORE_INR); // never negative!
  assert.equal(res.state.teams.bravo.players.length, 2);
});

test('4. No-bid Force Buy 2× coin flip & single-eligible team skip (when both teams < 4 slots)', () => {
  const sZero = drawAndEnterAuction(cloneDefaultState(), 'p1'); // Ankur ₹25 Cr -> 2× = ₹50 Cr
  const flipAjay = executeForceBuyCoinFlip(sZero, undefined, () => 0.1);
  assert.equal(flipAjay.ok, true);
  assert.equal(flipAjay.record?.method, 'FORCE_BUY_COIN_FLIP');
  assert.equal(flipAjay.record?.teamId, 'alpha');
  assert.equal(flipAjay.record?.price, 50 * ONE_CRORE_INR);

  const flipArpit = executeForceBuyCoinFlip(sZero, undefined, () => 0.9);
  assert.equal(flipArpit.ok, true);
  assert.equal(flipArpit.record?.teamId, 'bravo');
  assert.equal(flipArpit.record?.price, 50 * ONE_CRORE_INR);

  // If Team Ajay spent 75 Cr already (25 Cr left), on Sreekar (2× = 40 Cr), only Team Arpit is eligible -> auto-assign at 2× without flip
  let sSingle = drawAndEnterAuction(cloneDefaultState(), 'p1');
  sSingle = placeBid(sSingle, 'alpha').state; // 25 Cr (alpha)
  for (let i = 0; i < 10; i++) {
    sSingle = placeBid(sSingle, i % 2 === 0 ? 'bravo' : 'alpha', 50_000_000).state; // +5 Cr * 10 = 75 Cr (alpha)
  }
  assert.equal(sSingle.currentBid, 75 * ONE_CRORE_INR);
  assert.equal(sSingle.highestBidder, 'alpha');
  sSingle = finalizeBidSale(sSingle).state;
  sSingle = acknowledgeSaleAndProceed(sSingle).state;

  sSingle = drawAndEnterAuction(sSingle, 'p2'); // Sreekar 20 Cr -> 2× = 40 Cr > Ajay's 25 Cr
  const evalSingle = evaluateForceBuy(sSingle);
  assert.deepEqual(evalSingle.eligibleTeams, ['bravo']);
  assert.equal(evalSingle.wasCoinFlip, false);

  const autoSingle = executeForceBuyCoinFlip(sSingle);
  assert.equal(autoSingle.ok, true);
  assert.equal(autoSingle.record?.method, 'AUTO_ASSIGNED_ONLY_ELIGIBLE');
  assert.equal(autoSingle.record?.teamId, 'bravo');
  assert.equal(autoSingle.record?.price, 40 * ONE_CRORE_INR);
});

test('5. Double-click prevention, wheel lockout when 1 team full, refresh persistence, and undo/release', () => {
  installMockLocalStorage();

  let s = cloneDefaultState();
  for (const pid of ['p1', 'p2', 'p3']) {
    s = drawAndEnterAuction(s, pid);
    s = placeBid(s, 'alpha').state;
    s = finalizeBidSale(s).state;
    s = acknowledgeSaleAndProceed(s).state;
  }

  s = drawAndEnterAuction(s, 'p4');
  s = placeBid(s, 'alpha').state;
  const sold4 = finalizeBidSale(s);
  assert.equal(sold4.ok, true);
  const completedImmediate = sold4.state;

  // Double-click finalizeBidSale rejected
  const dupSale = finalizeBidSale(completedImmediate);
  assert.equal(dupSale.ok, false);

  // Attempting to spin when already full/completed is rejected
  const blockedSpin = startSpin({ ...completedImmediate, status: 'NEXT_PLAYER' });
  assert.equal(blockedSpin.ok, false);

  const done = acknowledgeSaleAndProceed(completedImmediate).state;
  saveAuctionState(done);
  const loaded = loadAuctionState();
  assert.equal(loaded.status, 'COMPLETED');
  assert.equal(loaded.teams.alpha.players.length, 4);
  assert.equal(loaded.teams.bravo.players.length, 4);
  assert.equal(loaded.teams.bravo.spent, 28 * ONE_CRORE_INR); // 10+8+5+5 = 28 Cr (1× Base)

  // Release one player and confirm exact refund & status transition
  const released = releasePlayerFromTeam(loaded, 'p8');
  assert.equal(released.ok, true);
  assert.equal(released.state.status, 'NEXT_PLAYER');
  assert.equal(released.state.teams.bravo.players.length, 3);
  assert.equal(released.state.teams.bravo.spent, 23 * ONE_CRORE_INR);
  assert.equal(released.state.teams.bravo.purse, 77 * ONE_CRORE_INR);
});

test('6. Complete 8-player simulation mixing Normal Sold, Coin Flip 2×, and 1× Auto-Sold + final invariants', () => {
  let s = cloneDefaultState();
  const seenIds = new Set<string>();
  let seed = 2026;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  while (s.status !== 'COMPLETED') {
    if (isOneTeamFull(s).oneFull) {
      const ack = acknowledgeSaleAndProceed(s);
      assert.equal(ack.ok, true, ack.error);
      s = ack.state;
      break;
    }

    const draw = quickDrawPlayer(s, rng);
    assert.equal(draw.ok, true, draw.error);
    s = draw.state;
    const pid = s.activePlayerId!;
    assert.equal(seenIds.has(pid), false);
    seenIds.add(pid);

    if (seenIds.size % 3 === 0 && evaluateForceBuy(s, rng).chosenTeam) {
      const forced = executeForceBuyCoinFlip(s, undefined, rng);
      assert.equal(forced.ok, true, forced.error);
      s = forced.state;
    } else {
      const inc = GLOBAL_BID_INCREMENTS_INR[seenIds.size % 3];
      s = setGlobalBidIncrement(s, inc).state;
      let bidder: 'alpha' | 'bravo' = seenIds.size % 2 === 0 ? 'alpha' : 'bravo';
      for (let step = 0; step < 3; step++) {
        const bidRes = placeBid(s, bidder);
        if (bidRes.ok) s = bidRes.state;
        bidder = bidder === 'alpha' ? 'bravo' : 'alpha';
      }
      if (s.highestBidder) {
        const sold = finalizeBidSale(s);
        assert.equal(sold.ok, true, sold.error);
        s = sold.state;
      } else {
        const forced = executeForceBuyCoinFlip(s, undefined, rng);
        assert.equal(forced.ok, true, forced.error);
        s = forced.state;
      }
    }

    // Track any players auto-assigned immediately upon filling 4th slot
    for (const tx of s.autoAssignedBatch) {
      assert.equal(seenIds.has(tx.playerId), false);
      seenIds.add(tx.playerId);
    }

    const ack = acknowledgeSaleAndProceed(s);
    assert.equal(ack.ok, true, ack.error);
    s = ack.state;
  }

  assert.equal(s.status, 'COMPLETED');
  assert.equal(seenIds.size, 8);
  assert.equal(s.teams.alpha.players.length, 4);
  assert.equal(s.teams.bravo.players.length, 4);
  assert.equal(s.teams.alpha.captainAvatar, SUPPLIED_CAPTAIN_PORTRAITS.alpha);
  assert.equal(s.teams.bravo.captainAvatar, SUPPLIED_CAPTAIN_PORTRAITS.bravo);
  assert.ok(s.teams.alpha.spent <= OFFICIAL_STARTING_PURSE_INR);
  assert.ok(s.teams.bravo.spent <= OFFICIAL_STARTING_PURSE_INR);

  const inv = verifyAuctionInvariants(s);
  assert.equal(inv.ok, true, inv.violations.join('; '));

  const fin = computeFinancialSnapshot(s);
  assert.equal(fin.combinedSpending + fin.leagueRemainingBudget, 200 * ONE_CRORE_INR);

  const csv = buildResultsCSV(s);
  for (const p of OFFICIAL_PLAYERS) {
    assert.ok(csv.includes(p.name));
  }
  assert.ok(csv.includes(formatINR(fin.alphaPurse)));
  assert.ok(csv.includes(formatINR(fin.bravoPurse)));
});

test('7. Admin Pause/Resume/Skip, Live Analytics calculations, and Sound Settings persistence', () => {
  installMockLocalStorage();
  let s = drawAndEnterAuction(cloneDefaultState(), 'p1'); // Ankur ₹25 Cr

  s = pauseAuction(s).state;
  assert.equal(s.isPaused, true);
  assert.equal(placeBid(s, 'alpha').ok, false);
  assert.equal(executeForceBuyCoinFlip(s, 'alpha').ok, false);

  s = resumeAuction(s).state;
  assert.equal(s.isPaused, false);
  s = placeBid(s, 'alpha').state;

  const skipped = skipActivePlayer(s);
  assert.equal(skipped.ok, true);
  s = skipped.state;
  assert.equal(s.activePlayerId, null);
  assert.equal(s.players.find((p) => p.id === 'p1')?.status, 'AVAILABLE');
  assert.equal(s.teams.alpha.purse, OFFICIAL_STARTING_PURSE_INR);

  s = drawAndEnterAuction(s, 'p1');
  s = placeBid(s, 'alpha').state;
  s = placeBid(s, 'bravo', 50_000_000).state;
  s = finalizeBidSale(s).state;
  s = acknowledgeSaleAndProceed(s).state;

  s = drawAndEnterAuction(s, 'p4');
  s = executeForceBuyCoinFlip(s, 'alpha').state;
  s = acknowledgeSaleAndProceed(s).state;

  const analytics = computeAuctionAnalytics(s);
  assert.equal(analytics.soldCount, 2);
  assert.equal(analytics.remainingCount, 6);
  assert.equal(analytics.financial.combinedSpending, 50 * ONE_CRORE_INR);
  assert.equal(analytics.financial.leagueRemainingBudget, 150 * ONE_CRORE_INR);
  assert.equal(analytics.averagePurchasePrice, 25 * ONE_CRORE_INR);
  assert.equal(analytics.highestPurchase?.id, 'p1');
  assert.equal(analytics.teamBreakdown.alpha.spent, 20 * ONE_CRORE_INR);
  assert.equal(analytics.teamBreakdown.bravo.spent, 30 * ONE_CRORE_INR);
  assert.equal(analytics.tierBreakdown[0].soldCount, 1);
  assert.equal(analytics.tierBreakdown[1].soldCount, 1);
  assert.equal(analytics.mostExpensivePurchases[0].id, 'p1');

  const jsonReport = JSON.parse(buildAnalyticsJSON(s));
  assert.equal(jsonReport.summary.combinedSpending, 50 * ONE_CRORE_INR);

  s = {
    ...s,
    soundMuted: false,
    soundSettings: {
      muted: false,
      masterVolume: 60,
      cues: {
        wheelSpin: true,
        playerReveal: false,
        bidPlacement: true,
        soldConfirmation: true,
        coinFlip: true,
        auctionCompletion: true,
      },
    },
  };
  saveAuctionState(s);
  const loaded = loadAuctionState();
  assert.equal(loaded.soundSettings.masterVolume, 60);
  assert.equal(loaded.soundSettings.cues.playerReveal, false);
});
