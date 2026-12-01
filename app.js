(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const TODAY = new Date().toISOString().slice(0, 10);
  const CABINS = ['economy', 'premium', 'business', 'first'];
  const CABIN_NAME = { economy: 'Economy', premium: 'Premium Economy', business: 'Business', first: 'First' };
  const TYPE2 = ['BD', 'IN', 'ID', 'JP', 'NP', 'LK'];
  const fmtK = (n) => (n == null ? '—' : (n / 1000).toLocaleString('en', { maximumFractionDigits: 1 }) + 'k');
  const fmtN = (n) => Number(n).toLocaleString('en');
  const fmtDate = (s) => d3.utcFormat('%-d %b %Y')(new Date(s + 'T00:00:00Z'));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  let RATES = [], CHANGES = [], EARN = [], EARN_JAL = [], EARN_BA = [], EARN_PT = [], FX = null, AIRPORTS = null, AP_INDEX = new Map();
  const MILE_VALUE_CENTS = 1.2;
  const SP_VERIFIED = true;
  const CUR_LABEL = { TWD: 'NTD', CNY: 'RMB' };
  const curInfo = (q = '#e-cur') => (FX && FX.currencies.find((c) => c.code === $(q).value)) || { code: 'USD', per_usd: 1, unit: 1 };
  const hkdInfo = () => (FX && FX.currencies.find((c) => c.code === 'HKD')) || null;
  const money = (n, code, d = 0) => (code === 'USD' ? 'US$' + Number(n).toLocaleString('en', { minimumFractionDigits: d, maximumFractionDigits: d }) : new Intl.NumberFormat('en', { style: 'currency', currency: code, minimumFractionDigits: d, maximumFractionDigits: d }).format(n));
  const rate = (x) => (x >= 1 ? x.toLocaleString('en', { maximumFractionDigits: 2 }) : x.toLocaleString('en', { maximumSignificantDigits: 2 }));
  const unitLabel = (c) => (c.unit > 1 ? money(c.unit, c.code) : CUR_LABEL[c.code] || c.code);
  function fillCurrencies() {
    if (!FX) return;
    for (const sel of [$('#e-cur'), $('#v-cur')]) {
      if (!sel) continue;
      sel.replaceChildren(...FX.currencies.map((c) => new Option(CUR_LABEL[c.code] || c.code, c.code)));
      sel.value = 'USD'; sel.dataset.prev = 'USD';
    }
    const note = $('#fx-note');
    if (note) note.textContent = `Prices in other currencies are converted with saved exchange rates against the US dollar from ${fmtDate(FX.as_of)}, updated monthly.`;
  }
  function onCurrency(q = '#e-cur', inputs = ['#e-price']) {
    // Keep the same ticket: convert the typed amounts into the newly picked currency.
    const sel = $(q), prev = FX.currencies.find((c) => c.code === sel.dataset.prev), next = curInfo(q);
    for (const i of inputs) {
      const v = Number($(i).value);
      if (prev && v > 0) $(i).value = String(Math.round(v / prev.per_usd * next.per_usd));
    }
    sel.dataset.prev = next.code;
  }
  const usd = (n, d = 0) => 'US$' + Number(n).toLocaleString('en', { minimumFractionDigits: d, maximumFractionDigits: d });
  const state = { airline: 'Cathay', snap: null, band: null, lastAward: null };

  const snaps = (airline) => [...new Set(RATES.filter((d) => d.airline === airline).map((d) => d.effective))].sort();
  const inEffect = (list) => { const p = list.filter((s) => s <= TODAY); return p.length ? p[p.length - 1] : list[0]; };

  function gcMiles(a, b) {
    const r = Math.PI / 180, R = 3958.8;
    const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // City codes covering several airports are measured from the city's main airport.
  const METRO = { NYC: ['JFK', 'New York'], SEL: ['ICN', 'Seoul'], TYO: ['NRT', 'Tokyo'], OSA: ['KIX', 'Osaka'], LON: ['LHR', 'London'], PAR: ['CDG', 'Paris'], MIL: ['MXP', 'Milan'], ROM: ['FCO', 'Rome'], CHI: ['ORD', 'Chicago'], WAS: ['IAD', 'Washington'], BJS: ['PEK', 'Beijing'], JKT: ['CGK', 'Jakarta'], MOW: ['SVO', 'Moscow'], STO: ['ARN', 'Stockholm'], BUE: ['EZE', 'Buenos Aires'], SAO: ['GRU', 'Sao Paulo'], RIO: ['GIG', 'Rio de Janeiro'], YTO: ['YYZ', 'Toronto'], YMQ: ['YUL', 'Montreal'], YEA: ['YEG', 'Edmonton'], DTT: ['DTW', 'Detroit'], SPK: ['CTS', 'Sapporo'], REK: ['KEF', 'Reykjavik'], BUH: ['OTP', 'Bucharest'] };
  function findAirport(text) {
    const t = text.trim();
    const m = t.toUpperCase().match(/^([A-Z0-9]{3})\b/);
    if (m && AP_INDEX.has(m[1])) return AP_INDEX.get(m[1]);
    if (m && METRO[m[1]] && AP_INDEX.has(METRO[m[1]][0])) return { ...AP_INDEX.get(METRO[m[1]][0]), iata: m[1], name: `${METRO[m[1]][1]} (all airports, measured from ${METRO[m[1]][0]})` };
    const low = t.toLowerCase();
    let fallback = null;
    for (const a of AP_INDEX.values()) {
      if ((a.city || '').toLowerCase() === low) { if (/International/i.test(a.name)) return a; fallback = fallback || a; }
    }
    return fallback;
  }

  // ---------- lede ----------
  function drawLede() {
    const p = $('#lede'); p.replaceChildren();
    p.append('Asia Miles prices for Cathay Pacific flights last changed on ', el('b', null, fmtDate(inEffect(snaps('Cathay')))), '. ');
    const up = CHANGES.filter((d) => d.date > TODAY).sort((a, b) => d3.ascending(a.date, b.date))[0];
    p.append(up ? `Next announced change: ${up.title}, from ${fmtDate(up.date)}.` : 'No upcoming change has been announced.');
    // Hidden notices stay hidden in this browser until the text changes (a new price change).
    let hid = null; try { hid = localStorage.getItem('am-lede-hidden'); } catch (e) { /* storage blocked */ }
    $('#lede-wrap').hidden = hid === p.textContent;
  }
  $('#lede-hide').addEventListener('click', () => {
    try { localStorage.setItem('am-lede-hidden', $('#lede').textContent); } catch (e) { /* storage blocked */ }
    $('#lede-wrap').hidden = true;
  });
  // Tapping the page title brings a hidden notice back.
  $('header.top h1').addEventListener('click', () => {
    try { localStorage.removeItem('am-lede-hidden'); } catch (e) { /* storage blocked */ }
    $('#lede-wrap').hidden = false;
  });

  // ---------- calculator ----------
  function drawCalc() {
    const box = $('#calc-result'); box.replaceChildren();
    const msg = (t) => box.append(el('p', 'msg', t));
    const airline = $('#c-airline').value;
    const cabin = $('#c-cabin').value;
    const trip = Number($('#c-trip').value);
    const pax = Math.max(1, Math.floor(Number($('#c-pax').value) || 1));
    let dist = Number($('#c-dist').value);
    let type2 = $('#c-type2').checked;
    let route = null;
    const codes = ['#c-from', '#c-via', '#c-to'].map((s) => $(s).value.trim());
    if (codes[0] || codes[2]) {
      if (!AIRPORTS) return msg('Loading the airport list…');
      const found = codes.map((c) => (c ? findAirport(c) : null));
      const bad = codes.filter((c, i) => c && !found[i]);
      if (bad.length) return msg(`No airport found for ${bad.join(', ')}. Try the three-letter code.`);
      if (!found[0] || !found[2]) return msg('Enter both a From and a To airport.');
      const stops = found.filter(Boolean);
      const legs = [];
      for (let i = 1; i < stops.length; i++) legs.push(gcMiles(stops[i - 1], stops[i]));
      dist = Math.round(d3.sum(legs));
      type2 = stops.some((a) => TYPE2.includes(a.country));
      route = { stops, legs };
    }
    state.lastAward = null;
    if (!(dist > 0)) return msg('Enter two airports or a flight distance in miles.');
    const eff = inEffect(snaps(airline));
    const chart = RATES.filter((d) => d.airline === airline && d.effective === eff).sort((a, b) => a.order - b.order);
    const pick = (list) => {
      if (dist <= 750) return list[0];
      if (dist <= 2750) return list.find((d) => d.band.endsWith(type2 ? 'Type 2' : 'Type 1'));
      if (dist <= 5000) return list.find((d) => d.band.startsWith('2,751'));
      if (dist <= 7500) return list.find((d) => d.band.startsWith('5,001'));
      return list.find((d) => d.band.startsWith('7,501'));
    };
    const band = pick(chart);
    if (!band || band[cabin] == null) return msg('No price recorded for this distance and cabin.');
    const each = band[cabin], total = each * trip * pax;
    state.lastAward = total;

    if (route) {
      box.append(el('div', 'route', route.stops.map((a) => a.iata).join(' → ') + `  ·  ${fmtN(dist)} mi`));
    }
    const t = el('div', 'total', fmtN(total)); t.append(el('small', null, ' miles')); box.append(t);
    const d = el('p', 'detail');
    d.append(el('b', null, fmtN(each)), ` miles per one-way ${CABIN_NAME[cabin]} flight${airline === 'Partner' ? ' on a partner airline' : ''} in the ${band.band} mile band` +
      (trip > 1 ? ', × 2 for a return' : '') + (pax > 1 ? `, × ${pax} travellers` : '') + `. Prices in effect from ${fmtDate(eff)}.`);
    box.append(d);
    if (route) {
      const names = route.stops.map((a) => `${a.iata} ${a.city || a.name}`).join(' → ');
      box.append(el('p', 'detail', `${names}` +
        (route.legs.length > 1 ? `: ${route.legs.map((l) => fmtN(Math.round(l))).join(' + ')} miles` : '') +
        (type2 && dist > 750 && dist <= 2750 ? '. Type 2 price, because the trip touches one of the Type 2 countries.' : '.')));
    }
    const nextEff = snaps(airline).find((s) => s > TODAY);
    if (nextEff) {
      const nb = pick(RATES.filter((r) => r.airline === airline && r.effective === nextEff).sort((a, b) => a.order - b.order));
      if (nb && nb[cabin] != null && nb[cabin] !== each) {
        const f = el('p', 'future');
        f.append(`From ${fmtDate(nextEff)} this trip will cost `, el('b', null, fmtN(nb[cabin] * trip * pax)), ' miles.');
        box.append(f);
      }
    }
    const edge = [750, 2750, 5000, 7500].find((b) => Math.abs(dist - b) <= 30);
    if (edge) box.append(el('p', 'warn', `This trip is within 30 miles of the ${fmtN(edge)} mile band edge. Cathay's own distance may put it in the neighbouring band, so check the price when you book.`));
  }


  // ---------- paid ticket earnings ----------
  const bandIndex = (dist, type2) => (dist <= 750 ? 0 : dist <= 2750 ? (type2 ? 2 : 1) : dist <= 5000 ? 3 : dist <= 7500 ? 4 : 5);
  const bandIndexPartner = (dist) => (dist <= 750 ? 0 : dist <= 2750 ? 1 : dist <= 3700 ? 2 : dist <= 5000 ? 3 : 4);
  const JAL_DOMESTIC_ECON = 'Economy|Domestic|J, Y';
  // Partner airlines: Asia Miles are a % of distance; Status Points by distance band (same bands for JAL and BA).
  const PARTNERS = {
    JAL: { name: 'JAL', rows: () => EARN_JAL, start: 'Business|Full|J, C, D, I', source: "JAL Asia Miles from Cathay's JAL partner page; Status Points from Cathay's calculator." },
    BA: { name: 'BA', rows: () => EARN_BA, start: 'Business||J, C, D, I, R', source: "BA Asia Miles and Status Points read from Cathay's calculator." },
  };
  // The other oneworld partners share one verified table (data/earning-partners.json), keyed by IATA code.
  const PT_NAMES = { AA: 'American Airlines', AS: 'Alaska Group', AT: 'Royal Air Maroc', AY: 'Finnair', FJ: 'Fiji Airways', IB: 'Iberia', MH: 'Malaysia Airlines', QF: 'Qantas', QR: 'Qatar Airways', RJ: 'Royal Jordanian', UL: 'SriLankan Airlines', WY: 'Oman Air' };
  for (const [code, name] of Object.entries(PT_NAMES)) {
    const rows = () => EARN_PT.filter((r) => r.airline === code);
    PARTNERS[code] = {
      name, code, rows,
      get start() { const r = rows().find((x) => x.cabin === 'Business' && x.classes.startsWith('J')) || rows()[0]; return r ? `${r.cabin}|${r.fare}|${r.classes}` : ''; },
      source: `${name} Asia Miles from Cathay's ${name} partner page; Status Points from Cathay's calculator.`,
    };
  }
  const AA_BIZ = (dom) => `Business|${dom ? 'Domestic' : 'International'}|J, C, D, R, I`;
  const usDomestic = (a, b) => a.country === 'US' && b.country === 'US';
  const partner = () => PARTNERS[$('#e-airline').value] || null;
  const earnTable = () => (partner() ? partner().rows() : EARN);
  const fareName = (r) => `${r.cabin}${r.fare ? ' ' + r.fare : ''} (${r.classes})`;
  // Cabin, then fare (Cathay brand only), then an optional fare letter. The exact row lives in the hidden #e-fare.
  const keyOf = (r) => `${r.cabin}|${r.fare}|${r.classes}`;
  const fareKeys = () => [...new Map(earnTable().map((r) => [keyOf(r), r])).values()];
  const lettersOf = (r) => r.classes.split(',').map((x) => x.trim());
  function fillFares() {
    const jal = $('#e-airline').value === 'JAL';
    const pt = partner();
    const keys = fareKeys();
    const cabSel = $('#e-cabin'), brSel = $('#e-brand');
    const prevCab = cabSel.value || (pt ? (pt.start || '').split('|')[0] : 'Business');
    const cabins = [...new Set(keys.map((r) => r.cabin))];
    cabSel.replaceChildren(...cabins.map((c) => new Option(c, c)));
    cabSel.value = cabins.includes(prevCab) ? prevCab : (cabins.includes('Business') ? 'Business' : cabins[0]);
    // Cathay sells Light / Essential / Flex; partners have no brand, so their levels list every fare in the cabin.
    const brands = pt ? [] : [...new Set(keys.filter((r) => r.cabin === cabSel.value).map((r) => r.fare))];
    const prevBr = brSel.value;
    brSel.replaceChildren(...brands.map((b) => new Option(b, b)));
    if (brands.length) brSel.value = brands.includes(prevBr) ? prevBr : brands.includes('Flex') ? 'Flex' : brands[0];
    $('#e-brand-wrap').hidden = !brands.length;
    fillLetters();
    $('#e-jal-note').hidden = !jal;
    $('#e-aa-note').hidden = $('#e-airline').value !== 'AA';
  }
  // Fare rows a ticket in the chosen cabin (and brand) could be, best-earning first.
  function fareLevels() {
    const pt = partner(), cab = $('#e-cabin').value, br = $('#e-brand').value;
    return fareKeys().filter((r) => r.cabin === cab && (pt || r.fare === br));
  }
  function fillLetters() {
    const sel = $('#e-letter'), prev = sel.value;
    const letters = [...new Set(fareLevels().flatMap(lettersOf))].sort();
    sel.replaceChildren(new Option('Not sure', ''), ...letters.map((l) => new Option(l, l)));
    sel.value = letters.includes(prev) ? prev : '';
    pickLevel();
  }
  // Put the chosen level into #e-fare: the fare letter wins; otherwise keep the current level if it still fits.
  function pickLevel(key) {
    const levels = fareLevels(), sel = $('#e-fare'), letter = $('#e-letter').value;
    sel.replaceChildren(...fareKeys().map((r) => new Option(keyOf(r), keyOf(r))));
    let pick = key && levels.find((r) => keyOf(r) === key);
    if (!pick && letter) pick = levels.find((r) => lettersOf(r).includes(letter) && r.fare !== 'Domestic') || levels.find((r) => lettersOf(r).includes(letter));
    if (!pick) pick = levels.find((r) => keyOf(r) === sel.dataset.level);
    if (!pick) pick = levels[0];
    sel.value = pick ? keyOf(pick) : '';
    sel.dataset.level = sel.value;
  }
  const CX_TPE_JP = ['KIX', 'FUK', 'NGO', 'NRT', 'HND'];
  function drawEarn() {
    const box = $('#earn-result'); box.replaceChildren();
    const msg = (t) => { box.append(el('p', 'msg', t)); $('#e-am').placeholder = 'from table'; $('#e-sp').placeholder = 'from table'; };
    const jal = $('#e-airline').value === 'JAL';
    const pt = partner();
    if (!earnTable().length) return msg('The earning table failed to load.');
    if (!AIRPORTS) return msg('Loading the airport list…');
    const codes = ['#e-from', '#e-via', '#e-to'].map((q) => $(q).value.trim());
    const found = codes.map((c) => (c ? findAirport(c) : null));
    const bad = codes.filter((c, i) => c && !found[i]);
    if (bad.length) return msg(`No airport found for ${bad.join(', ')}. Try the three-letter code.`);
    if (!found[0] || !found[2]) return msg('Enter both a From and a To airport.');
    const stops = found.filter(Boolean);
    // Cathay: every flight goes through HKG, except TPE nonstops to and from KIX, FUK, NRT and HND.
    let hkgAdded = 0;
    if (!pt) {
      const hkg = findAirport('HKG');
      const ok = (a, b) => a.iata === 'HKG' || b.iata === 'HKG' || (a.iata === 'TPE' && CX_TPE_JP.includes(b.iata)) || (b.iata === 'TPE' && CX_TPE_JP.includes(a.iata));
      for (let i = 1; i < stops.length; i++) if (hkg && !ok(stops[i - 1], stops[i])) { stops.splice(i, 0, hkg); hkgAdded++; i++; }
    }
    const domestic = (a, b) => a.country === 'JP' && b.country === 'JP';
    // JAL: an Economy fare on a flight within Japan is counted as Economy Domestic (J, Y).
    if (jal && $('#e-fare').value.startsWith('Economy|') && stops.every((s, i) => i === 0 || domestic(stops[i - 1], s))) $('#e-fare').value = JAL_DOMESTIC_ECON;
    // AA: Business within the US (incl. Hawaii) earns 150% instead of 125%; the row is picked per flight.
    const aa = $('#e-airline').value === 'AA';
    if (aa && $('#e-fare').value.startsWith('Business|')) $('#e-fare').value = AA_BIZ(stops.every((s, i) => i === 0 || usDomestic(stops[i - 1], s)));
    const trip = Number($('#e-trip').value);
    const calc = (fareVal) => {
    const [cabin, fare, classes] = fareVal.split('|');
    let am = 0, sp = 0; const legs = [];
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1], b = stops[i];
      const dist = Math.round(gcMiles(a, b));
      let row;
      if (pt) {
        if (jal && fare === 'Domestic' && !domestic(a, b)) return { err: `${a.iata}–${b.iata} isn't a flight within Japan, so the ${cabin} Domestic class doesn't apply. Pick another ${cabin} fare.` };
        const dom = jal && cabin === 'Economy' && domestic(a, b);
        const key = dom ? JAL_DOMESTIC_ECON.split('|') : aa && cabin === 'Business' ? AA_BIZ(usDomestic(a, b)).split('|') : [cabin, fare, classes];
        row = pt.rows().find((r) => r.cabin === key[0] && r.fare === key[1] && r.classes === key[2] && r.order === bandIndexPartner(dist) + 1);
        if (!row) return { err: 'No earning rate recorded for this fare.' };
        am += Math.round(dist * row.asia_miles_pct / 100); sp += row.status_points;
        legs.push(`${a.iata}–${b.iata} ${fmtN(dist)} mi (${row.band}${dom && fare !== 'Domestic' ? ', domestic J, Y' : ''}${aa && cabin === 'Business' ? (row.fare === 'Domestic' ? ', US domestic' : ', international') : ''}, ${row.asia_miles_pct}% miles)`);
      } else {
        const idx = bandIndex(dist, TYPE2.includes(a.country) || TYPE2.includes(b.country));
        row = EARN.find((r) => r.cabin === cabin && r.fare === fare && r.classes === classes && r.order === idx + 1);
        if (!row) return { err: 'No earning rate recorded for this fare.' };
        am += row.asia_miles; sp += row.status_points;
        legs.push(`${a.iata}–${b.iata} ${fmtN(dist)} mi (${row.band})`);
      }
    }
    return { am: am * trip, sp: sp * trip, legs, cabin, fare, classes };
    };
    // Every level this ticket could be, so you can match the Status Points your booking screen shows.
    const seen = new Set();
    // Rows that earn the same on this route (e.g. JAL domestic, AA Business) collapse into one level.
    const levels = fareLevels().map((r) => ({ r, res: calc(keyOf(r)) })).filter((l) => !l.res.err && !seen.has(l.res.am + '/' + l.res.sp) && seen.add(l.res.am + '/' + l.res.sp));
    const main = calc($('#e-fare').value);
    if (main.err) return msg(main.err);
    const { am, sp, legs, cabin, fare, classes } = main;
    $('#e-am').placeholder = fmtN(am) + ' from table'; $('#e-sp').placeholder = fmtN(sp) + ' from table';
    const amIn = $('#e-am').value, spIn = $('#e-sp').value;
    const amUse = amIn !== '' ? Number(amIn) : am, spUse = spIn !== '' ? Number(spIn) : sp;
    const price = Number($('#e-price').value);
    const cur = curInfo();
    box.append(el('div', 'route', stops.map((a) => a.iata).join(' → ') + (trip > 1 ? '  ·  return' : '  ·  one-way')));
    if (hkgAdded) box.append(el('p', 'detail', 'Cathay flights connect in Hong Kong, so HKG was added to this route (only TPE to and from KIX, FUK, NGO, NRT and HND fly nonstop).'));
    if (levels.length > 1) {
      const wrap = el('div', 'levels');
      wrap.append(el('p', 'detail', 'Price levels: tap the one matching the Status Points on your booking screen' + ($('#e-letter').value ? ` (fare letter ${$('#e-letter').value} picks it for you)` : '') + '.'));
      const names = levels.length === 3 ? ['Higher', 'Middle', 'Lowest'] : levels.length === 2 ? ['Higher', 'Lower'] : null;
      levels.forEach((l, i) => {
        const k = keyOf(l.r), on = l.res.am === am && l.res.sp === sp;
        const b = el('button', 'level' + (on ? ' on' : ''));
        b.type = 'button'; b.setAttribute('aria-pressed', String(on));
        const name = pt ? `${l.r.fare ? l.r.fare + ' · ' : ''}${l.r.asia_miles_pct}% miles` : (names ? names[i] : `Level ${i + 1}`);
        b.append(el('span', 'lv-name', name), el('span', 'lv-cls', l.r.classes), el('span', 'lv-pts', `${fmtN(l.res.sp)} SP · ${fmtN(l.res.am)} mi`));
        b.dataset.key = k;
        wrap.append(b);
      });
      box.append(wrap);
    }
    const figs = el('div', 'figs');
    const fig = (cls, value, label) => {
      const f = el('div', 'fig ' + cls);
      const t = el('div', 'total', fmtN(value)); t.append(el('small', null, ' ' + label));
      f.append(t); figs.append(f); return f;
    };
    const fAm = fig('am', amUse, 'Asia Miles');
    const fSp = fig('sp', spUse, 'Status Points');
    box.append(figs);
    if (price > 0) {
      const dp = (x) => (x >= 100 ? 0 : x >= 1 ? 2 : 3);
      // Per-dollar figures always show in US and Hong Kong dollars, whatever currency was paid.
      const usdPaid = price / cur.per_usd;
      const shows = [{ code: 'USD', per_usd: 1 }, (FX && FX.currencies.find((c) => c.code === 'HKD'))].filter(Boolean)
        .map((c) => ({ code: c.code, paid: usdPaid * c.per_usd }));
      const pair = (fn) => { const p = el('p', 'detail'); shows.forEach((c, i) => { if (i) p.append(' · '); fn(p, c); }); return p; };
      const worthUsd = amUse * MILE_VALUE_CENTS / 100;
      const a1 = pair((p, c) => p.append(el('b', null, rate(amUse / c.paid)), ` per ${c.code}`));
      const a2 = pair((p, c) => p.append(el('b', null, amUse ? money(c.paid / amUse, c.code, dp(c.paid / amUse)) : '—'))); a2.append(' per Asia Mile');
      const a3 = pair((p, c) => { if (c.code === 'USD') p.append('Worth '); p.append(el('b', null, money(worthUsd / usdPaid * c.paid, c.code, 2))); });
      a3.append(` at ${MILE_VALUE_CENTS} US cents a mile, ${(worthUsd / usdPaid * 100).toLocaleString('en', { maximumFractionDigits: 1 })}% back`);
      fAm.append(a1, a2, a3);
      const s1 = pair((p, c) => p.append(el('b', null, rate(spUse / c.paid)), ` per ${c.code}`));
      const s2 = pair((p, c) => p.append(el('b', null, spUse ? money(c.paid / spUse, c.code, 2) : '—'))); s2.append(' per Status Point');
      fSp.append(s1, s2);
    }
    box.append(el('p', 'detail', `${cabin}${fare ? ' ' + fare : ''}: ${legs.join(', ')}` + (trip > 1 ? ', each way.' : '.') +
      (amIn !== '' || spIn !== '' ? ' Using your own figures where entered.' : pt ? ' ' + pt.source : ' From Cathay\'s earning table.')));
    if (!(price > 0)) box.append(el('p', 'detail', 'Enter the price you paid to see earnings per dollar.'));
    if (!SP_VERIFIED) box.append(el('p', 'warn', 'Status Points figures are not yet verified.'));
    if ($('#e-airline').value === 'QF' && classes === 'B, H, K, L, M, V') box.append(el('p', 'detail', "Cathay's Qantas page lists 25% for these classes; Cathay's calculator gives 50%, which is used here."));
    if (pt && pt.rows().some((r) => !r.verified)) box.append(el('p', 'warn', `${pt.name} Status Points are not yet verified.`));
  }

  // ---------- value of miles ----------
  function drawValue() {
    const box = $('#value-result'); box.replaceChildren();
    const msg = (t) => box.append(el('p', 'msg', t));
    $('#v-miles').placeholder = state.lastAward ? fmtN(state.lastAward) + ' from award calculator' : 'miles';
    const miles = $('#v-miles').value !== '' ? Number($('#v-miles').value) : state.lastAward;
    const cur = curInfo('#v-cur'), hk = hkdInfo();
    const cash = Number($('#v-cash').value) / cur.per_usd, tax = (Number($('#v-tax').value) || 0) / cur.per_usd;
    if (!(miles > 0)) return msg('Enter the award price in miles, or work one out in the award calculator above.');
    if (!(cash > 0)) return msg('Enter the cash price of the same ticket.');
    const saved = cash - tax;
    if (saved <= 0) return msg('The taxes are as much as the cash price, so the miles save you nothing here.');
    const cpm = saved / miles * 100;
    const good = cpm >= MILE_VALUE_CENTS;
    const t = el('div', 'total', cpm.toLocaleString('en', { maximumFractionDigits: 2 })); t.append(el('small', null, ' US cents per mile')); box.append(t);
    // Amounts always show in US and Hong Kong dollars, whatever currency was typed.
    const both = (u, d = 0) => money(u, 'USD', d) + (hk ? ' · ' + money(u * hk.per_usd, 'HKD', d) : '');
    if (hk) box.append(el('p', 'detail', `${(saved * hk.per_usd / miles * 100).toLocaleString('en', { maximumFractionDigits: 2 })} HK cents per mile`));
    const p1 = el('p', 'detail');
    p1.append(`Using ${fmtN(miles)} miles plus ${both(tax)} in taxes saves `, el('b', null, both(saved)), ' of cash, or ',
      el('b', null, (miles / saved).toLocaleString('en', { maximumFractionDigits: 1 })), ' miles per US dollar' + (hk ? ' · ' : ''));
    if (hk) p1.append(el('b', null, (miles / saved / hk.per_usd).toLocaleString('en', { maximumFractionDigits: 1 })), ' per HK dollar');
    p1.append(' saved.');
    box.append(p1);
    const worth = both(miles * MILE_VALUE_CENTS / 100, 2);
    box.append(el('p', good ? 'detail' : 'warn', good
      ? `That beats your ${MILE_VALUE_CENTS} US cent benchmark. At ${MILE_VALUE_CENTS} US cents these miles are worth ${worth}, so using them is the better deal.`
      : `That's below your ${MILE_VALUE_CENTS} US cent benchmark. At ${MILE_VALUE_CENTS} US cents these miles are worth ${worth}, so paying cash may be the better deal.`));
  }

  // ---------- rate table ----------
  function drawSnapSelect() {
    const sel = $('#t-snap');
    const list = snaps(state.airline);
    if (!state.snap || !list.includes(state.snap)) state.snap = inEffect(list);
    sel.replaceChildren(...list.slice().reverse().map((s) => new Option(fmtDate(s) + (s > TODAY ? ' (announced)' : ''), s)));
    sel.value = state.snap;
    const cur = inEffect(list);
    const b = el('span', 'badge' + (state.snap > TODAY ? ' future' : ''),
      state.snap > TODAY ? 'Announced, not yet in effect' : state.snap === cur ? 'In effect now' : 'Older chart');
    $('#t-badge').replaceChildren(b);
  }
  function drawTable() {
    const tb = $('#t-body'); tb.replaceChildren();
    const rows = RATES.filter((d) => d.airline === state.airline && d.effective === state.snap).sort((a, b) => a.order - b.order);
    const list = snaps(state.airline);
    const prevSnap = list[list.indexOf(state.snap) - 1];
    for (const r of rows) {
      const prev = prevSnap && RATES.find((d) => d.airline === r.airline && d.effective === prevSnap && d.band === r.band);
      const tr = tb.insertRow();
      tr.insertCell().textContent = r.band;
      for (const c of CABINS) {
        const td = tr.insertCell();
        td.append(el('span', 'm', fmtK(r[c])));
        const diff = prev && r[c] != null && prev[c] != null ? r[c] - prev[c] : 0;
        if (diff) td.append(el('span', 'chip ' + (diff > 0 ? 'up' : 'down'), (diff > 0 ? '+' : '−') + fmtK(Math.abs(diff))));
      }
    }
  }

  // ---------- history chart ----------
  function drawBandSelect() {
    const bands = [...new Map(RATES.slice().sort((a, b) => a.order - b.order).map((d) => [d.band, d])).keys()];
    if (!state.band) state.band = bands.find((b) => b.startsWith('7,501')) || bands[0];
    const sel = $('#h-band');
    sel.replaceChildren(...bands.map((b) => new Option(b, b)));
    sel.value = state.band;
  }
  function drawHistory() {
    const box = $('#h-chart'); box.replaceChildren();
    const cabin = $('#h-cabin').value;
    const parse = (s) => new Date(s + 'T00:00:00Z');
    const colors = ['var(--accent)', 'var(--series-2)'];
    const series = ['Cathay', 'Partner'].map((a, i) => ({
      name: a === 'Cathay' ? 'Cathay Pacific' : 'Partner airlines', color: colors[i],
      pts: RATES.filter((d) => d.airline === a && d.band === state.band && d[cabin] != null)
        .sort((x, y) => d3.ascending(x.effective, y.effective))
        .map((d) => ({ date: parse(d.effective), eff: d.effective, v: d[cabin] })),
    })).filter((s) => s.pts.length);
    if (!series.length) { box.textContent = 'No prices recorded for this distance and cabin.'; return; }
    const W = Math.max(280, box.clientWidth), H = 260;
    const all = series.flatMap((s) => s.pts);
    const todayD = parse(TODAY);
    const maxD = d3.max([todayD, d3.max(all, (d) => d.date)]);
    const x = d3.scaleUtc().domain([d3.min(all, (d) => d.date), d3.utcMonth.offset(maxD, 2)]);
    const y = d3.scaleLinear().domain([0, d3.max(all, (d) => d.v) * 1.15]).nice();
    const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img')
      .attr('aria-label', `Miles for ${CABIN_NAME[cabin]} on flights of ${state.band} miles, by date each chart took effect`);
    const yAxis = svg.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(fmtK));
    const left = (d3.max(yAxis.selectAll('text').nodes(), (n) => n.getComputedTextLength()) || 30) + 14;
    const m = { l: left, r: 16, t: 28, b: 28 };
    x.range([m.l, W - m.r]); y.range([H - m.b, m.t]);
    yAxis.attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(fmtK));
    yAxis.select('.domain').remove();
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor(W / 110))).tickSizeOuter(0));
    svg.append('line').attr('x1', x(todayD)).attr('x2', x(todayD)).attr('y1', m.t - 8).attr('y2', H - m.b)
      .style('stroke', 'var(--muted)').style('stroke-dasharray', '3 3');
    svg.append('text').attr('class', 'lbl').attr('x', x(todayD)).attr('y', m.t - 12).attr('text-anchor', 'middle').text('Today');
    const line = d3.line().x((d) => x(d.date)).y((d) => y(d.v)).curve(d3.curveStepAfter);
    const topLast = d3.max(series, (s) => s.pts[s.pts.length - 1].v);
    for (const s of series) {
      const last = s.pts[s.pts.length - 1];
      const ext = [...s.pts, { ...last, date: d3.max([maxD, last.date]) }];
      svg.append('path').datum(ext).attr('d', line).style('fill', 'none').style('stroke', s.color).style('stroke-width', 2);
      svg.append('text').attr('class', 'lbl').attr('x', x(ext[ext.length - 1].date)).attr('y', y(last.v) + (last.v >= topLast ? -8 : 16))
        .attr('text-anchor', 'end').text(s.name);
    }
    const tip = el('div', 'tip'); tip.hidden = true; box.append(tip);
    for (const s of series) {
      svg.append('g').selectAll('circle').data(s.pts).join('circle')
        .attr('cx', (d) => x(d.date)).attr('cy', (d) => y(d.v)).attr('r', 5)
        .style('fill', s.color).style('stroke', 'var(--panel)').style('stroke-width', 2)
        .on('pointerenter', (ev, d) => {
          tip.replaceChildren(el('b', null, fmtN(d.v) + ' miles'), el('span', null, ` · ${s.name}, from ${fmtDate(d.eff)}`));
          tip.hidden = false;
          const px = x(d.date) / W * box.clientWidth, py = y(d.v) / H * box.clientHeight;
          tip.style.left = Math.min(Math.max(0, px - tip.offsetWidth / 2), box.clientWidth - tip.offsetWidth) + 'px';
          tip.style.top = Math.max(0, py - tip.offsetHeight - 12) + 'px';
        })
        .on('pointerleave', () => { tip.hidden = true; });
    }
  }

  // ---------- change log ----------
  function drawLog() {
    const ul = $('#log'); ul.replaceChildren();
    for (const d of CHANGES.slice().sort((a, b) => d3.descending(a.date, b.date))) {
      const li = el('li');
      const t = el('time', null, fmtDate(d.date)); t.dateTime = d.date;
      const body = el('div');
      body.append(el('p', null, d.summary));
      const meta = el('div', 'meta');
      meta.append(el('span', 'badge' + (d.date > TODAY ? ' future' : ''), d.date > TODAY ? 'Announced' : d.title));
      if (d.date > TODAY) meta.append(el('span', null, d.title));
      if (d.link && /^https?:\/\//.test(d.link)) { const a = el('a', null, 'Source'); a.href = d.link; a.target = '_blank'; a.rel = 'noopener'; meta.append(a); }
      body.append(meta); li.append(t, body); ul.append(li);
    }
  }

  // ---------- wiring ----------
  function wire() {
    for (const e of document.querySelectorAll('#calc-form input, #calc-form select')) {
      e.addEventListener('input', () => { drawCalc(); drawValue(); }); e.addEventListener('change', () => { drawCalc(); drawValue(); });
    }
    for (const e of document.querySelectorAll('#earn-form input, #earn-form select')) { e.addEventListener('input', drawEarn); e.addEventListener('change', drawEarn); }
    $('#e-airline').addEventListener('change', () => { $('#e-letter').value = ''; fillFares(); drawEarn(); });
    $('#e-cabin').addEventListener('change', () => { fillFares(); drawEarn(); });
    $('#e-brand').addEventListener('change', () => { fillLetters(); drawEarn(); });
    $('#e-letter').addEventListener('change', () => { pickLevel(); drawEarn(); });
    // Level buttons: handled on the result box, on mousedown too, because leaving an airport field redraws the box before a click lands.
    const onLevel = (ev) => { const b = ev.target.closest && ev.target.closest('.level'); if (!b || !b.dataset.key) return; ev.preventDefault(); $('#e-letter').value = ''; pickLevel(b.dataset.key); drawEarn(); };
    $('#earn-result').addEventListener('mousedown', onLevel);
    $('#earn-result').addEventListener('click', onLevel);
    $('#e-cur').addEventListener('change', () => { if (FX) onCurrency(); drawEarn(); });
    $('#v-cur').addEventListener('change', () => { if (FX) onCurrency('#v-cur', ['#v-cash', '#v-tax']); drawValue(); });
    for (const e of document.querySelectorAll('#value-form input')) { e.addEventListener('input', drawValue); e.addEventListener('change', drawValue); }
    for (const f of document.querySelectorAll('#earn-form, #value-form')) f.addEventListener('submit', (ev) => ev.preventDefault());
    $('#calc-form').addEventListener('submit', (ev) => ev.preventDefault());
    $('#t-airline').addEventListener('change', (ev) => { state.airline = ev.target.value; state.snap = null; drawSnapSelect(); drawTable(); });
    $('#t-snap').addEventListener('change', (ev) => { state.snap = ev.target.value; drawSnapSelect(); drawTable(); });
    $('#h-band').addEventListener('change', (ev) => { state.band = ev.target.value; drawHistory(); });
    $('#h-cabin').addEventListener('change', drawHistory);
    let w = 0;
    new ResizeObserver(() => { const nw = $('#h-chart').clientWidth; if (nw !== w) { w = nw; drawHistory(); } }).observe($('#h-chart'));
  }

  // ---------- tabs ----------
  const TABS = ['cash', 'redemption', 'award-chart'];
  function showTab() {
    const want = location.hash.replace('#', '');
    const name = TABS.includes(want) ? want : 'cash';
    for (const t of TABS) {
      const panel = document.getElementById(t), tab = document.getElementById('tab-' + t);
      if (panel) panel.hidden = t !== name;
      if (tab) { tab.setAttribute('aria-selected', String(t === name)); tab.tabIndex = t === name ? 0 : -1; }
    }
    const vp = document.getElementById('value-panel'); if (vp) vp.hidden = !(name === 'cash' || name === 'redemption');
    if (name === 'award-chart' && RATES.length) drawHistory();
  }
  window.addEventListener('hashchange', showTab);
  document.querySelector('.tabs')?.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    const cur = TABS.indexOf((location.hash || '#cash').slice(1));
    const next = TABS[(Math.max(0, cur) + (ev.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    location.hash = next; document.getElementById('tab-' + next)?.focus();
  });
  showTab();

  async function load() {
    try {
      [RATES, CHANGES, EARN, EARN_JAL, EARN_BA, EARN_PT] = await Promise.all(['data/rates.json', 'data/changes.json', 'data/earning.json', 'data/earning-jal.json', 'data/earning-ba.json', 'data/earning-partners.json'].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); })));
    } catch (e) {
      $('#lede').textContent = 'The price data failed to load. Refresh the page to try again.';
      return;
    }
    try { FX = await fetch('data/fx.json').then((r) => { if (!r.ok) throw new Error('fx'); return r.json(); }); } catch (e) { FX = null; }
    fillCurrencies();
    drawLede(); drawSnapSelect(); drawTable(); drawBandSelect(); drawHistory(); drawLog(); fillFares(); drawCalc(); drawEarn(); drawValue(); wire();
    try {
      AIRPORTS = await fetch('data/airports.json').then((r) => r.json());
      AP_INDEX = new Map(AIRPORTS.map((a) => [a.iata.toUpperCase(), a]));
      const dl = $('#airports');
      const metroOpts = Object.entries(METRO).map(([k, [ap, city]]) => { const o = document.createElement('option'); o.value = k; o.label = `${city}, all airports (measured from ${ap})`; return o; });
      dl.replaceChildren(...metroOpts, ...AIRPORTS.map((a) => { const o = document.createElement('option'); o.value = a.iata; o.label = `${a.city || ''}, ${a.name} (${a.country})`; return o; }));
    } catch (e) {
      AIRPORTS = null;
      $('#calc-result').replaceChildren(el('p', 'msg', 'The airport list failed to load. Enter a distance instead, or refresh the page.'));
      $('#earn-result').replaceChildren(el('p', 'msg', 'The airport list failed to load. Refresh the page to try again.'));
      return;
    }
    drawCalc(); drawEarn(); drawValue();
  }
  load();
})();
