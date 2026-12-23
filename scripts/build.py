# /// script
# requires-python = ">=3.10"
# dependencies = ["duckdb==2.0.1"]
# ///
"""konoui/m-league-game-db 최신 릴리스에서 사이트용 데이터(site/data/*.json)를 만든다.

사용법:
  uv run scripts/build.py            # 아직 게시하지 않은 새 DB가 있으면 내려받아 빌드
  uv run scripts/build.py --force    # 새 DB가 없어도 다시 빌드
  uv run scripts/build.py --db PATH  # 이미 받은 database.duckdb로 빌드
"""
import argparse
import hashlib
import json
import os
import tempfile
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "data"
PUBLISHED = ROOT / ".published-tag"
RELEASE_API = "https://api.github.com/repos/konoui/m-league-game-db/releases?per_page=30"
SEASON = 2026

TEAMS = {
    1: ("아카사카 드리븐즈", "드리븐즈"),
    2: ("U-NEXT 파이러츠", "파이러츠"),
    3: ("KADOKAWA 사쿠라나이츠", "사쿠라나이츠"),
    4: ("TEAM RAIDEN / 라이덴", "라이덴"),
    5: ("세가사미 피닉스", "피닉스"),
    7: ("EX 풍림화산", "풍림화산"),
    11: ("BEAST X", "BEAST X"),
    13: ("시부야 아베마즈", "아베마즈"),
    16: ("KONAMI 마작격투클럽", "격투클럽"),
    55: ("어스 제츠", "어스 제츠"),
}

PLAYERS = {
    "鈴木たろう": "스즈키 타로", "浅見真紀": "아사미 마키", "渡辺太": "와타나베 후토시", "園田賢": "소노다 켄",
    "鈴木優": "스즈키 유", "瑞原明奈": "미즈하라 아키나", "朝倉康心": "아사쿠라 코신", "仲林圭": "나카바야시 케이",
    "阿久津翔太": "아쿠츠 쇼타", "尻無濱航": "시리나시하마 와타루", "岡田紗佳": "오카다 사야카", "堀慎吾": "호리 신고",
    "本田朋広": "혼다 토모히로", "萩原聖人": "하기와라 마사토", "黒沢咲": "쿠로사와 사키", "瀬戸熊直樹": "세토쿠마 나오키",
    "醍醐大": "다이고 히로시", "茅森早香": "카야모리 사야카", "竹内元太": "타케우치 겐타", "佐野ひなこ": "사노 히나코",
    "内川幸太郎": "우치카와 코타로", "二階堂亜樹": "니카이도 아키", "永井孝典": "나가이 코스케", "勝又健志": "카츠마타 켄지",
    "中田花奈": "나카다 카나", "東城りお": "토조 리오", "下石戟": "시모이시 게키", "鈴木大介": "스즈키 다이스케",
    "日向藍子": "히나타 아이코", "白鳥翔": "시라토리 쇼", "多井隆晴": "오오이 타카하루", "松本吉弘": "마츠모토 요시히로",
    "滝沢和典": "타키자와 카즈노리", "伊達朱里紗": "다테 아리사", "高宮まり": "타카미야 마리", "佐々木寿人": "사사키 히사토",
    "石井一馬": "이시이 카즈마", "三浦智博": "미우라 토모히로", "逢川恵夢": "아이카와 메구무", "HIRO柴田": "HIRO 시바타",
}

DORA = {"ドラ", "赤ドラ", "裏ドラ"}


def latest_release():
    token = os.environ.get("GITHUB_TOKEN")
    req = urllib.request.Request(RELEASE_API, headers={"Authorization": f"Bearer {token}"} if token else {})
    with urllib.request.urlopen(req, timeout=30) as res:
        releases = json.load(res)
    found = [(r["published_at"], r["tag_name"], a) for r in releases for a in r["assets"] if a["name"] == "duckdb.zip"]
    if not found:
        raise SystemExit("duckdb.zip이 있는 릴리스를 찾지 못했습니다.")
    _, tag, asset = max(found, key=lambda x: x[0])
    return tag, asset


