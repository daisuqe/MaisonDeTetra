# Maison de Tetra ランキングサーバー（Cloudflare Workers + D1）

作りは Chain Poker の `server/` と同じです。2026-12-19 にデプロイ済み：

- URL：https://maison-de-tetra-rank.haradadaisuke.workers.dev（`../index.html` の `RANK_API`）
- D1：`maison-de-tetra-rank`

## 作り直すとき・変えたとき

```
cd server
npm install
npx wrangler login                                   # ログインが切れていたら
npx wrangler d1 execute maison-de-tetra-rank --remote --file=schema.sql   # 表を作る（最初の1回）
npx wrangler deploy                                  # src/index.js を変えたら
```

`wrangler.toml` の `ALLOW_ORIGINS` にあるページからだけ呼べます（`https://daisuqe.github.io` と手元のプレビュー `http://localhost:8776`）。

## API

| | |
|---|---|
| `GET /api/ranking?mode=6&season=2` | その盤の順位表（名前ごとにいちばん良いスコア1つ、100位まで） |
| `POST /api/score` `{ name, mode, score, floor, season }` | 自己ベストを送る。同じ名前なら良いほうだけ残す |

盤：`6`（3×3×4）、`4`（4×4×4）。ランキングは別々。

シーズン：`1`（表 `scores`、2026-12-26 まで）と `2`（表 `scores_s2`）。`season` がないときは前の版のゲームとみなして `1`。
シーズン2は 1つの階で最大17点なので、`score > floor × 17` は受け付けない。

## 名前

- どの言語でもよく、見た目の文字で1〜8文字（絵文字や合成文字も1文字と数える）
- 制御文字・見えない文字・`<` `>`、下品・悪意のある言葉（日本語・英語・韓国語・中国語の一覧。`badName`、ゲームと同じ）は使えない
- 名前の持ち主は確かめない（Chain Poker と同じ方針）。大文字小文字・全角半角の違いは同じ名前とみなす

## 不正への備え（簡易）

スコアは端末の自己ベストを送るため、悪意があれば偽装できます。個人のゲームとして、次までにしています。
- スコアは 1〜1,000,000 の整数だけ
- 同じ接続元から1時間に60回まで
