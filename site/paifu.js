const Paifu = (() => {
  const WIND = ['동', '남', '서', '북'];
  const HONOR = ['', '동', '남', '서', '북', '백', '발', '중'];
  const SUIT = { m: '만', p: '통', s: '삭' };
  const YAKU = {
    立直: '리치', ダブル立直: '더블리치', 門前清自摸和: '멘젠쯔모', 平和: '핑후', 断么九: '탕야오', 一盃口: '이페코', 自風: '자풍', 場風: '장풍',
    白: '백', 發: '발', 中: '중', 一発: '일발', 嶺上開花: '영상개화', 搶槓: '창깡', 海底摸月: '해저로월', 河底撈魚: '하저로어',
    ドラ: '도라', 赤ドラ: '적도라', 裏ドラ: '뒷도라', 七対子: '치또이츠', 三色同順: '삼색동순', 対々和: '또이또이', 三暗刻: '산안커', 三槓子: '산깡쯔',
    三色同刻: '삼색동각', 小三元: '소삼원', 混老頭: '혼노두', 混全帯么九: '찬타', 一気通貫: '일기통관', 混一色: '혼일색', 純全帯么九: '준찬타',
    二盃口: '량페코', 清一色: '청일색', 国士無双: '국사무쌍', 九蓮宝燈: '구련보등', 四暗刻: '스안커', 大三元: '대삼원', 字一色: '자일색',
    清老頭: '청노두', 四槓子: '스깡쯔', 小四喜: '소사희', 大四喜: '대사희', 緑一色: '녹일색', 天和: '천화', 地和: '지화',
  };
  const yaku = n => YAKU[n] ?? n;
  const tileName = t => t[1] === 'z' ? HONOR[t[0]] : t[0] === '0' ? `적5${SUIT[t[1]]}` : t[0] + SUIT[t[1]];
  const key = t => 'mpsz'.indexOf(t[1]) * 100 + (t[0] === '0' ? 51 : t[0] * 10);
  const sortTiles = a => [...a].sort((x, y) => key(x) - key(y));
  const pairs = s => s.match(/../g) ?? [];
  const kyokuName = k => `${WIND[k.n >> 2]}${k.n % 4 + 1}국${k.h ? ` ${k.h}본장` : ''}`;
  const same = (a, b) => a[1] === b[1] && (a[0] === '0' ? '5' : a[0]) === (b[0] === '0' ? '5' : b[0]);

  function parse(token) {
    if (token[0] === '*') return { type: 'dora', tile: token.slice(1) };
    const actor = +token[0], op = token[1], rest = token.slice(2);
    if (op === '+') return { type: 'draw', actor, tile: rest };
    if (op === '-' || op === '~') return { type: 'discard', actor, tile: rest, giri: op === '~' };
    if (op === '!') return { type: 'reach', actor };
    if (op === '$') return { type: 'accept', actor };
    if (op === 'a') return { type: 'ankan', actor, used: pairs(rest) };
    if (op === 'k') return { type: 'kakan', actor, from: +rest[0], tile: rest.slice(1, 3), called: rest.slice(3, 5), used: pairs(rest.slice(5)) };
    return { type: { c: 'chi', p: 'pon', m: 'daiminkan' }[op], actor, from: +rest[0], tile: rest.slice(1, 3), used: pairs(rest.slice(3)) };
  }
  const events = k => k._ev ??= k.ev.split(' ').map(parse);

  function replay(k, steps) {
    const st = {
      hands: k.hp.map(pairs), drawn: [null, null, null, null], rivers: [[], [], [], []], melds: [[], [], [], []],
      riichi: [false, false, false, false], score: [...k.s], dora: [k.dora], pot: k.k, wall: 70, last: null, turns: [0, 0, 0, 0],
    };
    const tilt = [false, false, false, false];
    const drop = (a, t) => { const h = st.hands[a]; h.splice(h.indexOf(t), 1); };
    for (const e of events(k).slice(0, steps)) {
      const a = e.actor;
      st.last = e;
      if (e.type === 'dora') st.dora.push(e.tile);
      else if (e.type === 'draw') { st.hands[a].push(e.tile); st.drawn[a] = e.tile; st.wall--; }
      else if (e.type === 'reach') tilt[a] = true;
      else if (e.type === 'accept') { st.riichi[a] = true; st.score[a] -= 1000; st.pot++; }
      else if (e.type === 'discard') {
        drop(a, e.tile); st.drawn[a] = null; st.turns[a]++;
        st.rivers[a].push({ tile: e.tile, giri: e.giri, side: tilt[a] });
        tilt[a] = false;
      } else if (e.type === 'ankan') { e.used.forEach(t => drop(a, t)); st.drawn[a] = null; st.melds[a].push({ type: 'ankan', used: e.used }); }
      else if (e.type === 'kakan') {
        drop(a, e.tile); st.drawn[a] = null;
        Object.assign(st.melds[a].find(m => m.type === 'pon' && same(m.tile, e.tile)), { type: 'kakan', added: e.tile });
      } else {
        e.used.forEach(t => drop(a, t));
        const cut = st.rivers[e.from].at(-1);
        cut.called = true;
        if (cut.side) tilt[e.from] = true;
        st.melds[a].push({ type: e.type, from: e.from, tile: e.tile, used: e.used });
      }
    }
    return st;
  }

  function canCall(st, seat, e) {
    const h = st.hands[seat];
    if (h.filter(t => same(t, e.tile)).length >= 2) return true;
    if ((e.actor + 1) % 4 !== seat || e.tile[1] === 'z') return false;
    const n = +e.tile[0] || 5, has = d => h.some(t => t[1] === e.tile[1] && (+t[0] || 5) === n + d);
    return (has(-2) && has(-1)) || (has(-1) && has(1)) || (has(1) && has(2));
  }

  /** seat이 steps 시점 이전에 마지막으로 선택권을 가졌던 지점. 없으면 null */
  function decision(k, seat, steps) {
    const ev = events(k);
    const accepted = ev.findIndex(e => e.type === 'accept' && e.actor === seat);
    for (let i = Math.min(steps, ev.length); i > 0; i--) {
      const e = ev[i - 1];
      if (accepted >= 0 && i > accepted) continue;
      if (e.actor === seat && ['draw', 'chi', 'pon'].includes(e.type)) return i;
      if (i === steps && e.type === 'discard' && e.actor !== seat && canCall(replay(k, i), seat, e)) return i;
    }
    return null;
  }

  function choiceAfter(k, seat, at) {
    const ev = events(k), next = ev[at];
    if (ev[at - 1].actor !== seat) {
      if (next?.actor === seat && ['chi', 'pon', 'daiminkan'].includes(next.type)) return { chi: '치', pon: '퐁', daiminkan: '깡' }[next.type];
      return !next && k.r.t === 'ron' && k.r.a === seat ? '론' : '울지 않음';
    }
    if (!next) return k.r.t === 'tsumo' && k.r.a === seat ? '쯔모' : null;
    if (next.type === 'reach') return `${tileName(ev[at + 1].tile)} 버리며 리치`;
    if (next.type === 'discard') return `${tileName(next.tile)} 버림`;
    return '깡';
  }

  /**
   * AI에 넘길 때 네 명 모두에게 더할 점수. Miai는 마이너스 점수로 시작하는 국을, Mortal은 1,000점 미만에서 한 리치를
   * 받지 않으므로 가장 낮은 선수를 1,000점에 맞춘다. 모두에게 똑같이 더해 순위와 점수 차는 그대로 둔다.
   */
  const lift = k => Math.max(0, 1000 - Math.min(...k.s));
  const lifted = k => k.s.map(s => s + lift(k));

  /** M리그와 달리 천봉에서는 남은 패가 4장 미만이면 리치할 수 없어, 이런 리치를 한 선수를 Mortal로 분석하면 반장 전체가 오류로 멈춘다. */
  const lateRiichi = (k, seat) => events(k).some((e, i) => e.type === 'reach' && e.actor === seat && replay(k, i).wall < 4);

  /** 쯔모나 울기 없이 버린 기록이 있는 국. 원본에서 쯔모가 빠진 것이고, 무슨 패인지 알 수 없어 채우지 못한다. Mortal은 이런 패보를 읽지 못한다. */
  const missingDraw = k => events(k).some((e, i, ev) => {
    if (e.type !== 'discard') return false;
    const before = ev.slice(0, i).findLast(x => !['dora', 'reach'].includes(x.type));
    return before?.actor !== e.actor || !['draw', 'chi', 'pon'].includes(before.type);
  });

  const MJAI = { '1z': 'E', '2z': 'S', '3z': 'W', '4z': 'N', '5z': 'P', '6z': 'F', '7z': 'C' };
  const mjai = t => t[1] === 'z' ? MJAI[t] : t[0] === '0' ? `5${t[1]}r` : t;

  function position(k, seat, steps, mode) {
    const st = replay(k, steps), all = a => a.map(mjai);
    const list = [
      { type: 'start_game', names: ['A', 'B', 'C', 'D'] },
      { type: 'start_kyoku', bakaze: k.n < 4 ? 'E' : 'S', kyoku: k.n % 4 + 1, honba: k.h, kyotaku: k.k, oya: k.n % 4, scores: lifted(k),
        dora_marker: mjai(k.dora), tehais: k.hp.map((h, i) => i === seat ? all(pairs(h)) : Array(13).fill('?')) },
      ...events(k).slice(0, steps).map(e => {
        const { actor } = e, pai = e.tile && mjai(e.tile);
        if (e.type === 'dora') return { type: 'dora', dora_marker: pai };
        if (e.type === 'draw') return { type: 'tsumo', actor, pai: actor === seat ? pai : '?' };
        if (e.type === 'discard') return { type: 'dahai', actor, pai, tsumogiri: e.giri };
        if (e.type === 'reach') return { type: 'reach', actor };
        if (e.type === 'accept') return { type: 'reach_accepted', actor };
        if (e.type === 'ankan') return { type: 'ankan', actor, consumed: all(e.used) };
        if (e.type === 'kakan') return { type: 'kakan', actor, pai, consumed: all([e.called, ...e.used]) };
        return { type: e.type, actor, target: e.from, pai, consumed: all(e.used) };
      }),
    ];
    const drawn = st.drawn[seat], hand = [...st.hands[seat]];
    if (drawn) hand.splice(hand.lastIndexOf(drawn), 1);
    Object.assign(list.at(-1), { tehai_seat: seat, tehai: all([...sortTiles(hand), ...(drawn ? [drawn] : [])]), tehai_drawn: drawn ? mjai(drawn) : null });
    return { seat, east: false, mode, source: null, events: list };
  }

  async function miaiLink(k, seat, steps, mode) {
    const bytes = new TextEncoder().encode(JSON.stringify(position(k, seat, steps, mode)));
    const packed = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    let text = '';
    for (const b of packed) text += String.fromCharCode(b);
    return 'https://riichi.miai.moe/e#d=' + btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }

  /** skip에 든 국은 빼고 만든다 */
  function tenhou(game, info, skip = []) {
    return JSON.stringify({
      title: ['Mリーグ 2026-27', `${info.date} 第${info.no}試合`], name: game.name, rule: { disp: '般南喰赤', aka: 1 },
      log: game.log.map(([meta, , ...rest], i) => [meta, lifted(game.ks[i]), ...rest]).filter((_, i) => !skip.includes(game.ks[i])),
    });
  }

  return { scoreText: n => n.toLocaleString().replace('-', '−'), WIND, yaku, tileName, sortTiles, kyokuName, events, replay, decision, choiceAfter, miaiLink, position, tenhou, lift, lateRiichi, missingDraw };
})();