def fetch_db(work: Path, asset):
    archive = work / "duckdb.zip"
    urllib.request.urlretrieve(asset["browser_download_url"], archive)
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    if asset.get("digest") and asset["digest"] != f"sha256:{digest}":
        raise SystemExit("내려받은 DB의 체크섬이 릴리스 정보와 다릅니다.")
    with zipfile.ZipFile(archive) as z:
        z.extract("database.duckdb", work)
    return work / "database.duckdb"


def rows(con, sql, *params):
    cur = con.execute(sql, params)
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def tiles_of(block):
    return [c + "mpsz"["mpsz".index(block[-1])] for c in block if c in "0123456789"]


def th(tile):
    n, s = int(tile[0]), "mpsz".index(tile[1]) + 1
    return 50 + s if n == 0 else s * 10 + n


def by_position(called, consumed, rel, mark):
    """천봉 표기에서 표식의 위치는 누구에게서 울었는지를 뜻한다."""
    parts = [str(th(t)) for t in consumed]
    at = {3: 0, 2: 1, 1: len(parts)}[rel]
    parts.insert(at, mark + str(th(called)))
    return "".join(parts)


def take(hand, tile):
    hand.remove(tile)


EVENT_SQL = """
select k.game_id, e.kyoku_id, e.event_order, e.type::varchar as type,
  coalesce(dr.actor_player_id, di.actor_player_id, re.actor_player_id, ch.actor_player_id, po.actor_player_id,
           ak.actor_player_id, sk.actor_player_id, dk.actor_player_id, ha.actor_player_id, ag.actor_player_id) as actor,
  coalesce(ch.target_player_id, po.target_player_id, dk.target_player_id, ag.target_player_id) as target,
  coalesce(dr.tile, di.tile, ch.tile, po.tile, ak.tile, sk.tile, dk.tile, ag.agari_tile) as tile,
  coalesce(ch.block, po.block, ak.block, sk.block, dk.block) as block,
  di.is_tsumogiri as giri, di.is_reach_declaration as declares, re.is_accepted as accepted, ha.hand,
  dor.dora_type::varchar as dora_type, dor.dora_indicator_tile as dora, ag.*
from event e
join kyoku k on k.id = e.kyoku_id join game g on g.id = k.game_id
join season_stage ss on ss.id = g.season_stage_id join league_season ls on ls.id = ss.league_season_id
left join draw_event dr on dr.event_id = e.id left join discard_event di on di.event_id = e.id
left join reach_event re on re.event_id = e.id left join chi_event ch on ch.event_id = e.id
left join pon_event po on po.event_id = e.id left join ankan_event ak on ak.event_id = e.id
left join shominkan_event sk on sk.event_id = e.id left join daiminkan_event dk on dk.event_id = e.id
left join haipai_event ha on ha.event_id = e.id left join dora_indicator_event dor on dor.event_id = e.id
left join agari_event ag on ag.event_id = e.id
where ls.start_year = ? order by e.kyoku_id, e.event_order
"""


