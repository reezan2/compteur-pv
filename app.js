(function () {
  'use strict';
  var COLORS = ['#b3362f', '#2464a8', '#2e7d46', '#7a3f9d', '#b8741a', '#1d7f86'];
  var LAYOUTS = [['tb', 'Haut / bas'], ['lr', 'Gauche / droite'], ['around', 'Tour de table'], ['same', 'Même sens']];
  var KEY = 'compteurpv1';
  var board = document.getElementById('board');
  var modal = document.getElementById('modal');
  var S, draft, overlay = null, deltas = {}, timers = {}, undo = [];

  function newGame(o) {
    var s = { n: o.n, start: o.start, layout: o.layout, commander: o.commander, players: [], log: [], first: -1 };
    for (var i = 0; i < o.n; i++) {
      s.players.push({ life: o.start, poison: 0, energy: 0, xp: 0, tax: 0, cmd: [0, 0, 0, 0, 0, 0] });
    }
    return s;
  }
  function load() {
    try {
      var s = JSON.parse(window.localStorage.getItem(KEY));
      if (s && s.players && s.players.length === s.n) { return s; }
    } catch (e) {}
    return newGame({ n: 2, start: 20, layout: 'tb', commander: false });
  }
  function save() {
    try { window.localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  }

  function el(tag, cls, text, parent) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined && text !== null) { e.textContent = text; }
    if (parent) { parent.appendChild(e); }
    return e;
  }

  /* Tap rapide + appui long ; un glissement (défilement) n'est pas un tap */
  function press(node, tap, hold) {
    var t = null, rep = null, held = false, moved = false, x = 0, y = 0;
    var touch = 'ontouchstart' in window;
    function down(ev) {
      var p = ev.touches ? ev.touches[0] : ev;
      x = p.clientX; y = p.clientY; held = false; moved = false;
      node.classList.add('on');
      if (hold) {
        t = setTimeout(function () {
          held = true; hold();
          rep = setInterval(hold, 600);
        }, 500);
      }
    }
    function stop() { clearTimeout(t); clearInterval(rep); node.classList.remove('on'); }
    function move(ev) {
      var p = ev.touches[0];
      if (Math.abs(p.clientX - x) > 12 || Math.abs(p.clientY - y) > 12) { moved = true; stop(); }
    }
    function up(ev) {
      stop();
      if (ev.cancelable) { ev.preventDefault(); }
      if (!held && !moved) { tap(); }
    }
    if (touch) {
      node.addEventListener('touchstart', down, false);
      node.addEventListener('touchmove', move, false);
      node.addEventListener('touchend', up, false);
      node.addEventListener('touchcancel', stop, false);
    } else {
      node.addEventListener('mousedown', down, false);
      node.addEventListener('mouseup', up, false);
      node.addEventListener('mouseleave', stop, false);
    }
  }
  function button(parent, label, fn, cls) {
    var b = el('div', 'btn ' + (cls || ''), label, parent);
    press(b, fn);
    return b;
  }

  function snapshot() {
    undo.push(JSON.stringify(S));
    if (undo.length > 100) { undo.shift(); }
  }
  function note(i, what, d) {
    var last = S.log[S.log.length - 1], now = new Date().getTime();
    if (last && last.i === i && last.w === what && now - last.t < 2500) { last.d += d; last.t = now; }
    else { S.log.push({ i: i, w: what, d: d, t: now }); }
    if (S.log.length > 150) { S.log.shift(); }
  }

  function geometry() {
    var W = window.innerWidth, H = window.innerHeight, n = S.n, out = [];
    function row(count, x, y, w, h, rot) {
      for (var k = 0; k < count; k++) { out.push({ x: x + k * w / count, y: y, w: w / count, h: h, r: rot }); }
    }
    function col(count, x, y, w, h, rot) {
      for (var k = 0; k < count; k++) { out.push({ x: x, y: y + k * h / count, w: w, h: h / count, r: rot }); }
    }
    var a = Math.ceil(n / 2), b = n - a;
    if (S.layout === 'same') {
      var cols = n <= 3 ? (W > H ? n : 1) : (n === 4 ? 2 : (W > H ? 3 : 2));
      var rows = Math.ceil(n / cols);
      for (var i = 0; i < n; i++) {
        var r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols);
        out.push({ x: (i % cols) * W / inRow, y: r * H / rows, w: W / inRow, h: H / rows, r: 0 });
      }
    } else if (S.layout === 'lr') {
      col(a, 0, 0, W / 2, H, 90);
      col(b, W / 2, 0, W / 2, H, 270);
    } else if (S.layout === 'around' && n > 2) {
      var ends = n === 3 ? 1 : 2, rest = n - ends, top = Math.ceil(rest / 2), bot = rest - top;
      var side = Math.round(W * 0.26), mid = W - side * ends;
      col(1, 0, 0, side, H, 90);
      row(top, side, 0, mid, H / 2, 180);
      if (bot) { row(bot, side, H / 2, mid, H / 2, 0); }
      else { out.push({ x: side, y: H / 2, w: mid, h: H / 2, r: 0 }); }
      if (ends === 2) { col(1, W - side, 0, side, H, 270); }
    } else {
      row(a, 0, 0, W, H / 2, 180);
      row(b, 0, H / 2, W, H / 2, 0);
    }
    return out;
  }

  function status(p) {
    if (p.life <= 0 || p.poison >= 10) { return true; }
    if (S.commander) {
      for (var j = 0; j < S.n; j++) { if (p.cmd[j] >= 21) { return true; } }
    }
    return false;
  }

  function changeLife(i, d) {
    snapshot();
    S.players[i].life += d;
    note(i, 'PV', d);
    deltas[i] = (deltas[i] || 0) + d;
    clearTimeout(timers[i]);
    timers[i] = setTimeout(function () { delete deltas[i]; var e = document.getElementById('d' + i); if (e) { e.textContent = ''; } }, 2500);
    save();
    refresh(i);
  }
  function refresh(i) {
    var p = S.players[i], d = deltas[i] || 0;
    document.getElementById('l' + i).textContent = p.life;
    document.getElementById('d' + i).textContent = d ? (d > 0 ? '+' : '') + d : '';
    var tags = [];
    if (p.poison) { tags.push('☠ Poison ' + p.poison); }
    if (p.energy) { tags.push('Énergie ' + p.energy); }
    if (p.xp) { tags.push('XP ' + p.xp); }
    if (p.tax) { tags.push('Taxe +' + p.tax); }
    if (S.commander) {
      for (var j = 0; j < S.n; j++) { if (p.cmd[j]) { tags.push('Cmd J' + (j + 1) + ' : ' + p.cmd[j]); } }
    }
    document.getElementById('t' + i).textContent = tags.join('   ');
    document.getElementById('k' + i).style.display = status(p) ? 'block' : 'none';
  }

  function counterRow(grid, i, label, get, apply) {
    var row = el('div', 'row', null, grid);
    el('b', '', label, row);
    var val;
    button(row, '−', function () { step(-1); });
    val = el('i', '', get(), row);
    button(row, '+', function () { step(1); });
    function step(d) {
      if (get() + d < 0) { return; }
      snapshot(); apply(d); note(i, label, d); save();
      val.textContent = get();
      refresh(i);
    }
  }
  function closeCounters() {
    if (overlay) { document.body.removeChild(overlay); overlay = null; }
  }
  /* Panneau plein écran, tourné vers le joueur concerné */
  function counters(i, rot) {
    closeCounters();
    var W = window.innerWidth, H = window.innerHeight;
    var turned = rot === 90 || rot === 270, w = turned ? H : W, h = turned ? W : H;
    var p = S.players[i];
    overlay = el('div', 'overlay', null, document.body);
    var sheet = el('div', 'sheet', null, overlay);
    sheet.style.width = w + 'px'; sheet.style.height = h + 'px';
    sheet.style.left = (W - w) / 2 + 'px'; sheet.style.top = (H - h) / 2 + 'px';
    sheet.style.webkitTransform = sheet.style.transform = 'rotate(' + rot + 'deg)';
    el('h3', '', 'Joueur ' + (i + 1), sheet).style.color = COLORS[i];
    var grid = el('div', 'grid', null, sheet);
    var foot = el('div', '', null, sheet);
    button(foot, 'Fermer', closeCounters, 'sel');
    function simple(label, key, mult) {
      counterRow(grid, i, label, function () { return p[key]; }, function (d) { p[key] += d * (mult || 1); });
    }
    simple('Poison', 'poison');
    if (S.commander) {
      for (var j = 0; j < S.n; j++) {
        if (j !== i) { commanderRow(j); }
      }
      simple('Taxe commandant', 'tax', 2);
    }
    simple('Énergie', 'energy');
    simple('Expérience', 'xp');
    function commanderRow(j) {
      counterRow(grid, i, 'Dégâts cmdt J' + (j + 1), function () { return p.cmd[j]; }, function (d) {
        p.cmd[j] += d;
        p.life -= d; /* les dégâts de commandant retirent aussi des PV */
      });
    }
  }

  function render() {
    board.innerHTML = '';
    var g = geometry();
    for (var i = 0; i < S.n; i++) { panel(i, g[i]); }
  }
  function panel(i, r) {
    var cell = el('div', 'cell', null, board);
    cell.style.left = r.x + 'px'; cell.style.top = r.y + 'px';
    cell.style.width = r.w + 'px'; cell.style.height = r.h + 'px';
    cell.style.background = COLORS[i];
    var turned = r.r === 90 || r.r === 270;
    var w = (turned ? r.h : r.w) - 6, h = (turned ? r.w : r.h) - 6;
    var inner = el('div', 'inner', null, cell);
    inner.style.width = w + 'px'; inner.style.height = h + 'px';
    inner.style.left = (r.w - 6 - w) / 2 + 'px'; inner.style.top = (r.h - 6 - h) / 2 + 'px';
    inner.style.webkitTransform = inner.style.transform = 'rotate(' + r.r + 'deg)';

    var minus = el('div', 'zone minus', null, inner); el('span', '', '−', minus);
    var plus = el('div', 'zone plus', null, inner); el('span', '', '+', plus);
    press(minus, function () { changeLife(i, -1); }, function () { changeLife(i, -10); });
    press(plus, function () { changeLife(i, 1); }, function () { changeLife(i, 10); });

    el('div', 'name', 'Joueur ' + (i + 1) + (S.first === i ? '  ★ commence' : ''), inner);
    el('div', 'delta', '', inner).id = 'd' + i;
    var size = Math.floor(Math.min(h * 0.42, w * 0.3));
    var life = el('div', 'life', '', inner);
    life.id = 'l' + i; life.style.fontSize = size + 'px'; life.style.marginTop = -size / 2 + 'px';
    el('div', 'tags', '', inner).id = 't' + i;
    el('div', 'ko', 'K.O.', inner).id = 'k' + i;
    button(inner, 'Compteurs', function () { counters(i, r.r); }, 'more');
    refresh(i);
  }

  /* ---------- Menu ---------- */
  function show(build) {
    modal.innerHTML = '';
    modal.style.display = 'block';
    modal.scrollTop = 0;
    build(modal);
  }
  function close() { modal.style.display = 'none'; render(); }

  function choices(m, title, list, key) {
    el('h2', '', title, m);
    var box = el('div', '', null, m);
    list.forEach(function (c) {
      button(box, c[1], function () {
        draft[key] = c[0];
        if (key === 'commander') { draft.start = c[0] ? 40 : 20; }
        drawMenu();
      }, draft[key] === c[0] ? 'sel' : '');
    });
    return box;
  }
  function drawMenu() {
    var y = modal.scrollTop;
    show(function (m) {
      button(m, 'Reprendre la partie', close, 'sel');
      choices(m, 'Joueurs', [[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']], 'n');
      choices(m, 'Mode', [[false, 'Standard'], [true, 'Commander']], 'commander');
      var box = choices(m, 'Points de vie de départ', [[20, '20'], [25, '25'], [30, '30'], [40, '40']], 'start');
      button(box, [20, 25, 30, 40].indexOf(draft.start) < 0 ? 'Autre : ' + draft.start : 'Autre', function () {
        var v = parseInt(window.prompt('Points de vie de départ', draft.start), 10);
        if (v > 0 && v < 10000) { draft.start = v; drawMenu(); }
      }, [20, 25, 30, 40].indexOf(draft.start) < 0 ? 'sel' : '');
      choices(m, 'Orientation', LAYOUTS, 'layout');
      var go = el('div', '', null, m);
      go.style.marginTop = '18px';
      button(go, 'Changer l’orientation seulement', function () { S.layout = draft.layout; save(); close(); });
      button(go, 'Nouvelle partie', function () {
        snapshot(); S = newGame(draft); deltas = {}; save(); close();
      }, 'sel');
      el('h2', '', 'Outils', m);
      var tools = el('div', '', null, m);
      button(tools, 'Premier joueur', pickFirst);
      button(tools, 'Dé 6', function () { roll('Dé 6', 6); });
      button(tools, 'Dé 20', function () { roll('Dé 20', 20); });
      button(tools, 'Pile ou face', function () { result('Pile ou face', Math.random() < 0.5 ? 'Pile' : 'Face'); });
      button(tools, 'Historique', history);
      button(tools, 'Annuler la dernière action', function () {
        if (!undo.length) { return; }
        S = JSON.parse(undo.pop()); deltas = {}; save(); close();
      });
    });
    modal.scrollTop = y;
  }
  function result(title, value) {
    show(function (m) {
      el('h2', '', title, m);
      el('div', 'big', value, m);
      button(m, 'Retour à la partie', close, 'sel');
    });
  }
  function roll(title, faces) { result(title, 1 + Math.floor(Math.random() * faces)); }
  function pickFirst() {
    var winner = Math.floor(Math.random() * S.n), k = 0, total = S.n * 3 + winner;
    show(function (m) {
      el('h2', '', 'Qui commence ?', m);
      var big = el('div', 'big', '', m);
      (function spin() {
        big.textContent = 'Joueur ' + (k % S.n + 1);
        big.style.color = COLORS[k % S.n];
        if (k++ < total) { setTimeout(spin, 60 + k * 8); return; }
        S.first = winner; save();
        button(m, 'C’est parti', close, 'sel');
      }());
    });
  }
  function history() {
    show(function (m) {
      button(m, 'Retour à la partie', close, 'sel');
      el('h2', '', 'Historique (le plus récent en haut)', m);
      for (var k = S.log.length - 1; k >= 0; k--) {
        var e = S.log[k];
        el('div', 'log', 'Joueur ' + (e.i + 1) + ' · ' + e.w + ' ' + (e.d > 0 ? '+' : '') + e.d, m);
      }
    });
  }

  press(document.getElementById('hub'), function () {
    draft = { n: S.n, start: S.start, layout: S.layout, commander: S.commander };
    modal.scrollTop = 0;
    drawMenu();
  });
  document.addEventListener('touchmove', function (e) {
    var n = e.target;
    while (n && n !== document.body) {
      if (n === modal || (n.className && String(n.className).indexOf('sheet') >= 0)) { return; }
      n = n.parentNode;
    }
    e.preventDefault();
  }, false);
  window.addEventListener('resize', function () { setTimeout(function () { closeCounters(); render(); }, 200); }, false);
  if (window.applicationCache) {
    window.applicationCache.addEventListener('updateready', function () { window.location.reload(); }, false);
  }
  S = load();
  render();
}());
