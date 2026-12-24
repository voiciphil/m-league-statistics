const Tiles = (() => {
  const tile = (t, cls = '') => `<img class="t ${cls}" src="tiles/${t}.svg" alt="${t === 'back' ? '엎은 패' : Paifu.tileName(t)}" draggable="false">`;
  const side = (t, cls = '') => `<span class="side">${tile(t, cls)}</span>`;
  function meld(m, owner) {
    if (m.type === 'ankan') return `<span class="meld">${tile('back')}${tile(m.used[1])}${tile(m.used[3])}${tile('back')}</span>`;
    const parts = m.used.map(t => tile(t));
    const turned = m.type === 'kakan' ? `<span class="side two">${tile(m.tile)}${tile(m.added)}</span>` : side(m.tile);
    parts.splice({ 3: 0, 2: 1, 1: parts.length }[(m.from - owner + 4) % 4], 0, turned);
    return `<span class="meld">${parts.join('')}</span>`;
  }
  const KIND = { a: 'ankan', c: 'chi', p: 'pon', m: 'daiminkan', k: 'kakan' };
  const fromResult = m => ({ type: KIND[m.t], from: m.f, tile: m.c, used: m.u, added: m.k });
  const winning = (r, owner) => `<div class="hand">${r.hand.map(t => tile(t)).join('')}<span class="gap"></span>${tile(r.tile)}${
    r.melds.map(m => `<span class="gap"></span>${meld(fromResult(m), owner)}`).join('')}</div>`;
  return { tile, side, meld, winning };
})();