def build_kyoku(meta, start, end, events, seat, yaku, tenpai):
    """한 국을 뷰어용 토큰열과 tenhou.net/6 배열로 바꾼다. 손패를 함께 굴려 기록의 모순을 잡는다."""
    hands = [[] for _ in range(4)]
    melds = [[] for _ in range(4)]
    haipai = [None] * 4
    takes, cuts = [[] for _ in range(4)], [[] for _ in range(4)]
    omote, ura, ev = [], [], []
    pending = None
    sticks = [0] * 4
    result = None

    for e in events:
        t = e["type"]
        a = seat.get(e["actor"])
        tile = e["tile"][-2:] if e["tile"] else None
        if t == "haipai":
            haipai[a] = list(e["hand"])
            hands[a] = list(e["hand"])
        elif t == "dora_indicator":
            if e["dora_type"] == "ura":
                ura.append(e["dora"])
            else:
                if omote:
                    ev.append(f"*{e['dora']}")
                omote.append(e["dora"])
        elif t == "draw":
            hands[a].append(tile)
            takes[a].append(th(tile))
            ev.append(f"{a}+{tile}")
        elif t == "reach":
            pending = (a, e["accepted"])
            ev.append(f"{a}!")
        elif t == "discard":
            take(hands[a], tile)
            code = 60 if e["giri"] else th(tile)
            cuts[a].append(f"r{code}" if pending else code)
            ev.append(f"{a}{'~' if e['giri'] else '-'}{tile}")
            if pending:
                if pending[1]:
                    sticks[a] = 1
                    ev.append(f"{a}$")
                pending = None
        elif t in ("chi", "pon", "daiminkan"):
            src = seat[e["target"]]
            used = tiles_of(e["block"])
            take(used, tile)
            for x in used:
                take(hands[a], x)
            rel = (src - a) % 4
            mark = {"chi": "c", "pon": "p", "daiminkan": "m"}[t]
            takes[a].append(by_position(tile, used, rel, mark))
            if t == "daiminkan":
                cuts[a].append(0)
            melds[a].append({"t": mark, "f": src, "c": tile, "u": used})
            ev.append(f"{a}{mark}{src}{tile}{''.join(used)}")
        elif t == "ankan":
            n, s = tile[0], tile[1]
            used = [x for x in hands[a] if x[1] == s and (x[0] == n or {x[0], n} == {"0", "5"})]
            assert len(used) == 4, "암깡 패가 4장이 아님"
            for x in used:
                take(hands[a], x)
            used.sort(key=lambda x: x[0] == "0")
            codes = [str(th(x)) for x in used]
            cuts[a].append("".join(codes[:3]) + "a" + codes[3])
            melds[a].append({"t": "a", "u": used})
            ev.append(f"{a}a{''.join(used)}")
        elif t == "shominkan":
            take(hands[a], tile)
            pon = next(m for m in melds[a] if m["t"] == "p" and m["c"][1] == tile[1]
                       and {m["c"][0], tile[0]} <= ({"0", "5"} if tile[0] in "05" else {tile[0]}))
            rel = (pon["f"] - a) % 4
            parts = [str(th(x)) for x in pon["u"]]
            parts.insert({3: 0, 2: 1, 1: 2}[rel], f"k{th(tile)}{th(pon['c'])}")
            cuts[a].append("".join(parts))
            pon.update(t="k", k=tile)
            ev.append(f"{a}k{pon['f']}{tile}{pon['c']}{''.join(pon['u'])}")
        elif t in ("ron", "tsumo"):
            src = seat[e["target"]] if t == "ron" else a
            closed = list(hands[a])
            if t == "tsumo":
                take(closed, tile)
            assert len(closed) + 3 * len(melds[a]) == 13, "화료 손패 장수 오류"
            result = {
                "t": t, "a": a, "f": src, "tile": tile, "pts": e["agari_points"], "hon": e["honba_points"],
                "kyo": e["kyotaku_points"], "fu": e["fu"], "han": e["han"], "ym": bool(e["is_yakuman"]),
                "desc": e["description"], "y": yaku[e["event_id"]], "ura": ura,
                "hand": sorted(closed, key=tile_key), "melds": melds[a],
            }
        elif t == "ryukyoku":
            flags = [False] * 4
            for pid, is_tenpai in tenpai:
                flags[seat[pid]] = bool(is_tenpai)
            result = {"t": "ryu", "tp": flags}

    net = [y - x for x, y in zip(start, end)]
    deltas = [n + 1000 * s for n, s in zip(net, sticks)]
    pot = 0 if result["t"] == "ryu" else 1000 * (meta["kyotaku_count"] + sum(sticks))
    assert sum(deltas) == pot, f"점수 이동 합계 오류 {deltas} != {pot}"
    if result["t"] != "ryu":
        assert deltas[result["a"]] == result["pts"] + result["hon"] + result["kyo"], "화료 수입 오류"

    if result["t"] == "ryu":
        tail = ["流局", deltas]
    else:
        fields = [f"{n}(役満)" if result["ym"] else f"{n}({h}飜)" for n, h in result["y"]]
        points = result["desc"].split("飜 ")[-1].replace("役満 ", "")
        dealer = result["a"] == meta["oya"]
        if result["ym"]:
            points = f"役満{result['pts']}点" if t == "ron" else (
                "役満16000点∀" if dealer else "役満8000-16000点")
            head = points
        else:
            limit = points.lstrip("0123456789-")
            name = "".join(c for c in points if not (c.isdigit() or c == "-"))
            nums = "".join(c for c in points if c.isdigit() or c == "-")
            head = (name or f"{result['fu']}符{result['han']}飜") + nums + "点"
            if t == "tsumo" and dealer:
                head += "∀"
        tail = ["和了", deltas, [result["a"], result["f"], result["a"], head, *fields]]

    log = [[meta["num"], meta["honba_count"], meta["kyotaku_count"]], start, [th(x) for x in omote],
           [th(x) for x in (ura if result["t"] != "ryu" else [])]]
    for s in range(4):
        log += [[th(x) for x in haipai[s]], takes[s], cuts[s]]
    log.append(tail)
    view = {"n": meta["num"], "h": meta["honba_count"], "k": meta["kyotaku_count"], "s": start, "e": end,
            "dora": omote[0], "hp": ["".join(sorted(h, key=tile_key)) for h in haipai], "ev": " ".join(ev), "r": result}
    return view, log


