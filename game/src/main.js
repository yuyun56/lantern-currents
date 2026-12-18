'use strict';
/*
 * Lantern Currents — a suit-duel card game for keyboard and mouse.
 *
 * Two lantern keepers duel over a night river. Each trick the rival
 * commits a card face down first; you answer with a card of your own,
 * both flip together, and the stronger current snuffs lanterns on the
 * losing side. Ember beats Leaf, Leaf beats Tide, Tide beats Ember;
 * the Star suit is wild and always glows a little brighter, but its
 * cards cost more light to play. First keeper whose lanterns all go
 * dark loses; if both still burn after twelve tricks, the brighter
 * shore wins.
 */
(function () {
  var W = 1280, H = 720;
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

  // ---- deterministic randomness (seeded for screenshots and tests) ----
  function seedFromUrl() {
    var q = '';
    try { q = (typeof location !== 'undefined' && location.search) || ''; } catch (e) { q = ''; }
    var m = /[?&]seed=(\d+)/.exec(q);
    return m ? (parseInt(m[1], 10) >>> 0) : ((Date.now() % 2147483647) >>> 0);
  }
  function shotFromUrl() {
    var q = '';
    try { q = (typeof location !== 'undefined' && location.search) || ''; } catch (e) { q = ''; }
    var m = /[?&]shot=([a-z]+)/.exec(q);
    return m ? m[1] : '';
  }
  var rngState = seedFromUrl() || 1;
  function rnd() {
    rngState |= 0; rngState = (rngState + 0x6D2B79F5) | 0;
    var t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rndInt(n) { return Math.floor(rnd() * n); }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = rndInt(i + 1), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // ---- suits and cards -------------------------------------------------
  var SUITS = {
    ember: { name: 'Ember', color: '#ff8a4c', deep: '#8a2f12', beats: 'leaf' },
    leaf:  { name: 'Leaf',  color: '#7ed957', deep: '#1f5c2e', beats: 'tide' },
    tide:  { name: 'Tide',  color: '#4cc3ff', deep: '#124a7a', beats: 'ember' },
    star:  { name: 'Star',  color: '#ffd94c', deep: '#7a5b12', beats: null }
  };
  var SUIT_KEYS = ['ember', 'leaf', 'tide', 'star'];
  var ADVANTAGE = 3;      // bonus when your suit beats theirs
  var STAR_BONUS = 2;     // wild bonus, paid for with extra light
  var MAX_ROUNDS = 12;
  var START_LANTERNS = 20;
  var MAX_LIGHT = 9;

  function cardCost(suit, value) {
    var c = Math.ceil(value / 3);            // 1..3 by value band
    if (suit === 'star') c += 1;             // wild cards cost more
    return Math.min(4, c);
  }
  function makeCard(suit, value) {
    return { suit: suit, value: value, cost: cardCost(suit, value) };
  }
  function buildDeck() {
    var deck = [], s, v, copy;
    for (s = 0; s < 3; s++) {
      for (copy = 0; copy < 2; copy++) {
        for (v = 1; v <= 9; v++) deck.push(makeCard(SUIT_KEYS[s], v));
      }
    }
    for (v = 1; v <= 9; v++) deck.push(makeCard('star', v));
    return shuffle(deck);
  }
  // Effective strength of `mine` played against `theirs`.
  function effective(mine, theirs) {
    var bonus = 0;
    if (mine.suit === 'star' && theirs.suit !== 'star') bonus = STAR_BONUS;
    else if (SUITS[mine.suit].beats === theirs.suit) bonus = ADVANTAGE;
    return { total: mine.value + bonus, bonus: bonus };
  }

  // ---- game state ------------------------------------------------------
  var S = null;
  function newGame() {
    var deck = buildDeck();
    S = {
      screen: 'title',          // title | play | reveal | over
      deck: deck,
      hand: deck.splice(0, 5),
      rivalHand: deck.splice(0, 5),
      rivalCard: null,          // committed face down each trick
      myCard: null,
      round: 1,
      lanterns: START_LANTERNS,
      rivalLanterns: START_LANTERNS,
      light: 6,
      score: 0,
      selected: 0,
      message: '',
      lastResult: null,         // {mine, theirs, damage, winner}
      winner: null,             // 'you' | 'rival' | 'draw'
      help: false,
      muted: false,
      revealAt: 0,
      particles: [],
      tricksWon: 0
    };
    sortHand(S.hand);
    return S;
  }
  function sortHand(hand) {
    hand.sort(function (a, b) {
      var d = SUIT_KEYS.indexOf(a.suit) - SUIT_KEYS.indexOf(b.suit);
      return d !== 0 ? d : a.value - b.value;
    });
  }
  function drawIntoHand(hand) {
    if (S.deck.length === 0) S.deck = buildDeck();
    if (hand.length < 7) hand.push(S.deck.pop());
  }

  // The rival commits first, blind: it favours mid cards early and
  // spends its big cards when either shore is close to dark.
  function rivalCommit() {
    var hand = S.rivalHand;
    if (hand.length === 0) { drawIntoHand(hand); }
    var desperate = S.rivalLanterns <= 6 || S.lanterns <= 6;
    var best = 0, bestScore = -1e9;
    for (var i = 0; i < hand.length; i++) {
      var c = hand[i];
      var want = desperate ? c.value : 6 - Math.abs(c.value - 5);
      var score = want + rnd() * 3 + (c.suit === 'star' ? 0.6 : 0);
      if (score > bestScore) { bestScore = score; best = i; }
    }
    S.rivalCard = hand.splice(best, 1)[0];
  }

  function startTrick(first) {
    if (!first) S.light = Math.min(MAX_LIGHT, S.light + 2);
    drawIntoHand(S.hand); drawIntoHand(S.rivalHand);
    sortHand(S.hand);
    S.myCard = null;
    S.lastResult = null;
    rivalCommit();
    S.selected = firstAffordable();
    S.screen = 'play';
    S.message = 'The rival has committed a card. Answer it.';
    if (firstAffordable() < 0) {
      S.message = 'No card you can afford — press K to kindle for light.';
    }
  }
  function firstAffordable() {
    for (var i = 0; i < S.hand.length; i++) {
      if (S.hand[i].cost <= S.light) return i;
    }
    return -1;
  }
  function startMatch() {
    var keepMuted = S ? S.muted : false;
    newGame();
    S.muted = keepMuted;
    startTrick(true);
    blip(520, 0.09, 'sine');
  }

  function playSelected() {
    if (S.screen !== 'play') return;
    var card = S.hand[S.selected];
    if (!card) return;
    if (card.cost > S.light) {
      S.message = 'Not enough light for that card — kindle with K.';
      blip(160, 0.12, 'square');
      return;
    }
    S.light -= card.cost;
    S.myCard = S.hand.splice(S.selected, 1)[0];
    resolveTrick();
  }

  // Kindle: skip answering, bank light, and let the rival's current
  // wash over your shore for a small, fixed loss.
  function kindle() {
    if (S.screen !== 'play') return;
    S.light = Math.min(MAX_LIGHT, S.light + 3);
    S.myCard = null;
    S.lanterns = Math.max(0, S.lanterns - 2);
    S.lastResult = { mine: null, theirs: null, damage: 2, winner: 'rival', kindled: true };
    S.message = 'You kindle instead of answering: +3 light, 2 lanterns snuffed.';
    enterReveal();
    blip(240, 0.14, 'triangle');
  }

  function resolveTrick() {
    var mine = effective(S.myCard, S.rivalCard);
    var theirs = effective(S.rivalCard, S.myCard);
    var margin = Math.abs(mine.total - theirs.total);
    var damage = Math.min(8, margin + 2);
    var winner = 'draw';
    if (mine.total > theirs.total) {
      winner = 'you';
      S.rivalLanterns = Math.max(0, S.rivalLanterns - damage);
      S.score += damage * 10;
      S.tricksWon += 1;
      S.message = 'Your current wins ' + mine.total + ' to ' + theirs.total +
                  ' — ' + damage + ' rival lanterns go dark.';
      burst(640, 150, '#ffd94c');
      blip(660, 0.12, 'sine'); blip(880, 0.16, 'sine');
    } else if (theirs.total > mine.total) {
      winner = 'rival';
      S.lanterns = Math.max(0, S.lanterns - damage);
      S.message = 'The rival current wins ' + theirs.total + ' to ' + mine.total +
                  ' — ' + damage + ' of your lanterns go dark.';
      burst(640, 560, '#4cc3ff');
      blip(220, 0.16, 'triangle');
    } else {
      damage = 1;
      S.lanterns = Math.max(0, S.lanterns - 1);
      S.rivalLanterns = Math.max(0, S.rivalLanterns - 1);
      S.message = 'Currents clash at ' + mine.total + ' — both shores lose a lantern.';
      blip(330, 0.14, 'sine');
    }
    S.lastResult = { mine: mine, theirs: theirs, damage: damage, winner: winner };
    enterReveal();
  }

  function enterReveal() {
    S.screen = 'reveal';
    S.revealAt = nowMs();
  }
  function advance() {
    if (S.screen !== 'reveal') return;
    if (S.rivalLanterns <= 0 || S.lanterns <= 0 || S.round >= MAX_ROUNDS) {
      finishMatch();
      return;
    }
    S.round += 1;
    startTrick(false);
  }
  function finishMatch() {
    S.screen = 'over';
    if (S.rivalLanterns <= 0 && S.lanterns > 0) S.winner = 'you';
    else if (S.lanterns <= 0 && S.rivalLanterns > 0) S.winner = 'rival';
    else if (S.lanterns > S.rivalLanterns) S.winner = 'you';
    else if (S.rivalLanterns > S.lanterns) S.winner = 'rival';
    else S.winner = 'draw';
    if (S.winner === 'you') {
      S.score += 100 + S.lanterns * 5;
      blip(523, 0.14, 'sine'); blip(659, 0.14, 'sine'); blip(784, 0.22, 'sine');
    } else if (S.winner === 'rival') {
      blip(196, 0.25, 'triangle');
    }
  }

  // ---- tiny synth ------------------------------------------------------
  var audio = null;
  function blip(freq, seconds, type) {
    if (!S || S.muted) return;
    try {
      var AC = (typeof window !== 'undefined') &&
               (window.AudioContext || window.webkitAudioContext);
      if (!AC) return;
      if (!audio) audio = new AC();
      if (audio.state === 'suspended') audio.resume();
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.08, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + seconds);
      o.connect(g); g.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + seconds);
    } catch (e) { /* sound is decoration; never break the game for it */ }
  }
  function burst(x, y, color) {
    for (var i = 0; i < 26; i++) {
      S.particles.push({
        x: x, y: y,
        vx: (rnd() - 0.5) * 5, vy: (rnd() - 0.7) * 4,
        life: 1, color: color
      });
    }
  }
  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now)
      ? performance.now() : Date.now();
  }

  // ---- drawing ---------------------------------------------------------
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function text(str, x, y, size, color, align, weight) {
    ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
    ctx.font = (weight || '600') + ' ' + size + 'px Georgia, "Times New Roman", serif';
    ctx.fillStyle = color;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }
  // Fixed starfield / drifting lanterns so every frame is stable.
  var motes = [];
  (function () {
    var keep = rngState; rngState = 987654321;
    for (var i = 0; i < 90; i++) {
      motes.push({ x: rnd() * W, y: rnd() * H, r: 0.8 + rnd() * 2.2,
                   warm: rnd() > 0.45, ph: rnd() * 6.28 });
    }
    rngState = keep;
  })();

  function drawBackground(t) {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0a1d33');
    g.addColorStop(0.55, '#0d2b3d');
    g.addColorStop(1, '#06121f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // moon
    ctx.beginPath(); ctx.arc(1145, 92, 42, 0, 6.29);
    ctx.fillStyle = '#f4ead0'; ctx.fill();
    ctx.beginPath(); ctx.arc(1128, 80, 38, 0, 6.29);
    ctx.fillStyle = '#0a1d33'; ctx.fill();
    // river currents: layered sine ribbons
    for (var band = 0; band < 5; band++) {
      ctx.beginPath();
      var baseY = 250 + band * 78;
      for (var x = 0; x <= W; x += 16) {
        var y = baseY + Math.sin(x / 190 + band * 1.7 + t / 2600) * 17;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(76,195,255,' + (0.10 + band * 0.025) + ')';
      ctx.lineWidth = 13 - band;
      ctx.stroke();
    }
    // motes / far lanterns
    for (var i = 0; i < motes.length; i++) {
      var m = motes[i];
      var tw = 0.55 + 0.45 * Math.sin(t / 900 + m.ph);
      ctx.beginPath();
      ctx.arc(m.x, m.y + Math.sin(t / 1700 + m.ph) * 5, m.r, 0, 6.29);
      ctx.fillStyle = m.warm
        ? 'rgba(255,201,92,' + (0.5 * tw) + ')'
        : 'rgba(190,225,255,' + (0.45 * tw) + ')';
      ctx.fill();
    }
  }

  function drawSuitIcon(suit, cx, cy, r, color) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (suit === 'ember') {                       // flame
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 0.85, -r * 0.1, r * 0.55, r * 0.55);
      ctx.quadraticCurveTo(r * 0.3, r, 0, r);
      ctx.quadraticCurveTo(-r * 0.3, r, -r * 0.55, r * 0.55);
      ctx.quadraticCurveTo(-r * 0.85, -r * 0.1, 0, -r);
      ctx.fill();
    } else if (suit === 'leaf') {                 // leaf with vein
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r, -r * 0.2, 0, r);
      ctx.quadraticCurveTo(-r, -r * 0.2, 0, -r);
      ctx.fill();
      ctx.lineWidth = Math.max(2, r / 9);
      ctx.beginPath(); ctx.moveTo(0, -r * 0.8); ctx.lineTo(0, r * 0.9); ctx.stroke();
    } else if (suit === 'tide') {                 // wave
      ctx.lineWidth = Math.max(3, r / 4.5);
      ctx.lineCap = 'round';
      for (var k = -1; k <= 1; k++) {
        ctx.beginPath();
        for (var x = -r; x <= r; x += 4) {
          var y = k * r * 0.55 + Math.sin((x / r) * 3.1) * r * 0.28;
          if (x === -r) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else {                                      // star
      ctx.beginPath();
      for (var i = 0; i < 10; i++) {
        var ang = -Math.PI / 2 + i * Math.PI / 5;
        var rad = i % 2 === 0 ? r : r * 0.45;
        var px = Math.cos(ang) * rad, py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  var CARD_W = 118, CARD_H = 164;
  function drawCard(card, x, y, opts) {
    opts = opts || {};
    var w = CARD_W * (opts.scale || 1), h = CARD_H * (opts.scale || 1);
    ctx.save();
    if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 14; ctx.shadowOffsetY = 5;
    rr(x, y, w, h, 13);
    if (opts.faceDown) {
      var bg = ctx.createLinearGradient(x, y, x, y + h);
      bg.addColorStop(0, '#274b6d'); bg.addColorStop(1, '#12283f');
      ctx.fillStyle = bg; ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = opts.committed ? 4 : 2;
      ctx.strokeStyle = opts.committed ? '#ffd94c' : '#5b84ad';
      ctx.stroke();
      // lantern motif on the back
      ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, w * 0.21, 0, 6.29);
      ctx.fillStyle = 'rgba(255,201,92,0.9)'; ctx.fill();
      ctx.strokeStyle = '#8a5a12'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y + h / 2 - w * 0.34);
      ctx.lineTo(x + w / 2, y + h / 2 - w * 0.21);
      ctx.stroke();
      rr(x + w * 0.32, y + h / 2 - w * 0.26, w * 0.36, w * 0.52, 8);
      ctx.stroke();
      if (opts.committed) text('committed', x + w / 2, y + h - 16, 14, '#ffd94c');
    } else {
      var suit = SUITS[card.suit];
      var face = ctx.createLinearGradient(x, y, x, y + h);
      face.addColorStop(0, '#fdf6e3'); face.addColorStop(1, '#efdfba');
      ctx.fillStyle = face; ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = opts.selected ? 5 : 2.5;
      ctx.strokeStyle = opts.selected ? '#ffd94c' : suit.deep;
      ctx.stroke();
      rr(x + 7, y + 7, w - 14, h - 14, 9);
      ctx.lineWidth = 1.4; ctx.strokeStyle = suit.color; ctx.stroke();
      text(String(card.value), x + 24, y + 30, 34, suit.deep, 'center', '700');
      drawSuitIcon(card.suit, x + w - 26, y + 30, 15, suit.color);
      drawSuitIcon(card.suit, x + w / 2, y + h / 2 - 8, 34, suit.color);
      text(suit.name, x + w / 2, y + h - 42, 19, suit.deep, 'center', '700');
      // light cost pips
      for (var i = 0; i < 4; i++) {
        var px = x + w / 2 + (i - 1.5) * 17;
        ctx.beginPath(); ctx.arc(px, y + h - 19, 6, 0, 6.29);
        if (i < card.cost) { ctx.fillStyle = '#e8a812'; ctx.fill(); }
        else { ctx.strokeStyle = '#b8a678'; ctx.lineWidth = 1.4; ctx.stroke(); }
      }
      if (opts.dim) {
        rr(x, y, w, h, 13);
        ctx.fillStyle = 'rgba(10,25,40,0.55)'; ctx.fill();
        text('need ' + card.cost + ' light', x + w / 2, y + h / 2 + 34, 15, '#ffe9a8');
      }
    }
    ctx.restore();
    return { x: x, y: y, w: w, h: h };
  }

  function lanternBar(x, y, label, count, color, alignRight) {
    text(label, alignRight ? x + 258 : x, y - 16, 17, '#cfe6f5',
         alignRight ? 'right' : 'left', '700');
    for (var i = 0; i < START_LANTERNS; i++) {
      var lx = x + i * 13 + 6;
      ctx.beginPath(); ctx.arc(lx, y + 8, 5, 0, 6.29);
      if (i < count) { ctx.fillStyle = color; ctx.fill(); }
      else { ctx.strokeStyle = 'rgba(160,190,215,0.5)'; ctx.lineWidth = 1.2; ctx.stroke(); }
    }
    text(String(count), alignRight ? x - 12 : x + 270, y + 8, 21, color,
         alignRight ? 'right' : 'left', '700');
  }

  function button(x, y, w, h, label, hot) {
    rr(x, y, w, h, 10);
    ctx.fillStyle = hot ? '#e8a812' : 'rgba(23,52,80,0.92)';
    ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = hot ? '#ffd94c' : '#5b84ad'; ctx.stroke();
    text(label, x + w / 2, y + h / 2 + 1, 19, hot ? '#2a1c04' : '#eaf4fc', 'center', '700');
    return { x: x, y: y, w: w, h: h };
  }
  var hit = { cards: [], play: null, kindle: null, help: null, restart: null, start: null };

  function drawHud() {
    text('Lantern Currents', 34, 36, 27, '#ffe9a8', 'left', '700');
    text('Trick ' + Math.min(S.round, MAX_ROUNDS) + ' of ' + MAX_ROUNDS,
         640, 34, 21, '#cfe6f5', 'center', '700');
    text('Score ' + S.score, 1246, 36, 23, '#ffe9a8', 'right', '700');
    lanternBar(742, 72, 'Rival lanterns', S.rivalLanterns, '#ff9d5c', true);
    lanternBar(20, 612, 'Your lanterns', S.lanterns, '#ffd94c', false);
    // light pool
    text('Light', 34, 664, 17, '#cfe6f5', 'left', '700');
    for (var i = 0; i < MAX_LIGHT; i++) {
      ctx.beginPath(); ctx.arc(96 + i * 19, 664, 7.5, 0, 6.29);
      if (i < S.light) { ctx.fillStyle = '#ffe27a'; ctx.fill(); }
      else { ctx.strokeStyle = 'rgba(160,190,215,0.55)'; ctx.lineWidth = 1.4; ctx.stroke(); }
    }
    text(S.light + ' / ' + MAX_LIGHT, 96 + MAX_LIGHT * 19 + 6, 664, 18, '#ffe27a', 'left', '700');
    hit.help = button(1092, 640, 76, 44, 'Help', false);
    hit.restart = button(1178, 640, 76, 44, S.muted ? 'Muted' : 'Sound', false);
  }

  function handLayout(count) {
    var gap = count > 6 ? 104 : 128;
    var total = gap * (count - 1) + CARD_W;
    return { startX: (W - total) / 2 + 56, gap: gap };
  }

  function drawTable(t) {
    drawBackground(t);
    drawHud();
    // rival hand, face down along the top
    var rl = handLayout(S.rivalHand.length);
    for (var i = 0; i < S.rivalHand.length; i++) {
      drawCard(null, rl.startX + i * rl.gap, 96,
               { faceDown: true, scale: 0.62, alpha: 0.92 });
    }
    // centre trick
    var cy = 252;
    if (S.screen === 'play' && S.rivalCard) {
      drawCard(S.rivalCard, 470, cy, { faceDown: true, committed: true });
      text('rival', 470 + CARD_W / 2, cy - 20, 17, '#ffd94c', 'center', '700');
      rr(660, cy, CARD_W, CARD_H, 13);
      ctx.setLineDash([7, 7]);
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(207,230,245,0.65)'; ctx.stroke();
      ctx.setLineDash([]);
      text('your answer', 660 + CARD_W / 2, cy + CARD_H / 2, 17, '#cfe6f5');
      text('vs', 640, cy + CARD_H / 2, 26, '#ffe9a8', 'center', '700');
    } else if (S.screen === 'reveal' || S.screen === 'over') {
      if (S.rivalCard) {
        drawCard(S.rivalCard, 470, cy, {});
        text('rival', 470 + CARD_W / 2, cy - 20, 17, '#ffb27a', 'center', '700');
      }
      if (S.myCard) {
        drawCard(S.myCard, 660, cy, { selected: true });
        text('you', 660 + CARD_W / 2, cy - 20, 17, '#ffe9a8', 'center', '700');
      } else {
        rr(660, cy, CARD_W, CARD_H, 13);
        ctx.fillStyle = 'rgba(23,52,80,0.8)'; ctx.fill();
        text('kindled', 660 + CARD_W / 2, cy + CARD_H / 2, 19, '#ffe27a', 'center', '700');
      }
      text('vs', 640, cy + CARD_H / 2, 26, '#ffe9a8', 'center', '700');
      if (S.lastResult && S.lastResult.mine) {
        var r = S.lastResult;
        text('effective ' + r.theirs.total +
             (r.theirs.bonus ? ' (+' + r.theirs.bonus + ')' : ''),
             470 + CARD_W / 2, cy + CARD_H + 24, 19, '#ffb27a', 'center', '700');
        text('effective ' + r.mine.total +
             (r.mine.bonus ? ' (+' + r.mine.bonus + ')' : ''),
             660 + CARD_W / 2, cy + CARD_H + 24, 19, '#ffe9a8', 'center', '700');
      }
    }
    // message banner
    rr(120, 452, 730, 42, 12);
    ctx.fillStyle = 'rgba(8,24,40,0.78)'; ctx.fill();
    ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(91,132,173,0.8)'; ctx.stroke();
    text(S.message, 485, 474, 18, '#eaf4fc');
    // player hand
    hit.cards = [];
    var layout = handLayout(S.hand.length);
    for (var j = 0; j < S.hand.length; j++) {
      var c = S.hand[j];
      var lift = (S.screen === 'play' && j === S.selected) ? 26 : 0;
      var bob = Math.sin(t / 800 + j * 0.9) * 2;
      var box = drawCard(c, layout.startX + j * layout.gap, 520 - lift + bob, {
        selected: S.screen === 'play' && j === S.selected,
        dim: S.screen === 'play' && c.cost > S.light
      });
      hit.cards.push(box);
      if (S.screen === 'play') {
        text(String(j + 1), box.x + box.w / 2, 512 - lift + bob, 14, '#9fc4e0');
      }
    }
    if (S.screen === 'play') {
      var sel = S.hand[S.selected];
      hit.play = button(880, 452, 150, 42,
                        sel ? 'Play ' + SUITS[sel.suit].name + ' ' + sel.value : 'Play',
                        !!sel && sel.cost <= S.light);
      hit.kindle = button(1042, 452, 150, 42, 'Kindle (K)', false);
    } else if (S.screen === 'reveal') {
      hit.play = button(880, 452, 200, 42, 'Continue ▸', true);
      hit.kindle = null;
    } else {
      hit.play = null; hit.kindle = null;
    }
    drawParticles();
    if (S.help) drawHelp();
  }

  function drawParticles() {
    for (var i = S.particles.length - 1; i >= 0; i--) {
      var p = S.particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.life -= 0.02;
      if (p.life <= 0) { S.particles.splice(i, 1); continue; }
      ctx.beginPath(); ctx.arc(p.x, p.y, 3.4 * p.life + 1, 0, 6.29);
      ctx.fillStyle = p.color; ctx.globalAlpha = Math.max(0, p.life);
      ctx.fill(); ctx.globalAlpha = 1;
    }
  }

  function drawHelp() {
    ctx.fillStyle = 'rgba(4,12,22,0.82)';
    ctx.fillRect(0, 0, W, H);
    rr(290, 96, 700, 528, 18);
    ctx.fillStyle = '#0d2438'; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#e8a812'; ctx.stroke();
    text('How to play', 640, 140, 36, '#ffe9a8', 'center', '700');
    var lines = [
      'Each trick the rival commits a card face down first.',
      'Answer with one of your cards; both flip together.',
      '',
      'Ember beats Leaf · Leaf beats Tide · Tide beats Ember (+3)',
      'Star is wild: +2 against anything, but costs extra light.',
      'Cards show value 1–9 and a light cost in gold pips.',
      '',
      'The stronger effective value wins the trick and snuffs',
      'lanterns equal to the margin + 2 (at most 8). A tie',
      'snuffs one lantern on each shore. Kindle (K) banks',
      '+3 light instead of answering, but loses 2 lanterns.',
      '',
      'You gain +2 light each trick (max 9) and draw a card.',
      'Darken all 20 rival lanterns, or lead after 12 tricks.',
      '',
      'Mouse: click a card, click again to play it.',
      'Keys: ←/→ or A/D choose · 1–7 jump · Enter play ·',
      'K kindle · H help · M mute · R restart'
    ];
    for (var i = 0; i < lines.length; i++) {
      text(lines[i], 640, 186 + i * 24, 19, '#eaf4fc');
    }
    text('Press H or click anywhere to close', 640, 596, 16, '#9fc4e0');
  }

  function drawTitle(t) {
    drawBackground(t);
    // a row of hero lanterns
    for (var i = 0; i < 7; i++) {
      var lx = 340 + i * 100, ly = 150 + Math.sin(t / 700 + i) * 7;
      ctx.beginPath(); ctx.arc(lx, ly, 17, 0, 6.29);
      ctx.fillStyle = 'rgba(255,201,92,0.95)'; ctx.fill();
      rr(lx - 15, ly - 21, 30, 42, 9);
      ctx.lineWidth = 2.4; ctx.strokeStyle = '#8a5a12'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(lx, ly - 34); ctx.lineTo(lx, ly - 21); ctx.stroke();
    }
    text('LANTERN CURRENTS', 640, 268, 74, '#ffe9a8', 'center', '700');
    text('A suit-duel card game on a night river', 640, 326, 26, '#cfe6f5');
    // suit wheel
    var wheel = ['ember', 'leaf', 'tide', 'star'];
    for (var k = 0; k < 4; k++) {
      var cx = 430 + k * 140;
      drawSuitIcon(wheel[k], cx, 402, 30, SUITS[wheel[k]].color);
      text(SUITS[wheel[k]].name, cx, 450, 20, SUITS[wheel[k]].color, 'center', '700');
      if (k < 3) text('▸', cx + 70, 402, 26, '#ffe9a8', 'center', '700');
    }
    text('Ember beats Leaf, Leaf beats Tide, Tide beats Ember. Star is wild.',
         640, 492, 20, '#eaf4fc');
    text('The rival commits first, face down. Answer, flip together,',
         640, 524, 20, '#eaf4fc');
    text('and snuff their twenty lanterns before yours go dark.',
         640, 552, 20, '#eaf4fc');
    hit.start = button(490, 592, 300, 58, 'Begin the duel', true);
    text('Click or press Enter · H for help', 640, 678, 17, '#9fc4e0');
    if (S.help) drawHelp();
  }

  function drawOver(t) {
    drawTable(t);
    ctx.fillStyle = 'rgba(4,12,22,0.72)';
    ctx.fillRect(0, 0, W, H);
    rr(290, 168, 700, 362, 20);
    ctx.fillStyle = 'rgba(10,29,51,0.94)'; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#e8a812'; ctx.stroke();
    var title, sub, color;
    if (S.winner === 'you') {
      title = 'VICTORY'; color = '#ffd94c';
      sub = 'The rival shore goes dark. Your lanterns still burn.';
    } else if (S.winner === 'rival') {
      title = 'DEFEAT'; color = '#ff9d5c';
      sub = 'Your last lantern gutters out over the river.';
    } else {
      title = 'A DRAW'; color = '#cfe6f5';
      sub = 'Both shores burn equally bright tonight.';
    }
    text(title, 640, 238, 84, color, 'center', '700');
    text(sub, 640, 306, 24, '#eaf4fc');
    text('Final score ' + S.score + '   ·   Tricks won ' + S.tricksWon +
         '   ·   Lanterns ' + S.lanterns + ' – ' + S.rivalLanterns,
         640, 358, 23, '#ffe9a8', 'center', '700');
    hit.start = button(490, 404, 300, 58, 'Play again', true);
    text('Click or press Enter to restart · R also restarts', 640, 500, 17, '#9fc4e0');
    if (S.help) drawHelp();
  }

  function draw(t) {
    if (S.screen === 'title') drawTitle(t);
    else if (S.screen === 'over') drawOver(t);
    else drawTable(t);
  }

  // ---- input -----------------------------------------------------------
  function inBox(box, x, y) {
    return box && x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  }
  function onClick(x, y) {
    if (S.help) { S.help = false; return; }
    if (S.screen === 'title' || S.screen === 'over') {
      if (inBox(hit.start, x, y) || S.screen === 'title') startMatch();
      return;
    }
    if (inBox(hit.help, x, y)) { S.help = true; return; }
    if (inBox(hit.restart, x, y)) { S.muted = !S.muted; return; }
    if (S.screen === 'reveal') { advance(); return; }
    if (S.screen !== 'play') return;
    if (inBox(hit.play, x, y)) { playSelected(); return; }
    if (inBox(hit.kindle, x, y)) { kindle(); return; }
    for (var i = 0; i < hit.cards.length; i++) {
      if (inBox(hit.cards[i], x, y)) {
        if (S.selected === i) playSelected();
        else { S.selected = i; blip(440, 0.05, 'sine'); }
        return;
      }
    }
  }
  function onKey(key) {
    var k = String(key).toLowerCase();
    if (k === 'h') { S.help = !S.help; return; }
    if (S.help) { S.help = false; return; }
    if (k === 'm') { S.muted = !S.muted; return; }
    if (k === 'r') { startMatch(); return; }
    if (S.screen === 'title' || S.screen === 'over') {
      if (k === 'enter' || k === ' ') startMatch();
      return;
    }
    if (S.screen === 'reveal') {
      if (k === 'enter' || k === ' ') advance();
      return;
    }
    if (S.screen !== 'play') return;
    if (k === 'arrowleft' || k === 'a') {
      S.selected = (S.selected + S.hand.length - 1) % S.hand.length;
    } else if (k === 'arrowright' || k === 'd') {
      S.selected = (S.selected + 1) % S.hand.length;
    } else if (/^[1-7]$/.test(k)) {
      var idx = parseInt(k, 10) - 1;
      if (idx < S.hand.length) S.selected = idx;
    } else if (k === 'enter' || k === ' ') {
      playSelected();
    } else if (k === 'k') {
      kindle();
    }
  }

  if (canvas.addEventListener) {
    canvas.addEventListener('click', function (ev) {
      var rect = canvas.getBoundingClientRect
        ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: W, height: H };
      var x = (ev.clientX - rect.left) * (W / rect.width);
      var y = (ev.clientY - rect.top) * (H / rect.height);
      onClick(x, y);
    });
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('keydown', function (ev) {
      if (ev.key === ' ' || ev.key.indexOf('Arrow') === 0) ev.preventDefault();
      onKey(ev.key);
    });
  }

  // ---- screenshot / test staging ---------------------------------------
  // ?shot=title|table|reveal|victory|defeat&seed=7 stages a fixed,
  // representative moment so screenshots show the real game code.
  function stageShot(name) {
    newGame();
    if (name === 'title') { S.screen = 'title'; return; }
    startMatch();
    S.round = 5; S.score = 340; S.light = 7;
    S.lanterns = 15; S.rivalLanterns = 11; S.tricksWon = 3;
    S.hand = [makeCard('ember', 8), makeCard('leaf', 5), makeCard('tide', 7),
              makeCard('star', 6), makeCard('ember', 3), makeCard('leaf', 9)];
    S.rivalHand = [makeCard('tide', 4), makeCard('ember', 6),
                   makeCard('leaf', 2), makeCard('star', 8)];
    S.rivalCard = makeCard('leaf', 7);
    S.selected = 0;
    S.message = 'The rival has committed a card. Answer it.';
    S.screen = 'play';
    if (name === 'reveal') {
      S.myCard = S.hand.splice(0, 1)[0];       // Ember 8 over Leaf 7
      S.light = 4;
      resolveTrick();
      S.particles = [];
    } else if (name === 'victory' || name === 'defeat') {
      S.myCard = makeCard('star', 9);
      S.rivalCard = makeCard('tide', 6);
      S.lastResult = { mine: { total: 11, bonus: 2 },
                       theirs: { total: 6, bonus: 0 },
                       damage: 7, winner: name === 'victory' ? 'you' : 'rival' };
      if (name === 'victory') {
        S.rivalLanterns = 0; S.lanterns = 9; S.score = 780; S.tricksWon = 8;
      } else {
        S.lanterns = 0; S.rivalLanterns = 8; S.score = 290; S.tricksWon = 3;
      }
      S.round = 11;
      S.message = name === 'victory'
        ? 'Your current wins 11 to 6 — the last rival lanterns go dark.'
        : 'The rival current wins the final trick.';
      S.screen = 'over';
      S.winner = name === 'victory' ? 'you' : 'rival';
    }
  }

  // ---- boot ------------------------------------------------------------
  newGame();
  var shot = shotFromUrl();
  if (shot) stageShot(shot);
  draw(1200);

  var raf = (typeof window !== 'undefined' && window.requestAnimationFrame)
    ? window.requestAnimationFrame.bind(window) : null;
  if (raf && !shot) {
    var loop = function (t) { draw(t || 0); raf(loop); };
    raf(loop);
  }

  // Exposed for headless tests and the screenshot harness only.
  var api = {
    state: function () { return S; },
    key: onKey, click: onClick, draw: draw,
    start: startMatch, stage: stageShot, effective: effective
  };
  if (typeof window !== 'undefined') window.LanternCurrents = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