const Viewer = (() => {
  const { WIND, kyokuName, tileName, yaku } = Paifu;
  const { tile, side, meld } = Tiles;
  const REL = ['', '하가', '대면', '상가'];
  const LIMIT = { 満貫: '만관', 跳満: '하네만', 倍満: '배만', 三倍満: '삼배만', 役満: '역만' };
  const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n).toLocaleString();
  let cur = null, timer = null;

  function describe(e, name) {
    if (!e) return '배패';
    const who = e.actor != null ? `${name(e.actor)} ` : '';
    switch (e.type) {
      case 'dora': return `새 도라 표시패 ${tileName(e.tile)}`;
      case 'draw': return `${who}쯔모`;
      case 'reach': return `${who}리치 선언`;
      case 'accept': return `${who}리치 성립`;
      case 'discard': return `${who}${tileName(e.tile)} 타패${e.giri ? '(쯔모기리)' : ''}`;
      case 'ankan': return `${who}${tileName(e.used[0])} 안깡`;
      case 'kakan': return `${who}${tileName(e.tile)} 가깡`;
      default: return `${who}${tileName(e.tile)} ${{ chi: '치', pon: '퐁', daiminkan: '대명깡' }[e.type]} (${name(e.from)}에게서)`;
    }
  }

  function outcome(k, name) {
    const r = k.r;
    if (r.t === 'ryu') return `유국 · ${r.tp.some(Boolean) ? `텐파이 ${r.tp.flatMap((x, i) => x ? [name(i)] : []).join(', ')}` : '전원 노텐'}`;
    return r.t === 'tsumo' ? `${name(r.a)} 쯔모 ${r.pts.toLocaleString()}` : `${name(r.a)} 론 ${r.pts.toLocaleString()} ← ${name(r.f)}`;
  }

  function points(r) {
    if (r.ym) return '역만';
    const limit = Object.entries(LIMIT).findLast(([ja]) => r.desc.includes(ja))?.[1];
    return `${r.fu}부 ${r.han}판${limit ? ` ${limit}` : ''}`;
  }

  function open(root, game, info, people, at) {
    stop();
    const full = i => esc(people[i].ko), short = i => esc(people[i].ko.split(' ')[0]);
    const state = { k: Math.min(at.k ?? 0, game.ks.length - 1), step: 0, seat: at.seat ?? 0, open: true, mode: store('miai-mode') ?? 'first' };
    const max = () => Paifu.events(game.ks[state.k]).length;
    state.step = Math.min(at.step ?? 0, max());
    cur = { root, game, info, state, max };
    const lifts = game.ks.filter(Paifu.lift).length;
    const gaps = game.ks.filter(Paifu.missingDraw);
    const late = people.map((_, seat) => game.ks.filter(k => !gaps.includes(k) && Paifu.lateRiichi(k, seat)));

    root.innerHTML = `
      <div class="wrap">
        <section>
          <p><a href="#games">경기 목록</a></p>
          <h1>${dateKo(info.date)} ${info.tbl}탁 ${info.dg}경기</h1>
          <p class="soft">${{ regular: '정규 시즌', semifinal: '세미파이널', final: '파이널' }[info.stage] ?? ''} 제${info.no}경기 · 패보 ${game.ks.length}국</p>
          <div class="view">
            <div>
              <div class="seats" id="v-seats" role="group" aria-label="시점 선수"></div>
              <div class="table" id="v-table"><div class="mid" id="v-mid"></div>${[0, 1, 2, 3].map(r =>
                `<div class="seat" id="v-seat${r}" style="transform:rotate(${-90 * r}deg)"><div class="river"></div><div class="score"></div><div class="sticks"></div><div class="hand own"></div><div class="melds"></div></div>`).join('')}</div>
              <div class="under" id="v-under"></div>
              <p class="now" id="v-now" aria-live="polite"></p>
              <input type="range" id="v-range" min="0" aria-label="진행 위치">
              <div class="play">
                <button class="btn" data-go="first">처음</button><button class="btn" data-go="mine-">이전 선택</button>
                <button class="btn" data-go="-1">이전</button><button class="btn main" data-go="play" id="v-play">재생</button>
                <button class="btn" data-go="1">다음</button><button class="btn" data-go="mine+">다음 선택</button>
                <button class="btn" data-go="last">결과</button><button class="btn" data-go="open" id="v-open"></button>
              </div>
            </div>
            <div>
              <h3>국별 결과</h3>
              <div class="scroll"><table class="kyoku"><thead><tr><th>국</th><th class="l">결과</th>${people.map((_, i) => `<th>${short(i)}</th>`).join('')}</tr></thead>
              <tbody id="v-kyoku">${game.ks.map((k, i) => `<tr data-k="${i}"><td><button data-k="${i}">${kyokuName(k)}</button></td><td class="l">${outcome(k, short)}${k.r.ym ? ' <span class="tag">역만</span>' : ''}</td>${
                k.e.map((s, j) => `<td class="${s < 0 ? 'minus' : ''}">${Paifu.scoreText(s)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
              <div id="v-result"></div>
            </div>
          </div>
        </section>
        <section id="ai">
          <h2>AI로 이 패보 분석하기</h2>
          <p>탁자 위에서 고른 선수의 선택을 검토합니다. 분석은 각 서비스의 사이트에서 이뤄지고, 이 페이지는 국면과 패보를 그 형식에 맞춰 넘겨줍니다.</p>${lifts ? `
          <p>이 경기의 ${game.ks.length}국 중 ${lifts}국은 1,000점 미만으로 시작한 선수가 있어 AI가 오류를 낼 수 있습니다. 그래서 가장 낮은 선수가 1,000점이 되도록 네 명 모두에게 같은 점수를 더해 넘깁니다. 순위와 점수 차는 그대로이고, 분석 화면에는 더한 점수가 나옵니다. <b id="v-lift"></b></p>` : ''}
          <div class="ai">
            <div>
              <h3>Miai</h3>
              <p id="v-miai-what"></p>
              <div class="row">
                <label class="soft">평가 방식<br><select id="v-mode"><option value="first">1위 추구</option><option value="balanced">균형</option><option value="avoid_fourth">4위 회피</option></select></label>
                <a class="btn main" id="v-miai" target="_blank" rel="noopener">이 국면을 Miai로 열기</a>
              </div>
              <p>열린 화면에서 <b>Analyse(検討)</b>를 누르면 몇 초 안에 추천 수와 확률이 나옵니다.</p>
              <p class="soft">M리그 순위점(+50/+10/−10/−30)은 1위 비중이 커서 ‘1위 추구’가 가장 가깝습니다.</p>
              <p>반장 전체를 보려면 패보를 복사해 <a href="https://riichi.miai.moe/" target="_blank" rel="noopener">riichi.miai.moe</a>에 붙여넣고 <b class="v-who"></b> 자리를 고르세요.</p>
              <button class="btn" data-copy="miai">Miai용 패보 복사</button>
            </div>
            <div>
              <h3>Mortal</h3>
              <ol>
                <li>패보 JSON을 복사하고 <a href="https://mjai.ekyu.moe/ko.html" target="_blank" rel="noopener">mjai.ekyu.moe</a>를 엽니다.</li>
                <li>게임 로그 입력에서 <b>커스텀(tenhou.net/6 JSON)</b>을 고르고 붙여넣습니다.</li>
                <li>타겟 플레이어로 <b id="v-pid"></b> 번(<span class="v-who"></span>)을 고릅니다.</li>
                <li>현재 국만 보려면 고급 옵션의 ‘특정 국 지정’에 <code id="v-filter"></code>을 넣습니다.</li>
                <li>사람 확인을 마치고 제출하면 보통 10초 안에 결과가 나옵니다.</li>
              </ol>
              <p id="v-skip" hidden></p>
              <div class="row"><button class="btn main" data-copy="mortal">패보 JSON 복사</button><a class="btn" href="https://mjai.ekyu.moe/ko.html" target="_blank" rel="noopener">Mortal 열기</a></div>
              <p class="soft">Mortal은 천봉 규칙으로 학습해 M리그 순위점은 반영하지 않습니다.</p>
            </div>
          </div>
          <p id="v-copied" role="status"></p>
        </section>
      </div>`;

    const $ = s => root.querySelector(s);
    $('#v-mode').value = state.mode;
    $('#v-mode').onchange = e => { state.mode = e.target.value; store('miai-mode', state.mode); draw(); };
    $('#v-range').oninput = e => { stop(); state.step = +e.target.value; draw(); };
    $('#v-kyoku').onclick = e => { const row = e.target.closest('[data-k]'); if (row) goKyoku(+row.dataset.k); };
    root.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.seat) { state.seat = +b.dataset.seat; draw(); }
      if (b.dataset.go) go(b.dataset.go);
      if (b.dataset.copy) copy(b);
    };

    function goKyoku(k, step = 0) { stop(); state.k = k; state.step = step; draw(); }

    function mine(dir) {
      const k = game.ks[state.k];
      for (let i = state.step + dir; i > 0 && i <= max(); i += dir) if (Paifu.decision(k, state.seat, i) === i) return i;
      return dir > 0 ? max() : 0;
    }

    function go(what) {
      if (what === 'play') return timer ? stop() : start();
      stop();
      if (what === 'open') state.open = !state.open;
      else if (what === 'first') state.step = 0;
      else if (what === 'last') state.step = max();
      else if (what === 'mine+') state.step = mine(1);
      else if (what === 'mine-') state.step = mine(-1);
      else if (what === '1' && state.step === max() && state.k < game.ks.length - 1) return goKyoku(state.k + 1);
      else if (what === '-1' && state.step === 0 && state.k > 0) { state.k--; state.step = max(); }
      else state.step = Math.max(0, Math.min(max(), state.step + +what));
      draw();
    }
    cur.go = go;
    cur.goKyoku = d => { const k = state.k + d; if (game.ks[k]) goKyoku(k); };

    function start() {
      if (state.step === max()) state.step = 0;
      timer = setInterval(() => { state.step++; if (state.step >= max()) stop(); draw(); }, 700);
      $('#v-play').textContent = '멈춤';
      draw();
    }

    async function copy(button) {
      const miai = button.dataset.copy === 'miai', skip = miai ? [] : [...gaps, ...late[state.seat]], text = Paifu.tenhou(game, info, skip), say = $('#v-copied');
      try {
        await navigator.clipboard.writeText(text);
        say.textContent = `${miai ? 'Miai' : 'Mortal'}용 패보 ${game.ks.length - skip.length}국을 복사했습니다.`;
      } catch {
        say.innerHTML = '브라우저가 복사를 막았습니다. 아래 내용을 직접 복사하세요.<div class="ai"><textarea id="v-json" readonly aria-label="패보 JSON"></textarea></div>';
        $('#v-json').value = text;
        $('#v-json').select();
      }
      button.focus();
    }

    const cache = new Map();
    const put = (el, html) => { if (cache.get(el) !== html) { cache.set(el, html); el.innerHTML = html; } };

    function draw() {
      const k = game.ks[state.k], st = Paifu.replay(k, state.step), end = state.step === max(), oya = k.n % 4;
      const last = st.last;
      put($('#v-seats'), people.map((p, i) => `<button data-seat="${i}" aria-pressed="${i === state.seat}"><b>${full(i)}</b>${WIND[(i - oya + 4) % 4]}가 · ${esc(team(info.t[i]).short)}</button>`).join(''));
      const status = `<span>남은 패 ${st.wall} · 공탁 ${st.pot}</span><div class="doras">${st.dora.map(t => tile(t)).join('')}</div>`;
      put($('#v-mid'), `<strong>${kyokuName(k)}</strong>${status}`);
      put($('#v-under'), `<span>도라 표시패</span>${status}`);
      for (let r = 0; r < 4; r++) {
        const s = (state.seat + r) % 4, box = $(`#v-seat${r}`), show = state.open || s === state.seat || (end && (k.r.a === s || k.r.tp?.[s]));
        const rows = [];
        st.rivers[s].forEach((c, i) => {
          const row = Math.min(3, Math.floor(i / 6));
          const cls = [c.called && 'dim', c.giri && 'giri', last?.type === 'discard' && last.actor === s && i === st.rivers[s].length - 1 && 'last'].filter(Boolean).join(' ');
          (rows[row] ??= []).push((c.side ? side : tile)(c.tile, cls));
        });
        put(box.children[0], rows.map(x => `<div>${x.join('')}</div>`).join(''));
        const score = end ? k.e[s] : st.score[s];
        put(box.children[1], `${WIND[(s - oya + 4) % 4]} ${Paifu.scoreText(score)}`);
        box.children[1].classList.toggle('turn', last?.actor === s);
        put(box.children[2], st.riichi[s] ? '<div class="stick"></div>' : '');
        const hand = [...st.hands[s]], drawn = st.drawn[s];
        if (drawn) hand.splice(hand.lastIndexOf(drawn), 1);
        const face = t => tile(show ? t : 'back');
        put(box.children[3], Paifu.sortTiles(hand).map(face).join('') + (drawn ? `<span class="gap"></span>${face(drawn)}` : ''));
        put(box.children[4], st.melds[s].map(m => meld(m, s)).join(''));
      }
      $('#v-now').textContent = end ? `${kyokuName(k)} 종료: ${outcome(k, short)}` : `${state.step}/${max()} ${describe(last, i => people[i].ko.split(' ')[0])}`;
      $('#v-range').max = max();
      $('#v-range').value = state.step;
      $('#v-open').textContent = state.open ? '다른 손패 가리기' : '모든 손패 보기';
      root.querySelectorAll('#v-kyoku tr').forEach((tr, i) => i === state.k ? tr.setAttribute('aria-current', 'true') : tr.removeAttribute('aria-current'));
      put($('#v-result'), end ? resultCard(k) : '');
      drawAi(k);
      history.replaceState(history.state, '', `#game-${info.id}-${state.k + 1}-${state.step}`);
    }

    function resultCard(k) {
      const r = k.r, change = people.map((_, i) => `<li>${short(i)} <span class="num ${k.e[i] < k.s[i] ? 'minus' : ''}">${signed(k.e[i] - k.s[i])}</span></li>`).join('');
      if (r.t === 'ryu') return `<div class="result"><h3>${outcome(k, short)}</h3><ul>${change}</ul></div>`;
      return `<div class="result"><h3>${outcome(k, short)}</h3>${Tiles.winning(r, r.a)}
        <p>${points(r)}${k.h ? ` · 본장 +${r.hon}` : ''}${r.kyo ? ` · 공탁 +${r.kyo.toLocaleString()}` : ''}${r.ura.length ? ` · 뒷도라 표시패 ${r.ura.map(tileName).join(' ')}` : ''}</p>
        <ul>${r.y.map(([n, h]) => `<li>${esc(yaku(n))}${r.ym ? '' : ` <span class="soft">${h}판</span>`}</li>`).join('')}</ul><hr><ul>${change}</ul></div>`;
    }

    let linkRun = 0;
    async function drawAi(k) {
      const run = ++linkRun, seat = state.seat, who = people[seat].ko, link = $('#v-miai');
      root.querySelectorAll('.v-who').forEach(el => { el.textContent = who; });
      $('#v-pid').textContent = seat;
      $('#v-filter').textContent = `${k.n < 4 ? 'E' : 'S'}${k.n % 4 + 1}${k.h ? `.${k.h}` : ''}`;
      const skips = [
        [gaps, '원본 기록에 쯔모가 빠져 있어 Mortal이 읽지 못합니다.'],
        [late[seat], '남은 패가 4장 미만일 때 이 선수가 리치한 국인데, 천봉 규칙을 따르는 Mortal은 이런 리치가 있으면 분석을 멈춥니다.'],
      ].filter(([ks]) => ks.length);
      $('#v-skip').hidden = !skips.length;
      $('#v-skip').textContent = skips.map(([ks, why]) => `${ks.map(kyokuName).join(', ')}은 빼고 복사합니다. ${why}`).join(' ');
      if (lifts) $('#v-lift').textContent = `지금 보는 ${kyokuName(k)}은 ${Paifu.lift(k) ? `${Paifu.lift(k).toLocaleString()}점씩 더합니다.` : '원래 점수를 그대로 넘깁니다.'}`;
      const at = Paifu.decision(k, seat, state.step);
      link.setAttribute('aria-disabled', String(at === null));
      if (at === null) {
        link.removeAttribute('href');
        $('#v-miai-what').textContent = `${who}의 첫 선택 전입니다. ‘다음 선택’을 눌러 국면을 고르세요.`;
        return;
      }
      const did = Paifu.choiceAfter(k, seat, at), turn = Paifu.replay(k, at).turns[seat] + 1;
      $('#v-miai-what').textContent = `${kyokuName(k)} ${turn}순째, ${who}의 선택${did ? ` (실제: ${did})` : ''}`;
      const url = await Paifu.miaiLink(k, seat, at, state.mode);
      if (run === linkRun) link.href = url;
    }

    draw();
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    const b = document.getElementById('v-play');
    if (b) b.textContent = '재생';
  }

  function close() { stop(); cur?.root && (cur.root.onclick = null); cur = null; }

  addEventListener('keydown', e => {
    if (!cur || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight') cur.go('1');
    else if (e.key === 'ArrowLeft') cur.go('-1');
    else return;
    e.preventDefault();
  });

  return { open, close, outcome, state: () => cur && { game: cur.info.id, k: cur.state.k, step: cur.state.step, seat: cur.state.seat } };
})();
