-- games.inning_scores の旧形式（オブジェクト）を正規形式（配列）に変換する
--
-- 背景:
--   games.inning_scores（JSONB）には2つの形式が混在している。
--     - 正規形式（配列）  : [{"inning": 1, "score_team": 0, "score_opponent": 2}, ...]
--     - 旧形式（オブジェクト）: {"team": [0, 0, 0], "opponent": [1, 0, 8]}
--   旧形式は旧バージョンのライブスコア機能が書き込んだレガシーデータで、
--   スコアシート画面などが .map() を呼んだ時点で
--   「d.map is not a function」となり画面全体が表示できなくなっていた。
--
--   アプリ側は normalizeInningScores()（src/lib/utils/inning-scores.ts）を
--   取得境界に入れたため本マイグレーション適用前でも表示できるが、
--   DB 上の表記ゆれを残さないためデータ自体も正規化する。
--   現在の書き込み経路（試合作成・試合編集・ライブスコアの試合終了処理）は
--   すべて正規形式で書き込むため、旧形式が新たに増えることはない。
--
-- 変換ルール:
--   team / opponent 配列の長い方の長さに合わせ、1 始まりの inning を振る。
--   欠損値および数値以外の要素は 0 とする。
--   team / opponent がどちらも配列でない場合は空配列 '[]' になる。
--   ::numeric::int を経由するのは "3" だけでなく "3.0" 形式の JSON 数値も
--   取りこぼさずに整数化するため。
--
-- 副作用:
--   変換対象行は BEFORE UPDATE トリガー set_updated_at_games により
--   updated_at が更新される（表示・集計には影響しない）。
--
-- 冪等性: 対象は jsonb_typeof(inning_scores) = 'object' の行のみ。
--   変換後は 'array' になるため、再実行しても対象行が存在せず変化しない。
--   既に配列の行と NULL の行は一切変更しない。
--
-- 適用手順:
--   適用前に `SELECT id, inning_scores FROM games WHERE jsonb_typeof(inning_scores) = 'object';`
--   で変換前データを控えること（破壊的な UPDATE のため、切り戻しにはこの控えが必要）。

UPDATE games AS g
SET inning_scores = (
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'inning', s.i,
        'score_team', CASE
          WHEN jsonb_typeof(g.inning_scores -> 'team' -> (s.i - 1)) = 'number'
            THEN (g.inning_scores -> 'team' ->> (s.i - 1))::numeric::int
          ELSE 0
        END,
        'score_opponent', CASE
          WHEN jsonb_typeof(g.inning_scores -> 'opponent' -> (s.i - 1)) = 'number'
            THEN (g.inning_scores -> 'opponent' ->> (s.i - 1))::numeric::int
          ELSE 0
        END
      )
      ORDER BY s.i
    ),
    '[]'::jsonb
  )
  FROM generate_series(
    1,
    GREATEST(
      CASE
        WHEN jsonb_typeof(g.inning_scores -> 'team') = 'array'
          THEN jsonb_array_length(g.inning_scores -> 'team')
        ELSE 0
      END,
      CASE
        WHEN jsonb_typeof(g.inning_scores -> 'opponent') = 'array'
          THEN jsonb_array_length(g.inning_scores -> 'opponent')
        ELSE 0
      END
    )
  ) AS s(i)
)
WHERE jsonb_typeof(g.inning_scores) = 'object';
