-- Maison de Tetra のランキング（Cloudflare D1）。作り方は server/README.md
CREATE TABLE IF NOT EXISTS scores (
  mode       TEXT NOT NULL,             -- 6（3×3×4）/ 4（4×4×4）
  name_key   TEXT NOT NULL,             -- 同じ名前かを調べる用（NFKC・小文字）
  name       TEXT NOT NULL,             -- 表示する名前（どの言語でも、見た目で1〜8文字）
  score      INTEGER NOT NULL,          -- その名前のいちばん良いスコア（倒した敵の数、ボスは10）
  floor      INTEGER NOT NULL DEFAULT 0, -- そのスコアを出したときに着いていた階（0＝分からない。2026-12-22 に足した）
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,          -- いまのスコアを出した時刻（同点なら早いほうが上）
  PRIMARY KEY (mode, name_key)
);
CREATE INDEX IF NOT EXISTS idx_scores_rank ON scores (mode, score DESC, updated_at ASC);

-- シーズン2（2026-12-26 から）。形は scores と同じ。scores はシーズン1の記録としてそのまま残す
CREATE TABLE IF NOT EXISTS scores_s2 (
  mode       TEXT NOT NULL,
  name_key   TEXT NOT NULL,
  name       TEXT NOT NULL,
  score      INTEGER NOT NULL,
  floor      INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (mode, name_key)
);
CREATE INDEX IF NOT EXISTS idx_scores_s2_rank ON scores_s2 (mode, score DESC, updated_at ASC);

CREATE TABLE IF NOT EXISTS ratelimit (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL);
