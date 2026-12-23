const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
const dateKo = (d, year) => {
  const [y, m, day] = d.split('-').map(Number), w = '일월화수목금토'[new Date(y, m - 1, day).getDay()];
  return `${year ? `${y}년 ` : ''}${m}월 ${day}일(${w})`;
};
const pt = (n, digits = 1) => {
  const v = Math.abs(n).toFixed(digits);
  return `<span class="num ${n < 0 ? 'minus' : ''}">${n > 0 ? '+' : n < 0 ? '−' : ''}${v}</span>`;
};
const plain = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(1);

let S, P, T;
const team = id => T.get(id);
const player = id => P.get(id);

{
  const main = document.getElementById('main');
  const months = new Map();
  const ui = { sort: 'pt', desc: true, team: '', q: '', month: '', gteam: '', gplayer: '', focus: null };
  const TARGET_GAMES = 120, CUT = 6;

  const get = async (url, onBytes) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    const reader = res.body.getReader(), parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      onBytes?.(size += value.length);
    }
    return JSON.parse(await new Blob(parts).text());
  };

  const loadGame = async (id, onBytes) => {
    const info = S.games.find(g => g.id === id);
    if (!info) return null;
    const month = info.date.slice(0, 7);
    if (!months.has(month)) months.set(month, get(`data/paifu-${month}.json?v=${encodeURIComponent(S.tag)}`, onBytes).catch(e => { months.delete(month); throw e; }));
    return { info, game: (await months.get(month)).find(g => g.id === id) };
  };

  function prepare() {
    T = new Map(S.teams.map(t => [t.id, { ...t, pts: [], ranks: [0, 0, 0, 0], total: 0 }]));
    P = new Map(S.players.map(p => [p.id, { ...p, log: [], ranks: [0, 0, 0, 0] }]));
    for (const g of S.games) {
      if (g.stage !== 'regular') continue;
      g.p.forEach((id, i) => {
        const t = team(g.t[i]), p = player(id);
        t.total += g.pt[i]; t.pts.push(t.total); t.ranks[g.rk[i] - 1]++;
        p.ranks[g.rk[i] - 1]++;
        p.log.push({ g, i, sum: (p.log.at(-1)?.sum ?? 0) + g.pt[i] });
      });
    }
    for (const p of P.values()) {
      p.games = p.log.length;
      p.avgRank = p.ranks.reduce((a, n, i) => a + n * (i + 1), 0) / p.games;
      p.top = 100 * p.ranks[0] / p.games;
      p.avoid = 100 - 100 * p.ranks[3] / p.games;
    }
    S.rank = [...T.values()].sort((a, b) => b.total - a.total);
    S.people = [...P.values()].sort((a, b) => b.pt - a.pt);
    S.rank.forEach((t, i) => { t.rank = i + 1; });
    S.people.forEach((p, i) => { p.rank = i + 1; });
    ui.focus = S.rank[0].id;
    ui.month = S.months.at(-1);
  }

  const link = p => `<a href="#player-${p.id}">${esc(p.ko)}</a>`;

  function lineChart(box, series, { xLabel, tip, short }) {
    box.classList.add('chart');
    box.classList.toggle('short', !!short);
    box.innerHTML = '<svg role="img"></svg><div class="tip" hidden></div>';
    const svg = box.firstChild, note = box.lastChild;
    svg.setAttribute('aria-label', series.filter(s => s.on).map(s => `${s.name} 누적 포인트 ${plain(s.data.at(-1))}`).join(', '));
    const all = series.flatMap(s => s.data), n = Math.max(...series.map(s => s.data.length));
    const step = [50, 100, 200, 250, 500].find(v => (Math.max(...all, 0) - Math.min(...all, 0)) / v <= 7) ?? 1000;
    const lo = Math.floor(Math.min(...all, 0) / step) * step, hi = Math.ceil(Math.max(...all, 0) / step) * step;
    let geo;
    const draw = () => {
      const W = svg.clientWidth, H = svg.clientHeight;
      if (!W) return;
      const L = 46, R = series.length > 1 ? 84 : 12, B = 26, A = 10;
      const x = i => L + (W - L - R) * (i / n), y = v => A + (H - A - B) * (hi - v) / (hi - lo);
      geo = { x, L, R, W, H, B, A };
      let out = '';
      for (let v = lo; v <= hi; v += step) out += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--${v ? 'line' : 'soft'})"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v < 0 ? '−' : ''}${Math.abs(v)}</text>`;
      const every = n > 60 ? 20 : n > 24 ? 10 : 5;
      for (let i = every; i <= n; i += every) out += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${i}${i + every > n ? xLabel : ''}</text>`;
      const path = s => `<path d="M${x(0)} ${y(0)}${s.data.map((v, i) => `L${x(i + 1).toFixed(1)} ${y(v).toFixed(1)}`).join('')}" fill="none" stroke="var(--${s.on ? 'red' : 'mark'})" stroke-width="${s.on ? 2.5 : 1.5}" stroke-linejoin="round" stroke-linecap="round"/>`;
      out += series.filter(s => !s.on).map(path).join('') + series.filter(s => s.on).map(path).join('');
      for (const s of series) if (s.on) out += `<circle cx="${x(s.data.length)}" cy="${y(s.data.at(-1))}" r="5" fill="var(--red)" stroke="var(--bg)" stroke-width="2"/>`;
      if (series.length > 1) {
        const ends = series.map(s => ({ s, at: y(s.data.at(-1)) })).sort((a, b) => a.at - b.at);
        ends.forEach((e, i) => { e.y = i ? Math.max(e.at, ends[i - 1].y + 16) : e.at; });
        for (const { s, at, y: ty } of ends) {
          const ex = x(s.data.length);
          out += `<path d="M${ex + 6} ${at}L${W - R + 12} ${ty}" stroke="var(--mark)" fill="none"/><text x="${W - R + 15}" y="${ty + 4}" class="${s.on ? 'on' : ''}">${esc(s.name)}</text>`;
        }
      }
      svg.innerHTML = out + `<line class="cross" y1="${A}" y2="${H - B}" stroke="var(--ink)" visibility="hidden"/>`;
    };
    svg.onpointermove = e => {
      const { x, W, L, R } = geo, r = svg.getBoundingClientRect(), i = Math.max(1, Math.min(n, Math.round((e.clientX - r.left - L) / (W - L - R) * n)));
      const cross = svg.querySelector('.cross');
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      note.innerHTML = tip(i);
      note.hidden = false;
      const w = note.offsetWidth;
      note.style.left = `${x(i) + 12 + w > W ? x(i) - w - 12 : x(i) + 12}px`;
      note.style.top = '12px';
    };
    svg.onpointerleave = () => { note.hidden = true; svg.querySelector('.cross')?.setAttribute('visibility', 'hidden'); };
    const watch = new ResizeObserver(draw);
    watch.observe(svg);
  }

  function gameRow(g) {
    const order = [0, 1, 2, 3].sort((a, b) => g.rk[a] - g.rk[b]);
    const hit = S.yakuman.some(y => y.g === g.id);
    return `<a class="game" href="#game-${g.id}"><span>${g.tbl}탁 ${g.dg}경기${hit ? '<br><span class="tag">역만</span>' : ''}</span><ol>${
      order.map(i => `<li><span>${esc(player(g.p[i]).ko)} <small class="soft">${esc(team(g.t[i]).short)}</small></span><span class="num">${Paifu.scoreText(g.s[i])}</span>${pt(g.pt[i])}</li>`).join('')}</ol></a>`;
  }

  const byDay = list => {
    const days = Map.groupBy(list, g => g.date);
    return [...days].reverse().map(([d, gs]) => `<h3 class="day">${dateKo(d)}</h3>${gs.map(gameRow).join('')}`).join('');
  };

  function standings() {
    const [a, b] = S.rank, gap = a.total - b.total, sixth = S.rank[CUT - 1], seventh = S.rank[CUT];
    const max = Math.max(...S.rank.map(t => t.total), 0), min = Math.min(...S.rank.map(t => t.total), 0), span = max - min, zero = -min / span * 100;
    const ace = S.people[0], done = a.pts.length;
    main.innerHTML = `
      <div class="band"><div class="wrap lead">
        <div>
          <h1>${esc(a.short)}, <span class="num">${gap.toFixed(1)}포인트</span> 차 선두</h1>
          <p style="margin-top:14px">${dateKo(S.asOf, true)} 경기까지 반영. 팀당 정규 시즌 ${TARGET_GAMES}경기 가운데 ${done}경기를 치렀고, 상위 ${CUT}팀이 세미파이널에 오릅니다.</p>
          <dl class="facts">
            <div><dt>6위와 7위 차이</dt><dd>${(sixth.total - seventh.total).toFixed(1)}<small>${esc(sixth.short)} · ${esc(seventh.short)}</small></dd></div>
            <div><dt>개인 1위</dt><dd>${esc(ace.ko)}<small>${plain(ace.pt)} · ${esc(team(ace.team).short)}</small></dd></div>
            <div><dt>치른 경기</dt><dd>${S.games.length}<small>${S.kyokuTotal.toLocaleString()}국</small></dd></div>
            <div><dt>나온 역만</dt><dd>${S.yakuman.length}회<small><a href="#yakuman">손패 보기</a></small></dd></div>
          </dl>
        </div>
        <ol class="stand" id="stand" style="--zero:${zero}%">${S.rank.map((t, i) => `${i === CUT ? '<li class="cut">세미파이널 진출선</li>' : ''}
          <li><button data-team="${t.id}" aria-pressed="${t.id === ui.focus}"><span class="rk">${i + 1}</span><span>${esc(t.short)}</span><span class="bar"><i class="${t.total < 0 ? 'neg' : ''}" style="left:${t.total < 0 ? zero + t.total / span * 100 : zero}%;width:${Math.abs(t.total) / span * 100}%"></i></span><span class="pt num">${plain(t.total)}</span></button></li>`).join('')}</ol>
      </div></div>
      <div class="wrap">
        <section id="team"></section>
        <section><div class="cols">
          <div><h2>개인 순위 상위 10명</h2><table><tbody>${S.people.slice(0, 10).map(p => `<tr><td>${p.rank}</td><td class="l">${link(p)} <small>${esc(team(p.team).short)}</small></td><td>${pt(p.pt)}</td></tr>`).join('')}</tbody></table><p style="margin-top:14px"><a href="#players">선수 ${S.people.length}명 전체 보기</a></p></div>
          <div><h2>최근 경기</h2>${byDay(S.games.filter(g => g.date === S.asOf))}<p style="margin-top:14px"><a href="#games">전체 경기와 패보</a></p></div>
        </div></section>
      </div>`;
    document.getElementById('stand').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      ui.focus = +b.dataset.team;
      document.querySelectorAll('#stand button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      teamPanel();
    };
    teamPanel();
  }

  function teamPanel() {
    const t = team(ui.focus), box = document.getElementById('team');
    const members = S.people.filter(p => p.team === t.id);
    box.innerHTML = `<div class="cols wide"><div><h2>팀 포인트 흐름</h2><div id="team-chart"></div></div>
      <div><h2>${esc(t.ko)}</h2><p class="soft">${t.rank}위 · 순위 횟수 ${t.ranks.join('-')}</p>
      <table><thead><tr><th>선수</th><th>경기</th><th>포인트</th></tr></thead><tbody>${members.map(p => `<tr><td>${link(p)}</td><td>${p.games}</td><td>${pt(p.pt)}</td></tr>`).join('')}</tbody></table>
      <p class="soft" style="margin-top:12px">순위표에서 팀을 누르면 바뀝니다.</p></div></div>`;
    lineChart(document.getElementById('team-chart'), S.rank.map(x => ({ name: x.short, data: x.pts, on: x === t })), {
      xLabel: '경기', tip: i => `<b>${i}경기 후</b><br>${[...S.rank].filter(x => x.pts[i - 1] != null).sort((x, y) => y.pts[i - 1] - x.pts[i - 1]).map((x, r) => `${x === t ? '<b>' : ''}${r + 1}. ${esc(x.short)} ${plain(x.pts[i - 1])}${x === t ? '</b>' : ''}`).join('<br>')}`,
    });
  }

  const COLS = [
    ['pt', '포인트', p => pt(p.pt)], ['games', '경기', p => p.games], ['ranks', '1-2-3-4위', p => p.ranks.join('-')], ['avgRank', '평균 순위', p => p.avgRank.toFixed(2), 1],
    ['top', '톱률', p => p.top.toFixed(1) + '%'], ['avoid', '4위 회피율', p => p.avoid.toFixed(1) + '%'], ['best', '최고 점수', p => p.best.toLocaleString()],
    ['win', '화료율', p => p.win.toFixed(1) + '%'], ['deal', '방총률', p => p.deal.toFixed(1) + '%', 1], ['riichi', '리치율', p => p.riichi.toFixed(1) + '%'], ['call', '후로율', p => p.call.toFixed(1) + '%'],
    ['winPts', '평균 타점', p => p.winPts.toLocaleString()], ['dealPts', '평균 방총점', p => p.dealPts.toLocaleString(), 1],
  ];
  const sortValue = (p, k) => k === 'ranks' ? p.ranks[0] * 1e4 + p.ranks[1] : p[k];

  function players() {
    const race = (title, key, show, tie) => `<div><h3>${title}</h3><ol>${[...S.people].sort((a, b) => b[key] - a[key] || tie(a, b)).slice(0, 4).map(p => `<li>${link(p)}<span class="num">${show(p)}</span></li>`).join('')}</ol></div>`;
    for (const p of S.people) p.tops = p.ranks[0];
    main.innerHTML = `<div class="wrap"><section><h1>선수 순위</h1><p class="soft" style="margin-top:10px">${dateKo(S.asOf, true)} 경기까지의 정규 시즌 성적입니다.</p>
      <div class="races" style="margin-top:22px">${race('개인 스코어', 'pt', p => plain(p.pt), (a, b) => a.games - b.games)}${race('한 경기 최고 점수', 'best', p => p.best.toLocaleString(), () => 0)}${race('4위 회피율', 'avoid', p => p.avoid.toFixed(1) + '%', (a, b) => b.games - a.games)}${race('최다 톱', 'tops', p => p.tops + '회', (a, b) => a.games - b.games)}</div></section>
      <section><div class="tools"><label>이름 검색<input type="search" id="p-q" placeholder="타로, 鈴木" value="${esc(ui.q)}"></label><label>팀<select id="p-team"><option value="">전체</option>${S.rank.map(t => `<option value="${t.id}">${esc(t.ko)}</option>`).join('')}</select></label></div>
      <div class="scroll"><table id="players-table"><thead><tr><th>순위</th><th>선수</th>${COLS.map(([k, n]) => `<th data-k="${k}"><button>${n}</button></th>`).join('')}</tr></thead><tbody></tbody></table></div>
      <p class="soft" style="margin-top:12px">열 제목을 누르면 정렬됩니다. 평균 타점과 평균 방총점은 본장과 공탁을 뺀 값입니다.</p></section></div>`;
    const sel = document.getElementById('p-team');
    sel.value = ui.team;
    const fill = () => {
      const q = ui.q.trim().toLowerCase();
      const list = S.people.filter(p => (!ui.team || p.team === +ui.team) && (!q || `${p.ko} ${p.ja} ${team(p.team).ko}`.toLowerCase().includes(q)))
        .sort((a, b) => (sortValue(b, ui.sort) - sortValue(a, ui.sort)) * (ui.desc ? 1 : -1));
      document.querySelector('#players-table tbody').innerHTML = list.map(p => `<tr><td>${p.rank}</td><td>${link(p)} <small>${esc(team(p.team).short)}</small></td>${COLS.map(([, , f]) => `<td>${f(p)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="15" class="l">조건에 맞는 선수가 없습니다.</td></tr>`;
      document.querySelectorAll('#players-table th[data-k]').forEach(th => th.dataset.k === ui.sort ? th.setAttribute('aria-sort', ui.desc ? 'descending' : 'ascending') : th.removeAttribute('aria-sort'));
    };
    document.getElementById('p-q').oninput = e => { ui.q = e.target.value; fill(); };
    sel.onchange = e => { ui.team = e.target.value; fill(); };
    document.querySelector('#players-table thead').onclick = e => {
      const k = e.target.closest('th[data-k]')?.dataset.k;
      if (!k) return;
      ui.desc = k === ui.sort ? !ui.desc : !COLS.find(c => c[0] === k)[3];
      ui.sort = k;
      fill();
    };
    fill();
  }

  const STRIPS = [
    ['win', '화료율', '%'], ['deal', '방총률', '%', 1], ['riichi', '리치율', '%', 0], ['call', '후로율', '%', 0], ['winPts', '평균 타점', ''], ['dealPts', '평균 방총점', '', 1],
    ['tsumo', '쯔모 비율', '%'], ['riichiWin', '리치 화료율', '%'], ['riichiDeal', '리치 후 방총률', '%', 1], ['tenpai', '유국 텐파이율', '%', 0], ['renchan', '연장률', '%'], ['hitTsumo', '피쯔모율', '%', 1],
  ];

  function playerPage(id) {
    const p = player(id);
    if (!p) return notFound();
    const show = (v, u) => u ? v.toFixed(1) + u : Math.round(v).toLocaleString();
    const strips = STRIPS.map(([k, name, u, low]) => {
      const all = S.people.map(x => x[k]), lo = Math.min(...all), hi = Math.max(...all), x = v => 2 + 96 * (v - lo) / (hi - lo);
      const place = 1 + all.filter(v => low ? v < p[k] : v > p[k]).length;
      return `<div class="strip"><span>${name}</span><svg role="img" aria-label="${name} ${show(p[k], u)}, 리그 평균 ${show(S.avg[k], u)}"><title>최저 ${show(lo, u)} · 리그 평균 ${show(S.avg[k], u)} · 최고 ${show(hi, u)}</title>
        <line x1="2%" x2="98%" y1="13" y2="13" stroke="var(--line)"/>${S.people.map(q => q === p ? '' : `<circle cx="${x(q[k])}%" cy="13" r="3" fill="var(--mark)"/>`).join('')}
        <line x1="${x(S.avg[k])}%" x2="${x(S.avg[k])}%" y1="2" y2="24" stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="4 3"/><circle cx="${x(p[k])}%" cy="13" r="6" fill="var(--red)" stroke="var(--bg)" stroke-width="2"/></svg>
        <b class="num">${show(p[k], u)}</b><span class="soft num">${low === 0 ? '' : `${place}위`}</span></div>`;
    }).join('');
    const yk = Object.entries(p.yaku), most = yk[0]?.[1] ?? 1;
    main.innerHTML = `<div class="band"><div class="wrap"><div class="who">${Photo.html(p)}<div><h1>${esc(p.ko)}</h1><p class="soft">${esc(p.ja)} · ${esc(team(p.team).ko)}</p>${Photo.team(p) ? `<p class="credit soft">사진: <a href="${Photo.team(p)}">M리그 공식 사이트</a></p>` : ''}</div></div>
        <dl class="facts" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))"><div><dt>개인 순위</dt><dd>${p.rank}위</dd></div><div><dt>포인트</dt><dd>${plain(p.pt)}</dd></div><div><dt>경기</dt><dd>${p.games}</dd></div><div><dt>1-2-3-4위</dt><dd>${p.ranks.join('-')}</dd></div><div><dt>평균 순위</dt><dd>${p.avgRank.toFixed(2)}</dd></div><div><dt>최고 점수</dt><dd>${p.best.toLocaleString()}</dd></div></dl></div></div>
      <div class="wrap"><section><div class="cols"><div><h2>포인트 흐름</h2><div id="p-chart"></div></div>
        <div><h2>화료한 역</h2><p class="soft">화료 ${p.wins}회, 도라 제외</p>${yk.slice(0, 9).map(([n, c]) => `<div class="strip" style="grid-template-columns:6.5em minmax(0,1fr) 3em"><span>${esc(Paifu.yaku(n))}</span><span style="height:14px;background:var(--bar);border-radius:0 4px 4px 0;width:${100 * c / most}%"></span><span class="num">${c}</span></div>`).join('')}${yk.length > 9 ? `<p class="soft" style="margin-top:10px">그 외 ${yk.slice(9).map(([n, c]) => `${esc(Paifu.yaku(n))} ${c}`).join(', ')}</p>` : ''}</div></div></section>
      <section><h2>리그 안에서의 위치</h2><p class="soft">붉은 점이 이 선수, 회색 점이 나머지 ${S.people.length - 1}명, 점선이 리그 평균입니다. 방총처럼 낮을수록 좋은 지표는 낮은 순으로 순위를 매겼습니다.</p>${strips}</section>
      <section><h2>출전 경기</h2><p class="soft">날짜를 누르면 패보가 열립니다.</p><div class="scroll"><table><thead><tr><th>날짜</th><th>순위</th><th>점수</th><th>포인트</th><th>누적</th><th class="l">상대</th></tr></thead><tbody>${[...p.log].reverse().map(({ g, i, sum }) => `<tr><td><a href="#game-${g.id}">${dateKo(g.date)}</a></td><td>${g.rk[i]}위</td><td>${Paifu.scoreText(g.s[i])}</td><td>${pt(g.pt[i])}</td><td>${pt(sum)}</td><td class="l">${g.p.filter(x => x !== id).map(x => esc(player(x).ko)).join(', ')}</td></tr>`).join('')}</tbody></table></div></section></div>`;
    lineChart(document.getElementById('p-chart'), [{ name: p.ko, data: p.log.map(x => x.sum), on: true }], {
      short: true, xLabel: '경기', tip: i => { const { g, i: s, sum } = p.log[i - 1]; return `<b>${i}번째 경기 · ${dateKo(g.date)}</b><br>${g.rk[s]}위 ${plain(g.pt[s])}<br>누적 ${plain(sum)}`; },
    });
  }

  function gamesPage() {
    main.innerHTML = `<div class="wrap"><section><h1>경기·패보</h1><p class="soft" style="margin:10px 0 20px">경기를 누르면 패보를 한 수씩 볼 수 있습니다.</p>
      <div class="tools"><label>월<select id="g-month"><option value="">전체</option>${[...S.months].reverse().map(m => `<option value="${m}">${+m.slice(0, 4)}년 ${+m.slice(5)}월</option>`).join('')}</select></label>
      <label>팀<select id="g-team"><option value="">전체</option>${S.rank.map(t => `<option value="${t.id}">${esc(t.ko)}</option>`).join('')}</select></label>
      <label>선수<select id="g-player"><option value="">전체</option>${[...S.people].sort((a, b) => a.ko.localeCompare(b.ko, 'ko')).map(p => `<option value="${p.id}">${esc(p.ko)}</option>`).join('')}</select></label></div>
      <p id="g-count" class="soft" role="status"></p><div class="games" id="g-list"></div></section></div>`;
    const fill = () => {
      const list = S.games.filter(g => (!ui.month || g.date.startsWith(ui.month)) && (!ui.gteam || g.t.includes(+ui.gteam)) && (!ui.gplayer || g.p.includes(+ui.gplayer)));
      document.getElementById('g-count').textContent = `${list.length}경기`;
      document.getElementById('g-list').innerHTML = byDay(list);
    };
    for (const [id, key] of [['g-month', 'month'], ['g-team', 'gteam'], ['g-player', 'gplayer']]) {
      const el = document.getElementById(id);
      el.value = ui[key];
      el.onchange = () => { ui[key] = el.value; fill(); };
    }
    fill();
  }

  function yakumanPage() {
    main.innerHTML = `<div class="band"><div class="wrap"><h1>이번 시즌 역만 ${S.yakuman.length}회</h1><p class="soft" style="margin-top:12px">${S.kyokuTotal.toLocaleString()}국에서 나왔습니다. ${dateKo(S.asOf, true)} 경기까지.</p></div></div>
      <div class="wrap">${[...S.yakuman].reverse().map(y => {
        const g = S.games.find(x => x.id === y.g), p = player(y.p), seat = g.p.indexOf(y.p);
        return `<section class="ykm"><article><h3>${y.y.map(n => esc(Paifu.yaku(n))).join(' · ')}</h3>
          <p>${link(p)} <span class="soft">${esc(team(p.team).ko)}</span><br>${dateKo(y.date)} ${g.tbl}탁 ${g.dg}경기 ${Paifu.kyokuName(y)} · ${y.from ? `${link(player(y.from))}에게 론` : '쯔모'} ${y.pts.toLocaleString()}점</p>
          ${Tiles.winning(y, seat)}<p><a class="btn main" href="#game-${y.g}-${y.k + 1}-0">이 국 패보 보기</a></p></article></section>`;
      }).join('')}</div>`;
  }

  const notFound = () => { main.innerHTML = '<div class="wrap"><section><h1>찾는 기록이 없습니다</h1><p><a href="#standings">순위로 돌아가기</a></p></section></div>'; };

  async function gamePage(id, k, step, seat) {
    main.innerHTML = '<div class="wrap"><section><h1>패보</h1><p class="soft" id="g-load" role="status">불러오는 중입니다.</p></section></div>';
    const token = route.token;
    try {
      const got = await loadGame(id, n => { const el = document.getElementById('g-load'); if (el) el.textContent = `불러오는 중입니다. ${(n / 1e6).toFixed(1)}MB`; });
      if (token !== route.token) return;
      if (!got?.game) return notFound();
      const people = got.info.p.map(player);
      Viewer.open(main, got.game, got.info, people, { k, step, seat: seat ?? got.info.rk.indexOf(1) });
    } catch (e) {
      if (token === route.token) main.innerHTML = `<div class="wrap"><section><h1>패보를 불러오지 못했습니다</h1><p>연결을 확인하고 다시 시도하세요.</p><button class="btn main" id="retry">다시 시도</button></section></div>`;
      document.getElementById('retry')?.addEventListener('click', route);
    }
  }

  function route() {
    route.token = {};
    Viewer.close();
    const [view, ...rest] = (location.hash.slice(1) || 'standings').split('-'), [a, b, c] = rest.map(Number);
    const tab = { player: 'players', game: 'games' }[view] ?? view;
    document.querySelectorAll('nav a').forEach(el => el.hash === `#${tab}` ? el.setAttribute('aria-current', 'page') : el.removeAttribute('aria-current'));
    if (view === 'players') players();
    else if (view === 'player') playerPage(a);
    else if (view === 'games') gamesPage();
    else if (view === 'yakuman') yakumanPage();
    else if (view === 'game') {
      const y = S.yakuman.find(x => x.g === a && x.k === b - 1), info = S.games.find(g => g.id === a);
      gamePage(a, b ? b - 1 : 0, c || 0, saved?.game === a ? saved.seat : y ? info.p.indexOf(y.p) : undefined);
      saved = null;
    } else standings();
    scrollTo(0, 0);
  }

  let saved = null;
  async function start(data) {
    try {
      S = await get('data/season.json');
    } catch {
      document.getElementById('loading').textContent = '기록을 불러오지 못했습니다. 페이지를 새로 고쳐 주세요.';
      return;
    }
    prepare();
    if (data?.ui) Object.assign(ui, data.ui);
    saved = data?.viewer ?? null;
    document.getElementById('source').innerHTML = `데이터: <a href="https://github.com/konoui/m-league-game-db">konoui/m-league-game-db</a> (${esc(S.tag)}), ${dateKo(S.asOf, true)} 경기까지`;
    addEventListener('hashchange', route);
    route();
  }

  addEventListener('claude:export', e => {
    if (!document.getElementById('g-list')) return;
    e.detail.setRows('#g-list', S.games.map(g => ({ 날짜: g.date, 경기: `${g.tbl}탁 ${g.dg}경기`, ...Object.fromEntries([0, 1, 2, 3].sort((x, y) => g.rk[x] - g.rk[y]).map((i, r) => [`${r + 1}번째`, `${player(g.p[i]).ko} ${g.s[i]} (${plain(g.pt[i])})`])), 패보: `#game-${g.id}` })));
  });

  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ ui, viewer: Viewer.state() }));
  hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
}
