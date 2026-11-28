// Fathom's page. It reads window.RADAR, written beside this folder by main.ts.
// impliedOf is the same integer formula as lib/model.ts: TVL times the category's
// median mcap/TVL, times growth, unissued tenure and chain breadth. No network.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var root = document.getElementById('app');

  function growthBps(change, model) {
    var raw = change === null || change === undefined || !isFinite(change) ? 0 : change;
    var g = Math.min(model.growth_cap, Math.max(model.growth_floor, raw));
    return 10000 + Math.round(model.growth_per_point * g);
  }
  function tenureBps(age, model) {
    var missing = age === null || age === undefined;
    var used = Math.max(0, missing ? model.unknown_age_days : age);
    var capped = Math.min(used, model.tenure_days);
    return model.tenure_floor_bps + Math.round((model.tenure_span_bps * capped) / model.tenure_days);
  }
  function breadthBps(count, model) {
    var extra = Math.min(model.breadth_max_extra, Math.max(0, count - 1));
    return 10000 + model.breadth_step_bps * extra;
  }
  function impliedUsd(tvl, peer, growth, tenure, breadth) {
    var unit = 10000n;
    var div = unit * unit * unit * unit;
    var n = (BigInt(tvl) * BigInt(peer) * BigInt(growth) * BigInt(tenure) * BigInt(breadth) + div / 2n) / div;
    var cap = 100000000000000n;
    if (n > cap) n = cap;
    if (n < 1n) n = 1n;
    return Number(n);
  }
  function peerOf(category) {
    var found = null;
    for (var i = 0; i < DATA.peer_rows.length; i++) {
      if (DATA.peer_rows[i].category === category) found = DATA.peer_rows[i];
    }
    if (found && found.n >= DATA.model.peer_min_n) return { bps: found.median_bps, n: found.n, source: 'category' };
    if (found) return { bps: DATA.global_peer_bps, n: found.n, source: 'global' };
    return { bps: DATA.global_peer_bps, n: 0, source: 'global' };
  }
  function impliedOf(row) {
    var peer = peerOf(row.category);
    var growth = growthBps(row.change_7d, DATA.model);
    var tenure = tenureBps(row.age_days, DATA.model);
    var breadth = breadthBps(row.chains.length, DATA.model);
    return { value: impliedUsd(row.tvl_usd, peer.bps, growth, tenure, breadth), peer: peer, growth: growth, tenure: tenure, breadth: breadth };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined || child === false) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var sign = n < 0 ? '-' : '';
    var v = Math.abs(n);
    if (v >= 1e9) return sign + '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return sign + '$' + (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return sign + '$' + (v / 1e3).toFixed(1) + 'K';
    return sign + '$' + Math.round(v);
  }
  function fmtFull(n) {
    return '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var t = (Math.round(n * 100) / 100).toFixed(2);
    return (n > 0 ? '+' : '') + t + '%';
  }
  function fmtAge(row) {
    if (row.age_assumed || row.age_days === null || row.age_days === undefined) return '365d*';
    if (row.age_days >= 365) return (row.age_days / 365).toFixed(1) + 'y';
    return String(row.age_days) + 'd';
  }
  function fmtX(bps) { return (bps / 10000).toFixed(3) + '×'; }
  function pctClass(n) {
    if (n === null || n === undefined || !isFinite(n) || n === 0) return 'flat';
    return n > 0 ? 'up' : 'down';
  }
  function splitStep(s) {
    var c = s.lastIndexOf(' Cost: ');
    var t = s.lastIndexOf(' Time: ');
    if (c < 0 || t < 0 || t < c) return { text: s, cost: '', time: '' };
    return {
      text: s.slice(0, c),
      cost: s.slice(c + 7, t).replace(/\.$/, ''),
      time: s.slice(t + 7).replace(/\.$/, '')
    };
  }

  if (!DATA || !DATA.rows) {
    root.appendChild(el('p', { class: 'empty', text: 'Fathom has no data.js beside this page. Run main.ts so the board is written next to dashboard/.' }));
    return;
  }

  var state = { q: '', category: 'all', scope: 'all', chain: 'all', sort: 'implied', dir: -1, selected: null };
  var mismatches = 0;
  DATA.rows.forEach(function (row) {
    if (impliedOf(row).value !== row.implied_value_usd) mismatches += 1;
  });

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('scope')) state.scope = params.get('scope');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('dir')) state.dir = Number(params.get('dir')) === 1 ? 1 : -1;
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.scope !== 'all') params.set('scope', state.scope);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.dir !== -1) params.set('dir', String(state.dir));
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    var url = window.location.pathname + window.location.search + (next ? '#' + next : '');
    window.history.replaceState(null, '', url);
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.scope === 'watchlist' && r.band !== 'watchlist') return false;
      if (state.scope === 'early' && r.band !== 'early') return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av;
      var bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -1e99 : a.change_7d; bv = b.change_7d === null ? -1e99 : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? 1e99 : a.age_days; bv = b.age_days === null ? 1e99 : b.age_days; }
      else if (key === 'peer') { av = a.peer_bps; bv = b.peer_bps; }
      else if (key === 'category') { av = (a.category || '').toLowerCase(); bv = (b.category || '').toLowerCase(); }
      else if (key === 'lift') { av = a.tvl_rank - a.rank; bv = b.tvl_rank - b.rank; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function options(values, allLabel, current) {
    var nodes = [el('option', { value: 'all', text: allLabel, selected: current === 'all' ? 'selected' : null })];
    values.forEach(function (v) {
      nodes.push(el('option', { value: v, text: v, selected: v === current ? 'selected' : null }));
    });
    return nodes;
  }

  function omittedLine(floor) {
    var c = DATA.counts;
    var aside = c.unscored_large - c.unscored_omitted;
    return c.unscored_omitted + ' names above $' + floor + 'M record no token and still sit outside the sealed watchlist, so they are not scored: a parent protocol is not in the file. ' + aside + ' others fail the wrapped, staked, bridge, version or exchange rule.';
  }
  function liftLine() {
    var best = null;
    for (var i = 0; i < DATA.rows.length; i++) {
      var row = DATA.rows[i];
      var delta = row.tvl_rank - row.rank;
      if (best === null || delta > best.delta || (delta === best.delta && row.slug < best.row.slug)) best = { row: row, delta: delta };
    }
    if (!best || best.delta <= 0) return 'No row outranks its TVL place.';
    var why = best.row.peer_source === 'category'
      ? best.row.category + ' comps trade at ' + fmtX(best.row.peer_bps) + ', against a global ' + fmtX(DATA.global_peer_bps)
      : 'growth and unissued life move it on the global multiple';
    return 'Largest lift versus a TVL sort: ' + best.row.name + ', TVL #' + best.row.tvl_rank + ' to rank #' + best.row.rank + ', because ' + why + '.';
  }
  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('i', { class: 'mark' }), el('b', { text: 'FATHOM' }), el('span', { text: 'Pre-token launch radar' })),
      el('div', { class: 'meta', text: 'Snapshot ' + DATA.as_of + '  ·  ' + DATA.model.version })
    );
  }

  function lede() {
    var c = DATA.counts;
    var floor = Math.round(DATA.floor_usd / 1e6);
    return el('section', { class: 'lede' },
      el('h1', { text: 'What an unissued token would be worth' }),
      el('p', { text: 'Implied value is TVL times the median market cap per dollar of TVL of tokens that already trade in the same category, tilted by seven-day growth, how long the protocol has been tracked with no token on record, and how many chains it lists. Protocols that already record a token stay off the board and only set those multiples. The figure is this board’s claim, not a date for a launch.' }),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('span', { text: 'Watchlist covered' }), el('b', { text: c.watchlist + ' / ' + c.watchlist })),
        el('div', { class: 'stat' }, el('span', { text: 'Ranked, ' + c.early + ' below $' + floor + 'M' }), el('b', { text: String(c.board) })),
        el('div', { class: 'stat' }, el('span', { text: 'Moved ≥ 10 vs TVL' }), el('b', { text: String(c.moved_by_10) })),
        el('div', { class: 'stat' }, el('span', { text: 'Tokens setting multiples' }), el('b', { text: String(c.peers) })),
        el('div', { class: 'stat' }, el('span', { text: 'Already record a token' }), el('b', { text: String(c.token_recorded) }))
      ),
      el('p', { class: 'note', text: omittedLine(floor) + ' ' + liftLine() })
    );
  }

  function controls(shown) {
    var categories = [];
    var chains = [];
    var seenC = {};
    var seenH = {};
    DATA.rows.forEach(function (r) {
      var c = r.category || 'Uncategorized';
      if (!seenC[c]) { seenC[c] = true; categories.push(c); }
      r.chains.forEach(function (ch) { if (!seenH[ch]) { seenH[ch] = true; chains.push(ch); } });
    });
    var byCode = function (a, b) { return a < b ? -1 : a > b ? 1 : 0; };
    categories.sort(byCode);
    chains.sort(byCode);
    var search = el('input', { type: 'search', id: 'q', value: state.q, placeholder: 'Name, category or chain', 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var category = el('select', { id: 'category', 'aria-label': 'Filter by category' }, options(categories, 'All categories', state.category));
    category.addEventListener('change', function () { state.category = category.value; writeHash(); render(); });
    var scope = el('select', { id: 'scope', 'aria-label': 'Filter by band' },
      el('option', { value: 'all', text: 'Watchlist and early', selected: state.scope === 'all' ? 'selected' : null }),
      el('option', { value: 'watchlist', text: 'Watchlist only', selected: state.scope === 'watchlist' ? 'selected' : null }),
      el('option', { value: 'early', text: 'Below the floor', selected: state.scope === 'early' ? 'selected' : null })
    );
    scope.addEventListener('change', function () { state.scope = scope.value; writeHash(); render(); });
    var chain = el('select', { id: 'chain', 'aria-label': 'Filter by chain' }, options(chains, 'All chains', state.chain));
    chain.addEventListener('change', function () { state.chain = chain.value; writeHash(); render(); });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), category),
      el('div', { class: 'field' }, el('label', { for: 'scope', text: 'Band' }), scope),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chain),
      el('div', { class: 'count', text: shown + ' of ' + DATA.rows.length + ' shown' })
    );
  }

  function sortBy(key) {
    if (state.sort === key) state.dir = -state.dir;
    else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
    writeHash();
    render();
  }
  function th(key, label, numeric) {
    var pressed = state.sort === key ? (state.dir < 0 ? 'descending' : 'ascending') : 'none';
    return el('th', { class: numeric ? 'num' : '', scope: 'col' },
      el('button', { type: 'button', 'aria-sort': pressed, onclick: function () { sortBy(key); }, text: label })
    );
  }

  function rowCells(r) {
    var move = r.tvl_rank - r.rank;
    var moveText = move === 0 ? 'same' : (move > 0 ? '+' + move : String(move));
    return [
      el('td', { class: 'rank', text: String(r.rank) }),
      el('td', null, el('span', { class: 'name', text: r.name }), el('span', { class: 'pill ' + (r.band === 'watchlist' ? 'watch' : 'early'), text: r.band === 'watchlist' ? 'FLOOR' : 'EARLY' })),
      el('td', { class: 'cat', text: r.category || 'Uncategorized' }),
      el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
      el('td', { class: 'num ' + pctClass(r.change_7d), text: fmtPct(r.change_7d) }),
      el('td', { class: 'num', text: fmtAge(r) }),
      el('td', { class: 'num', text: fmtX(r.peer_bps) }),
      el('td', { class: 'num implied', text: fmtUsd(r.implied_value_usd) }),
      el('td', { class: 'num ' + (move > 0 ? 'lift' : move < 0 ? 'drop' : 'delta'), text: moveText })
    ];
  }

  function table(list) {
    var body = el('tbody');
    list.forEach(function (r) {
      body.appendChild(el('tr', {
        'aria-selected': state.selected === r.slug ? 'true' : 'false',
        onclick: function () { state.selected = r.slug; writeHash(); render(); }
      }, rowCells(r)));
    });
    return el('div', { class: 'table-wrap' },
      list.length === 0 ? el('p', { class: 'empty', text: 'Nothing on the board matches this filter.' }) : el('table', null,
        el('thead', null, el('tr', null,
          th('implied', 'Rank', false),
          th('name', 'Protocol', false),
          th('category', 'Category', false),
          th('tvl', 'TVL', true),
          th('growth', '7d', true),
          th('age', 'Unissued', true),
          th('peer', 'Peer', true),
          th('implied', 'Implied', true),
          th('lift', 'Lift', true)
        )),
        body
      ),
      el('p', { class: 'legend', text: 'FLOOR is the sealed watchlist, at or above the snapshot floor. EARLY is a pre-token protocol below it that is not a wrapped, staked, bridged, versioned or exchange product. 365d* means the listing date was unreported and the model used 365 days. Peer is the category median when at least ' + DATA.model.peer_min_n + ' tokens have a market cap, otherwise the global ' + fmtX(DATA.global_peer_bps) + ' from ' + DATA.global_peer_n + ' comps. Bridges, liquid staking, restaked BTC and CEX comps are left out of that set.' })
    );
  }

  function find(slug) {
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) return DATA.rows[i];
    return null;
  }

  function formulaTable(rows) {
    var body = el('tbody');
    rows.forEach(function (item) {
      body.appendChild(el('tr', null,
        el('th', { scope: 'row', text: item[0] }),
        el('td', { class: 'num', text: item[1] }),
        el('td', { class: 'why', text: item[2] })
      ));
    });
    return el('table', { class: 'formula' }, body);
  }

  function detail(row, list) {
    var math = impliedOf(row);
    var agrees = math.value === row.implied_value_usd;
    var peerLabel = row.peer_source === 'category'
      ? row.category + ' median, ' + row.peer_n + ' tokens'
      : 'global median, ' + row.peer_n + ' ' + (row.category || 'unlisted') + ' comps is under ' + DATA.model.peer_min_n;
    var ageLabel = row.age_assumed ? 'listing date missing, scored as ' + DATA.model.unknown_age_days + ' days' : row.age_days + ' days unissued, of ' + DATA.model.tenure_days;
    var mini = el('div', { class: 'mini' });
    list.forEach(function (r) {
      mini.appendChild(el('button', { type: 'button', 'aria-current': r.slug === row.slug ? 'true' : 'false', onclick: function () { state.selected = r.slug; writeHash(); render(); } },
        el('span', { class: 'rank', text: String(r.rank) }),
        el('span', null, el('span', { class: 'nm', text: r.name }), el('span', { class: 'subline', text: (r.category || 'Uncategorized') + ' · ' + (r.band === 'watchlist' ? 'floor' : 'early') })),
        el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
      ));
    });
    var steps = el('ol', { class: 'steps' });
    row.farm_steps.forEach(function (raw, i) {
      var step = splitStep(raw);
      steps.appendChild(el('li', null,
        el('span', { class: 'idx', text: String(i + 1) }),
        el('div', null,
          el('p', { text: step.text }),
          el('div', { class: 'costline' }, el('span', { text: 'Cost  ' + step.cost }), el('span', { class: 'dot', text: '·' }), el('span', { text: 'Time  ' + step.time }))
        )
      ));
    });
    var move = row.tvl_rank - row.rank;
    return el('div', { class: 'split' },
      mini,
      el('article', { class: 'dossier' },
        el('header', null,
          el('div', null,
            el('h2', { text: row.name }),
            el('p', { class: 'kicker', text: (row.category || 'Uncategorized') + ' · ' + (row.chains.length ? row.chains.join(', ') : 'no chain on record') + ' · records no token' })
          ),
          el('button', { class: 'close', type: 'button', onclick: function () { state.selected = null; writeHash(); render(); }, text: 'Close' })
        ),
        formulaTable([
          ['TVL', fmtFull(row.tvl_usd), 'whole dollars in the snapshot'],
          ['Peer multiple', fmtX(row.peer_bps), peerLabel],
          ['Growth', fmtX(row.growth_bps), fmtPct(row.change_7d) + ' clamped, ' + DATA.model.growth_per_point + ' bps per point'],
          ['Unissued life', fmtX(row.tenure_bps), ageLabel],
          ['Chain breadth', fmtX(row.breadth_bps), row.chains.length + ' chain' + (row.chains.length === 1 ? '' : 's') + ' listed'],
          ['Implied value', fmtFull(row.implied_value_usd), 'rank ' + row.rank + ' · TVL rank ' + row.tvl_rank + (move === 0 ? '' : move > 0 ? ' · up ' + move : ' · down ' + Math.abs(move))]
        ]),
        el('p', { class: agrees ? 'agree' : 'agree bad', text: agrees ? 'impliedOf() in this page recomputes the same whole-dollar figure the board file carries.' : 'impliedOf() does not match the board figure. The board file is the one the gate ranks.' }),
        el('p', { class: 'kicker', text: 'Farm on ' + row.chain + ' · principal $' + row.capital_usd + ' · gas $' + (row.gas_cents / 100).toFixed(row.gas_cents % 100 ? 2 : 0).replace(/\.00$/, '') + (row.gas_on_card ? '' : ' default') + ' · hold ' + row.hold_days + ' days. A falling 7-day tape shortens the hold and halves the principal; a young listing lengthens it.' }),
        steps
      )
    );
  }

  function filterBanner() {
    if (state.category === 'all' && state.scope === 'all' && state.chain === 'all' && !state.q.trim()) return null;
    var bits = [];
    if (state.category !== 'all') {
      var peer = peerOf(state.category);
      var how = peer.source === 'category'
        ? 'from ' + peer.n + ' tokens in this category that already have a market cap'
        : 'the global median, because this category has ' + peer.n + ' comps and the model wants ' + DATA.model.peer_min_n;
      bits.push(state.category + ' is priced at ' + fmtX(peer.bps) + ', ' + how);
    }
    if (state.scope === 'watchlist') bits.push('watchlist only');
    if (state.scope === 'early') bits.push('below the floor only');
    if (state.chain !== 'all') bits.push('lists ' + state.chain);
    if (state.q.trim()) bits.push('matching the search');
    return el('p', { class: 'banner', text: bits.join('. ') + '.' });
  }
  function render() {
    var list = sorted(filtered());
    var selected = state.selected ? find(state.selected) : null;
    if (state.selected && !selected) state.selected = null;
    root.className = selected ? 'detail' : '';
    var banner = filterBanner();
    var chrome = [header(), lede(), controls(list.length)];
    if (banner) chrome.push(banner);
    root.replaceChildren.apply(root, chrome);
    var stage = el('div', { class: 'stage' });
    stage.appendChild(selected ? detail(selected, list) : table(list));
    if (mismatches) stage.appendChild(el('p', { class: 'agree bad', text: mismatches + ' rows disagree with impliedOf().' }));
    root.appendChild(stage);
    var current = stage.querySelector('[aria-current="true"]');
    if (current && current.scrollIntoView) current.scrollIntoView({ block: 'center' });
    var q = document.getElementById('q');
    if (q && document.activeElement && document.activeElement.id === 'q') {
      q.focus();
      var pos = state.q.length;
      if (q.setSelectionRange) q.setSelectionRange(pos, pos);
    }
  }

  readHash();
  render();
  globalThis.FATHOM_ENGINE = { growthBps: growthBps, tenureBps: tenureBps, breadthBps: breadthBps, impliedUsd: impliedUsd, peerOf: peerOf, impliedOf: impliedOf };
})();
