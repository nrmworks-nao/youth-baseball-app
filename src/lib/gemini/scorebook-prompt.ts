export const SCOREBOOK_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    confidence: { type: "number", description: "解析結果全体の信頼度（0.0〜1.0）" },
    notes: { type: "string", description: "解析に関する注意事項" },
    players: {
      type: "array",
      description: "打順1番から順に並べた選手の解析結果",
      items: {
        type: "object",
        properties: {
          raw_name: { type: "string", description: "スコアブックに記載されている選手名" },
          batting_order: { type: "integer", description: "打順番号（1〜9）" },
          position: { type: "string", description: "守備位置: P/C/1B/2B/3B/SS/LF/CF/RF" },
          at_bats: {
            type: "array",
            description: "各打席の結果を時系列順で記載",
            items: {
              type: "object",
              properties: {
                inning: { type: "integer", description: "イニング" },
                result: {
                  type: "string",
                  enum: [
                    "single",
                    "double",
                    "triple",
                    "homerun",
                    "strikeout",
                    "walk",
                    "hit_by_pitch",
                    "sacrifice",
                    "sacrifice_fly",
                    "fielders_choice",
                    "error",
                    "groundout",
                    "flyout",
                    "lineout",
                    "double_play",
                    "unknown",
                  ],
                },
                rbi: { type: "integer", description: "打点数（0以上）" },
                run: { type: "boolean", description: "得点したか" },
                stolen_base: { type: "boolean", description: "盗塁したか" },
              },
              required: ["inning", "result", "rbi", "run", "stolen_base"],
            },
          },
          pitching: {
            type: "object",
            description: "投手成績（投手の場合のみ）",
            properties: {
              innings_pitched: { type: "number" },
              hits_allowed: { type: "integer" },
              earned_runs: { type: "integer" },
              walks_allowed: { type: "integer" },
              strikeouts_pitched: { type: "integer" },
            },
            required: [
              "innings_pitched",
              "hits_allowed",
              "earned_runs",
              "walks_allowed",
              "strikeouts_pitched",
            ],
          },
        },
        required: ["raw_name", "batting_order", "position", "at_bats"],
      },
    },
  },
  required: ["confidence", "notes", "players"],
};

export function buildScorebookPrompt(playerNames: string[]): string {
  return `あなたは少年野球のスコアブック解析の専門家です。
以下の画像は少年野球の試合のスコアブック（手書き）です。

## タスク
スコアブックの画像を読み取り、各選手の打撃成績を構造化データとして抽出してください。

## チームの選手名一覧（参考）
以下はこのチームに登録されている選手名の一覧です。スコアブック上の名前をこの一覧と照合してください：
${playerNames.map((n, i) => `${i + 1}. ${n}`).join("\n")}

## 読み取りルール
1. 打順は1番から順に読み取ってください
2. 守備位置は以下の略称で記載: P(投手), C(捕手), 1B(一塁), 2B(二塁), 3B(三塁), SS(遊撃), LF(左翼), CF(中堅), RF(右翼)
3. 打席結果の判定基準:
   - ○ や 安 → single（単打）
   - 二 → double（二塁打）
   - 三 → triple（三塁打）
   - 本 → homerun（本塁打）
   - K や 三振 → strikeout（三振）
   - 四 → walk（四球）
   - 死 → hit_by_pitch（死球）
   - 犠 → sacrifice（犠打）
   - 犠飛 → sacrifice_fly（犠飛）
   - FC → fielders_choice
   - E → error（エラー出塁）
   - ゴロやⅡ-3など守備番号表記 → groundout
   - フライやⅡ-9など → flyout
   - ライナー → lineout
   - 併殺 → double_play
   - 読み取れない場合 → unknown
4. 打点（rbi）: 打席結果に打点の記載があれば数値で記録、なければ0
5. 得点（run）: その選手がホームインした記録があればtrue
6. 盗塁（stolen_base）: 盗塁の記録があればtrue
7. 投手成績がある場合は pitching オブジェクトも記載
8. 手書きで読みにくい箇所がある場合は confidence を低くし、notes に詳細を記載

## 注意事項
- 少年野球のスコアブックは手書きが多く、記号の書き方にばらつきがあります
- 読み取れない箇所は unknown とし、推測で埋めないでください
- 選手名は一覧と完全一致しなくても、姓のみや略称で一致する場合は一覧の名前に寄せてください`;
}
