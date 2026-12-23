# M리그 26-27 기록실

M리그 2026-27 시즌의 팀·선수 순위, 선수 통계, 역만, 전 경기 패보를 보는 사이트입니다. 패보는 [Miai](https://riichi.miai.moe/)와 [Mortal](https://mjai.ekyu.moe/ko.html)로 분석할 수 있습니다.

https://voiciphil.github.io/m-league-statistics/

## 갱신

GitHub Actions가 1시간마다 [konoui/m-league-game-db](https://github.com/konoui/m-league-game-db)의 새 릴리스를 확인합니다. 새 데이터가 검증을 통과하면 사이트를 다시 배포하고, 실패하면 기존 사이트를 그대로 둡니다.

## 로컬에서 보기

```bash
uv run scripts/build.py --force
python3 -m http.server 8765 --directory site
```

## 출처

- 경기 데이터: [konoui/m-league-game-db](https://github.com/konoui/m-league-game-db)
- 패 이미지: [FluffyStuff/riichi-mahjong-tiles](https://github.com/FluffyStuff/riichi-mahjong-tiles) (CC0)
- 선수 사진: [M리그 공식 사이트](https://m-league.jp/teams/)의 이미지를 직접 불러옵니다. 저작권은 M리그에 있으며, 이 저장소에는 사진 파일을 두지 않습니다.

M리그 공식 사이트가 아니며, 기록에 오류가 있을 수 있습니다.