def tile_key(t):
    return "mpsz".index(t[1]), 5 if t[0] == "0" else int(t[0]), t[0] == "0"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", type=Path)
    ap.add_argument("--tag", default="local")
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    if not args.db:
        args.tag, asset = latest_release()
        if not args.force and PUBLISHED.exists() and PUBLISHED.read_text().strip() == args.tag:
            print(f"변경 없음 ({args.tag})")
            return
    with tempfile.TemporaryDirectory() as tmp:
        db = args.db or fetch_db(Path(tmp), asset)
        con = duckdb.connect(str(db), read_only=True)
        build(con, args.tag)
        con.close()


def build(con, tag):
    games = rows(con, """
        select g.id, g.date::varchar as date, g.day_game_number as dg, g.stage_game_number as no,
               right(g.m_league_game_id, 1) as tbl, ss.stage::varchar as stage
        from game g join season_stage ss on ss.id = g.season_stage_id
        join league_season ls on ls.id = ss.league_season_id where ls.start_year = ? order by g.id""", SEASON)
    ids = [g["id"] for g in games]
    results = defaultdict(dict)
    for r in rows(con, "select * from game_player_result where list_contains(?, game_id)", ids):
        results[r["game_id"]][r["player_id"]] = r
    kyokus = defaultdict(list)
    for k in rows(con, "select *, round::varchar as rd from kyoku where list_contains(?, game_id) order by id", ids):
        kyokus[k["game_id"]].append(k)
    ends = defaultdict(dict)
    for r in rows(con, """select r.*, r.player_wind::varchar as wind from kyoku_player_result r
                          join kyoku k on k.id = r.kyoku_id where list_contains(?, k.game_id)""", ids):
        ends[r["kyoku_id"]][r["player_id"]] = r
    events = defaultdict(list)
    for e in rows(con, EVENT_SQL, SEASON):
        events[e["kyoku_id"]].append(e)
    yaku = defaultdict(list)
    for r in rows(con, """select ay.agari_event_id as id, y.name, ay.han from agari_yaku ay
                          join yaku_name y on y.id = ay.yaku_name_id order by ay.agari_event_id, y.id"""):
        yaku[r["id"]].append([r["name"], r["han"]])
    tenpai = defaultdict(list)
    for r in rows(con, """select e.kyoku_id as id, p.player_id, p.is_tenpai from ryukyoku_player p
                          join event e on e.id = p.ryukyoku_event_id"""):
        tenpai[r["id"]].append((r["player_id"], r["is_tenpai"]))

    names = {r["id"]: r["name"] for r in rows(con, "select id, name from player")}
    months, summaries, yakuman = defaultdict(list), [], []
    player_yaku = defaultdict(lambda: defaultdict(int))
    for g in games:
        ks = kyokus[g["id"]]
        winds = ends[ks[0]["id"]]
        order = sorted(winds, key=lambda p: winds[p]["wind"])
        seat = {p: i for i, p in enumerate(order)}
        score, views, logs = [25000] * 4, [], []
        for i, k in enumerate(ks):
            end = [ends[k["id"]][p]["score"] for p in order]
            meta = {**k, "num": (int(k["rd"][0]) - 1) * 4 + int(k["rd"][2]) - 1, "oya": seat[k["oya_player_id"]]}
            assert meta["num"] % 4 == meta["oya"], "친 자리 오류"
            try:
                view, log = build_kyoku(meta, score, end, events[k["id"]], seat, yaku, tenpai[k["id"]])
            except (AssertionError, ValueError) as err:
                raise SystemExit(f"{g['date']} 경기 {g['id']} {k['rd']}-{k['honba_count']}: {err}") from err
            r = view["r"]
            if r["t"] != "ryu":
                for name, _ in r["y"]:
                    if name not in DORA:
                        player_yaku[order[r["a"]]][name] += 1
                if r["ym"]:
                    yakuman.append({"g": g["id"], "k": i, "p": order[r["a"]], "date": g["date"],
                                    "from": None if r["t"] == "tsumo" else order[r["f"]],
                                    "y": [n for n, _ in r["y"] if n not in DORA], "pts": r["pts"], "n": view["n"],
                                    "h": view["h"], "hand": r["hand"], "melds": r["melds"], "tile": r["tile"]})
            views.append(view)
            logs.append(log)
            score = end
        res = [results[g["id"]][p] for p in order]
        last = views[-1]
        pot = 0 if last["r"]["t"] != "ryu" else last["k"] + last["ev"].count("$")
        summaries.append({**g, "pot": pot, "p": order, "t": [r["team_id"] for r in res], "s": [r["score"] for r in res],
                          "pt": [round(r["league_points"] + r["penalty_league_points"], 1) for r in res],
                          "rk": [r["rank"] for r in res]})
        months[g["date"][:7]].append({"id": g["id"], "name": [names[p] for p in order], "ks": views, "log": logs})

    stats = {r["player_name"]: r for r in rows(con, """
        select * from player_season_stage_stats where season_start_year = ? and stage = 'regular'""", SEASON)}
    base = rows(con, """select * from player_season_stage_stats_base
                        where season_start_year = ? and stage = 'regular'""", SEASON)
    kyoku_count = {b["player_name"]: b["total_kyoku_count"] for b in base}
    agari_count = {b["player_name"]: b["agari_count"] for b in base}
    roster = {}
    for g in summaries:
        roster.update(zip(g["p"], g["t"]))
    missing = [names[p] for p in roster if names[p] not in PLAYERS]
    if missing:
        print("한글 표기가 없는 선수(원문으로 표시):", missing)
    keep = ["agari_per_kyoku_percent", "dealin_per_kyoku_percent", "reach_per_kyoku_percent", "furo_per_kyoku_percent",
            "agari_points_per_agari", "dealin_points_per_dealin", "tsumo_agari_per_agari_percent",
            "dama_agari_per_agari_percent", "reach_agari_per_reach_percent", "reach_dealin_per_reach_percent",
            "tenpai_per_ryukyoku_percent", "renchan_per_oya_kyoku_percent", "hitsumo_per_kyoku_percent",
            "all_dora_per_agari", "ura_dora_agari_per_reach_agari_percent", "best_score", "league_points_total"]
    short = ["win", "deal", "riichi", "call", "winPts", "dealPts", "tsumo", "dama", "riichiWin", "riichiDeal",
             "tenpai", "renchan", "hitTsumo", "dora", "ura", "best", "pt"]
    players = []
    for pid, team in roster.items():
        st = stats[names[pid]]
        players.append({"id": pid, "ja": names[pid], "ko": PLAYERS.get(names[pid], names[pid]), "team": team,
                        "kyoku": kyoku_count[names[pid]], "wins": agari_count[names[pid]],
                        "yaku": dict(sorted(player_yaku[pid].items(), key=lambda x: -x[1])),
                        **{s: (float(st[k]) if st[k] is not None else None) for s, k in zip(short, keep)}})

    def ratio(num, den, scale=100):
        return round(scale * sum(b[num] or 0 for b in base) / sum(b[den] for b in base), 2)

    avg = {"win": ratio("agari_count", "total_kyoku_count"), "deal": ratio("dealin_count", "total_kyoku_count"),
           "riichi": ratio("reach_count", "total_kyoku_count"), "call": ratio("furo_count", "total_kyoku_count"),
           "winPts": ratio("agari_points_total", "agari_count", 1), "dealPts": ratio("dealin_points_total", "dealin_count", 1),
           "tsumo": ratio("tsumo_agari_count", "agari_count"), "riichiWin": ratio("reach_agari_count", "reach_count"),
           "riichiDeal": ratio("reach_dealin_count", "reach_count"), "tenpai": ratio("tenpai_count", "ryukyoku_count"),
           "renchan": ratio("renchan_count", "oya_kyoku_count"), "hitTsumo": ratio("hitsumo_count", "total_kyoku_count")}

    standing = rows(con, """select team_id, stage::varchar as stage, final_league_points as pt from team_season_stage_result
                            where season_start_year = ?""", SEASON)
    team_names = {r["id"]: r["name"] for r in rows(con, "select id, name from team")}
    teams = [{"id": t, "ja": team_names[t], "ko": TEAMS[t][0], "short": TEAMS[t][1],
              "official": {s["stage"]: s["pt"] for s in standing if s["team_id"] == t}} for t in sorted(set(roster.values()))]

    check(summaries, players, teams)
    OUT.mkdir(parents=True, exist_ok=True)
    season = {"season": "2026-27", "tag": tag, "asOf": max(g["date"] for g in games), "months": sorted(months),
              "kyokuTotal": sum(len(v) for v in kyokus.values()), "avg": avg, "teams": teams, "players": players,
              "yakuman": yakuman, "games": summaries}
    dump = lambda x: json.dumps(x, ensure_ascii=False, separators=(",", ":"))
    lines = [f"{dump(k)}:" + ("[\n" + ",\n".join(map(dump, v)) + "\n]" if isinstance(v, list) and v and isinstance(v[0], dict)
                               else dump(v)) for k, v in season.items()]
    (OUT / "season.json").write_text("{" + ",\n".join(lines) + "}\n", encoding="utf-8")
    for month, records in months.items():
        (OUT / f"paifu-{month}.json").write_text("[\n" + ",\n".join(map(dump, records)) + "\n]\n", encoding="utf-8")
    print(f"{season['asOf']}까지 {len(games)}경기 {season['kyokuTotal']}국, 선수 {len(players)}명, 역만 {len(yakuman)}회 ({tag})")


def check(games, players, teams):
    for g in games:
        ranks = [1 + sum(o > s for o in g["s"]) for s in g["s"]]
        assert g["rk"] == ranks, f"순위 오류 {g['id']} {g['s']} {g['rk']}"
        assert sum(g["s"]) + 1000 * g["pot"] == 100000, f"점수 합계 오류 {g['id']} {sum(g['s'])}"
    for p in players:
        mine = sum(pt for g in games if g["stage"] == "regular" for q, pt in zip(g["p"], g["pt"]) if q == p["id"])
        assert abs(mine - p["pt"]) < 0.15, f"{p['ja']} 포인트 불일치 {mine} / {p['pt']}"
    for t in teams:
        mine = sum(pt for g in games if g["stage"] == "regular" for q, pt in zip(g["t"], g["pt"]) if q == t["id"])
        assert abs(mine - t["official"]["regular"]) < 0.15, f"{t['ja']} 포인트 불일치"


if __name__ == "__main__":
    main()
