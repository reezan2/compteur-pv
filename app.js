(function () {
  'use strict';
  var COLORS = ['#d0433a', '#2b74c4', '#2f9455', '#8b47b5', '#cf8417', '#17939c'];
  var DARK = ['#6e1c1c', '#12386a', '#134a28', '#44205f', '#6e4006', '#08494f'];
  var NAMEKEY = 'compteurpv-noms';
  var names = loadNames();
  var diceTimer = null;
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

  function loadNames() {
    try {
      var a = JSON.parse(window.localStorage.getItem(NAMEKEY));
      if (a && a.length === 6) { return a; }
    } catch (e) {}
    return ['', '', '', '', '', ''];
  }
  function saveNames() {
    try { window.localStorage.setItem(NAMEKEY, JSON.stringify(names)); } catch (e) {}
  }
  function nm(i) { return names[i] || 'Joueur ' + (i + 1); }
  function initial(i) { return names[i] ? names[i].charAt(0).toUpperCase() : String(i + 1); }
  function gradient(node, i) {
    node.style.background = COLORS[i];
    node.style.backgroundImage = '-webkit-linear-gradient(315deg, ' + COLORS[i] + ' 0%, ' + DARK[i] + ' 100%)';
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
    flash(i, d);
  }
  function flash(i, d) {
    var f = document.getElementById('f' + i);
    f.className = 'flash';
    f.offsetWidth; /* relance l'animation */
    f.className = 'flash ' + (d > 0 ? 'gain' : 'loss');
  }
  function refresh(i) {
    var p = S.players[i], d = deltas[i] || 0;
    document.getElementById('l' + i).textContent = p.life;
    document.getElementById('d' + i).textContent = d ? (d > 0 ? '+' : '') + d : '';
    var box = document.getElementById('t' + i);
    box.innerHTML = '';
    function chip(icon, value, danger) {
      var c = el('span', 'chip' + (danger ? ' danger' : ''), null, box);
      el('em', '', icon, c); el('span', '', value, c);
    }
    if (p.poison) { chip('☠', p.poison, p.poison >= 7); }
    if (p.energy) { chip('⚡', p.energy); }
    if (p.xp) { chip('★', p.xp); }
    if (p.tax) { chip('Taxe', '+' + p.tax); }
    if (S.commander) {
      for (var j = 0; j < S.n; j++) { if (p.cmd[j]) { chip('⚔ ' + initial(j), p.cmd[j], p.cmd[j] >= 15); } }
    }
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
    el('h3', '', nm(i), sheet).style.color = COLORS[i];
    var grid = el('div', 'grid', null, sheet);
    var foot = el('div', '', null, sheet);
    button(foot, 'Fermer', closeCounters, 'sel');
    function simple(label, key, mult) {
      counterRow(grid, i, label, function () { return p[key]; }, function (d) { p[key] += d * (mult || 1); });
    }
    simple('☠ Poison', 'poison');
    if (S.commander) {
      for (var j = 0; j < S.n; j++) {
        if (j !== i) { commanderRow(j); }
      }
      simple('Taxe commandant', 'tax', 2);
    }
    simple('⚡ Énergie', 'energy');
    simple('★ Expérience', 'xp');
    function commanderRow(j) {
      counterRow(grid, i, '⚔ de ' + nm(j), function () { return p.cmd[j]; }, function (d) {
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
    gradient(cell, i);
    var turned = r.r === 90 || r.r === 270;
    var w = (turned ? r.h : r.w) - 6, h = (turned ? r.w : r.h) - 6;
    var inner = el('div', 'inner', null, cell);
    inner.style.width = w + 'px'; inner.style.height = h + 'px';
    inner.style.left = (r.w - 6 - w) / 2 + 'px'; inner.style.top = (r.h - 6 - h) / 2 + 'px';
    inner.style.webkitTransform = inner.style.transform = 'rotate(' + r.r + 'deg)';

    el('div', 'flash', null, inner).id = 'f' + i;
    var minus = el('div', 'zone minus', null, inner); el('span', '', '−', minus);
    var plus = el('div', 'zone plus', null, inner); el('span', '', '+', plus);
    press(minus, function () { changeLife(i, -1); }, function () { changeLife(i, -10); });
    press(plus, function () { changeLife(i, 1); }, function () { changeLife(i, 10); });

    el('div', 'name', (S.first === i ? '♛ ' : '') + nm(i), inner);
    el('div', 'delta', '', inner).id = 'd' + i;
    var size = Math.floor(Math.min(h * (h < 320 ? 0.36 : 0.42), w * 0.3));
    var life = el('div', 'life', '', inner);
    life.id = 'l' + i; life.style.fontSize = size + 'px'; life.style.marginTop = -size / 2 - (h < 320 ? 8 : 0) + 'px';
    el('div', 'tags', '', inner).id = 't' + i;
    el('div', 'ko', '☠ K.O.', inner).id = 'k' + i;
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
      var fields = el('div', 'names', null, m);
      for (var k = 0; k < draft.n; k++) { nameField(fields, k); }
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
      button(tools, '♛ Premier joueur', pickFirst);
      button(tools, '⚅ Dé 6', rollD6);
      button(tools, '⬢ Dé 20', rollD20);
      button(tools, '◎ Pile ou face', flipCoin);
      button(tools, 'Historique', history);
      button(tools, 'Annuler la dernière action', function () {
        if (!undo.length) { return; }
        S = JSON.parse(undo.pop()); deltas = {}; save(); close();
      });
    });
    modal.scrollTop = y;
  }
  function nameField(parent, k) {
    var input = el('input', '', null, parent);
    input.type = 'text';
    input.maxLength = 14;
    input.placeholder = 'Joueur ' + (k + 1);
    input.value = names[k];
    input.style.borderColor = COLORS[k];
    input.setAttribute('autocorrect', 'off');
    input.addEventListener('input', function () { names[k] = input.value.replace(/^\s+|\s+$/g, ''); saveNames(); }, false);
    input.addEventListener('blur', function () { window.scrollTo(0, 0); }, false);
  }
  /* ---------- Dés et pièce animés ---------- */
  var PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  /* rotation finale qui amène chaque face vers l'écran : avant, droite, arrière, gauche, dessus, dessous */
  var REST = [[0, 0], [0, -90], [0, -180], [0, 90], [-90, 0], [90, 0]];
  function transform(node, v) { node.style.webkitTransform = node.style.transform = v; }
  function cube(parent, fill) {
    var scene = el('div', 'scene', null, parent);
    var drop = el('div', 'drop', null, scene);
    var c = el('div', 'cube', null, drop);
    for (var f = 0; f < 6; f++) { fill(el('div', 'face f' + f, null, c), f); }
    return c;
  }
  function throwCube(c, face, done) {
    transform(c, 'rotateX(-25deg) rotateY(35deg)');
    c.offsetWidth;
    setTimeout(function () {
      transform(c, 'rotateX(' + (1080 + REST[face][0]) + 'deg) rotateY(' + (1440 + REST[face][1]) + 'deg)');
    }, 60);
    diceTimer = setTimeout(done, 1900);
  }
  function screen(title, build) {
    clearTimeout(diceTimer);
    show(function (m) {
      el('h2', '', title, m);
      var stage = el('div', '', null, m);
      var out = el('div', 'outcome', '\u00a0', m);
      var bar = el('div', '', null, m);
      build(stage, out, bar);
      button(bar, 'Retour à la partie', function () { clearTimeout(diceTimer); close(); });
    });
  }
  function rollD6() {
    var v = 1 + Math.floor(Math.random() * 6);
    screen('Dé à 6 faces', function (stage, out, bar) {
      var c = cube(stage, function (face, f) {
        for (var k = 0; k < 9; k++) { el('u', PIPS[f + 1].indexOf(k) >= 0 ? 'pip' : '', null, face); }
      });
      throwCube(c, v - 1, function () { out.textContent = v; });
      button(bar, 'Relancer', rollD6, 'sel');
    });
  }
  function rollD20() {
    var v = 1 + Math.floor(Math.random() * 20), k = 0;
    screen('Dé à 20 faces', function (stage, out, bar) {
      var d = el('div', 'd20', null, stage);
      d.innerHTML = '<svg viewBox="0 0 100 100" width="240" height="240"><polygon points="50,2 93,27 93,73 50,98 7,73 7,27" fill="#8b47b5" stroke="#fff" stroke-width="2"/><path d="M50 2L22 70H78ZM7 27L22 70L7 73M93 27L78 70L93 73M22 70L50 98L78 70" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="1.5"/></svg>';
      var num = el('b', '', '?', d);
      (function spin() {
        if (k < 18) {
          num.textContent = 1 + Math.floor(Math.random() * 20);
          transform(d, 'rotate(' + (k * 80) + 'deg)');
          transform(num, 'rotate(' + (-k * 80) + 'deg)');
          k++;
          diceTimer = setTimeout(spin, 50 + k * 7);
          return;
        }
        num.textContent = v; transform(d, 'rotate(0deg)'); transform(num, 'rotate(0deg)');
        out.textContent = v === 20 ? 'Critique !' : (v === 1 ? 'Aïe…' : '\u00a0');
      }());
      button(bar, 'Relancer', rollD20, 'sel');
    });
  }
  function flipCoin() {
    var heads = Math.random() < 0.5;
    screen('Pile ou face', function (stage, out, bar) {
      var coin = el('div', 'coin', '?', stage), k = 0, total = heads ? 16 : 17;
      (function spin() {
        coin.textContent = k % 2 ? 'P' : 'F';
        transform(coin, 'scaleY(1)');
        if (k++ < total) {
          diceTimer = setTimeout(function () { transform(coin, 'scaleY(.08)'); diceTimer = setTimeout(spin, 75); }, 75);
          return;
        }
        coin.textContent = heads ? 'F' : 'P';
        out.textContent = heads ? 'Face' : 'Pile';
      }());
      button(bar, 'Relancer', flipCoin, 'sel');
    });
  }
  function pickFirst() {
    var winner = Math.floor(Math.random() * S.n);
    screen('Qui commence ?', function (stage, out, bar) {
      /* chaque face porte un joueur ; la face gagnante est la n° winner */
      var c = cube(stage, function (face, f) {
        var i = f % S.n;
        face.className += ' letter';
        face.style.background = COLORS[i];
        face.textContent = initial(i);
      });
      throwCube(c, winner, function () {
        S.first = winner; save();
        out.textContent = nm(winner) + ' commence !';
        out.style.color = COLORS[winner];
      });
      button(bar, 'Relancer', pickFirst, 'sel');
    });
  }
  function history() {
    show(function (m) {
      button(m, 'Retour à la partie', close, 'sel');
      el('h2', '', 'Historique (le plus récent en haut)', m);
      for (var k = S.log.length - 1; k >= 0; k--) {
        var e = S.log[k];
        el('div', 'log', nm(e.i) + ' · ' + e.w + ' ' + (e.d > 0 ? '+' : '') + e.d, m);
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
