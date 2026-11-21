/**
 * レシートの読取り結果（OCR の文字列）から、店名・日付・合計・明細を取り出す処理。
 * OCR ライブラリやブラウザの API には依存しない（文字列と座標だけを扱う）。
 */

/** 読取り枠の種類 */
export type ReceiptRegionType = "store" | "date" | "items" | "total";

/** 画像上の矩形（単位は画像のピクセル） */
export interface ReceiptBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** OCR が返した 1 行（文字列と位置） */
export interface OcrLine {
  text: string;
  box: ReceiptBox;
}

/** 自動認識した読取り枠 */
export interface DetectedReceiptRegion {
  type: ReceiptRegionType;
  box: ReceiptBox;
}

/** 明細 1 行（値引きは負の金額） */
export interface ReceiptItem {
  name: string;
  amount: number;
}

/** 枠ごとに読み取った文字列（lines は上から順） */
export interface ReceiptRegionText {
  type: ReceiptRegionType;
  lines: string[];
}

/** レシート 1 枚の読取り結果（読み取れなかった項目は null / 空配列） */
export interface ReceiptParseResult {
  storeName: string | null;
  date: string | null;
  total: number | null;
  items: ReceiptItem[];
}

/** 画面に表示する枠の名前 */
export const RECEIPT_REGION_LABELS: Record<ReceiptRegionType, string> = {
  store: "店名",
  date: "日付",
  items: "明細",
  total: "合計",
};

/** 金額として受け付ける上限（OCR の誤読で桁が増えた値を弾く） */
const MAX_AMOUNT = 9_999_999;
/** 摘要・品名の最大文字数（DB の制約に合わせる） */
export const RECEIPT_TEXT_MAX_LENGTH = 200;

const JAPANESE_CHAR = /[ぁ-んァ-ヶー一-龠々]/;

/**
 * OCR の文字列を比較・抽出しやすい形にそろえる。
 * 全角の英数字・記号を半角にし（NFKC）、空白をまとめる。
 * 日本語が 1 文字ずつ空白で区切られている行は、日本語どうしの間の空白を詰める
 */
export function normalizeReceiptText(text: string): string {
  const normalized = text
    .normalize("NFKC")
    .replace(/[−‐-―－]/g, "-")
    .replace(/[ \t　]+/g, " ")
    .trim();
  const tokens = normalized.split(" ");
  const singleJapanese = tokens.filter(
    (t) => t.length === 1 && JAPANESE_CHAR.test(t)
  ).length;
  if (tokens.length >= 4 && singleJapanese / tokens.length >= 0.6) {
    let result = "";
    for (let i = 0; i < normalized.length; i++) {
      const char = normalized[i];
      if (
        char === " " &&
        JAPANESE_CHAR.test(normalized[i - 1] ?? "") &&
        JAPANESE_CHAR.test(normalized[i + 1] ?? "")
      ) {
        continue;
      }
      result += char;
    }
    return result;
  }
  return normalized;
}

/** 年月日が実在する日付なら YYYY-MM-DD にする */
function toIsoDate(year: number, month: number, day: number): string | null {
  if (
    year < 2000 ||
    year > 2099 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  )
    return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const DATE_SEPARATOR = "\\s*[年/\\-.]\\s*";
const DATE_SEPARATOR_MONTH = "\\s*[月/\\-.]\\s*";
const WESTERN_DATE = new RegExp(
  `(20\\d{2})${DATE_SEPARATOR}(\\d{1,2})${DATE_SEPARATOR_MONTH}(\\d{1,2})`
);
const REIWA_DATE = new RegExp(
  `(?:令和|R)\\s*(\\d{1,2}|元)${DATE_SEPARATOR}(\\d{1,2})${DATE_SEPARATOR_MONTH}(\\d{1,2})`
);
const SHORT_YEAR_DATE = new RegExp(
  `(?:^|[^\\d])(\\d{2})${DATE_SEPARATOR}(\\d{1,2})${DATE_SEPARATOR_MONTH}(\\d{1,2})(?!\\d)`
);
/** 令和 1 年 = 2019 年 */
const REIWA_BASE_YEAR = 2018;

/**
 * 文字列から日付を取り出して YYYY-MM-DD で返す（見つからなければ null）。
 * 対応する表記: 2026/11/21・2026-11-21・2026.11.21・2026年11月21日・令和8年11月21日・R8.11.21・26/11/21
 */
export function parseReceiptDate(text: string): string | null {
  const normalized = normalizeReceiptText(text);

  const western = normalized.match(WESTERN_DATE);
  if (western) {
    const date = toIsoDate(
      Number(western[1]),
      Number(western[2]),
      Number(western[3])
    );
    if (date) return date;
  }

  const reiwa = normalized.match(REIWA_DATE);
  if (reiwa) {
    const eraYear = reiwa[1] === "元" ? 1 : Number(reiwa[1]);
    const date = toIsoDate(
      REIWA_BASE_YEAR + eraYear,
      Number(reiwa[2]),
      Number(reiwa[3])
    );
    if (date) return date;
  }

  const short = normalized.match(SHORT_YEAR_DATE);
  if (short) {
    const date = toIsoDate(
      2000 + Number(short[1]),
      Number(short[2]),
      Number(short[3])
    );
    if (date) return date;
  }

  return null;
}

/** 金額の後ろに付く記号（軽減税率の印・税区分・「円」・閉じかっこ） */
const AMOUNT_SUFFIX = /\s*円?\s*\)?\s*[*※軽外内非]{0,2}\s*$/;
/** 行末の金額部分（数字と、数字に誤読されやすい文字・桁区切り） */
const AMOUNT_TOKEN = /[0-9OoIl|][0-9OoIl|,.]*$/;
const MINUS_SIGN = /[-▲△]/;

/** 金額部分の文字列を整数にする（誤読の補正と桁区切りの除去）。金額として読めなければ null */
function parseAmountToken(token: string): number | null {
  if (!/\d/.test(token)) return null;
  const digits = token
    .replace(/[Oo]/g, "0")
    .replace(/[Il|]/g, "1")
    .replace(/[,.]+$/, "");
  // 桁区切りは「,」のほか、誤読された「.」「,.」も受け付ける（必ず 3 桁ごと）
  if (!/^\d+$/.test(digits) && !/^\d{1,3}(?:[,.]+\d{3})+$/.test(digits))
    return null;
  const value = Number(digits.replace(/[,.]/g, ""));
  if (!Number.isSafeInteger(value) || value > MAX_AMOUNT) return null;
  return value;
}

/**
 * 行末の金額と、その手前の文字列（品名など）に分ける。行末が金額でなければ null。
 * 「¥」は OCR で「\」「Y」「\Y」と読まれることがあるため、それらも金額の印として扱う。
 * 「-」「▲」が付いた金額は負の値にする
 */
export function parseTrailingAmount(
  text: string
): { amount: number; label: string } | null {
  const normalized = normalizeReceiptText(text);
  const body = normalized.replace(AMOUNT_SUFFIX, "");
  const tokenMatch = body.match(AMOUNT_TOKEN);
  if (!tokenMatch || tokenMatch.index === undefined) return null;
  const value = parseAmountToken(tokenMatch[0]);
  if (value === null) return null;

  // 金額の手前を後ろから順に読む: 符号 → 円記号（\ ¥ と、その後ろの Y）→ 符号
  let index = tokenMatch.index;
  let negative = false;
  let hasYenMark = false;
  let hasSpace = false;
  const skipSpaces = () => {
    while (index > 0 && body[index - 1] === " ") {
      index--;
      hasSpace = true;
    }
  };
  const takeSign = () => {
    if (index > 0 && MINUS_SIGN.test(body[index - 1])) {
      negative = true;
      index--;
    }
  };

  skipSpaces();
  takeSign();
  skipSpaces();

  // 「Y」は直前が空白・行頭・「\」「¥」のときだけ円記号とみなす（品名の末尾の Y と区別する）
  if (index > 0 && /[Yy]/.test(body[index - 1])) {
    const before = body[index - 2];
    if (
      before === undefined ||
      before === " " ||
      before === "\\" ||
      before === "¥"
    ) {
      hasYenMark = true;
      index--;
    }
  }
  while (index > 0 && (body[index - 1] === "\\" || body[index - 1] === "¥")) {
    hasYenMark = true;
    index--;
  }
  if (hasYenMark) {
    skipSpaces();
    takeSign();
    skipSpaces();
  }

  // 円記号も空白もなく文字に続く数字は金額とみなさない
  // （「レジ0003」の末尾の数字や、電話番号「045-123-4567」の末尾を金額にしない）。
  // ただし日本語の直後に符号付きで続く場合（「値引-200」）は金額とする
  if (!hasYenMark && !hasSpace && index > 0) {
    if (!negative || !JAPANESE_CHAR.test(body[index - 1])) return null;
  }

  const label = body
    .slice(0, index)
    .replace(/[\s:.・…]+$/, "")
    .trim();
  return { amount: negative ? -value : value, label };
}

/** 合計を表す行（優先度が高いものほど大きい値。合計でなければ 0） */
function getTotalPriority(text: string): number {
  const compact = normalizeReceiptText(text).replace(/\s/g, "");
  if (
    /小計|点数|対象|消費税|内税|外税|お?預り|お?預かり|お?釣り?|釣銭/.test(
      compact
    )
  )
    return 0;
  if (/総合計/.test(compact)) return 3;
  if (/合計|お買上げ?計|お買い上げ計|お会計|ご請求/.test(compact)) return 2;
  return 0;
}

/** 支払い・お釣りなど、合計の候補から外す行 */
const NOT_TOTAL_LINE =
  /小計|お?預り|お?預かり|お?釣り?|釣銭|消費税|内税|外税|対象|点数/;

/**
 * 合計金額を取り出す（見つからなければ null）。
 * 「合計」「お買上げ計」などの行の金額を優先し、「小計」「お預り」「お釣り」「内消費税」は合計にしない。
 * 合計を表す語がない場合は、それらを除いた行のうち最も大きい金額を返す
 */
export function parseReceiptTotal(lines: string[]): number | null {
  let best: { priority: number; amount: number } | null = null;
  let fallback: number | null = null;

  for (const line of lines) {
    const parsed = parseTrailingAmount(line);
    if (!parsed || parsed.amount <= 0) continue;
    const priority = getTotalPriority(line);
    if (priority > 0) {
      if (!best || priority > best.priority)
        best = { priority, amount: parsed.amount };
      continue;
    }
    const compact = normalizeReceiptText(line).replace(/\s/g, "");
    if (NOT_TOTAL_LINE.test(compact)) continue;
    if (fallback === null || parsed.amount > fallback) fallback = parsed.amount;
  }

  return best ? best.amount : fallback;
}

/** 店名ではない行（見出し・電話番号・登録番号など） */
const NOT_STORE_LINE =
  /^(領収[書証]|レシート|お買上げ?票)$|TEL|電話|〒|登録番号|https?:/i;

/** 店名を取り出す（最初の、店名らしい行。見つからなければ null） */
export function parseReceiptStoreName(lines: string[]): string | null {
  for (const line of lines) {
    const normalized = normalizeReceiptText(line);
    const compact = normalized.replace(/\s/g, "");
    if (compact.replace(/[^0-9A-Za-zぁ-んァ-ヶー一-龠々]/g, "").length < 2)
      continue;
    if (NOT_STORE_LINE.test(compact)) continue;
    if (parseReceiptDate(normalized)) continue;
    return normalized.slice(0, RECEIPT_TEXT_MAX_LENGTH);
  }
  return null;
}

/** 明細ではない行（小計・合計・支払い・店舗情報など） */
const NOT_ITEM_LINE =
  /小計|合計|お?預り|お?預かり|お?釣り?|釣銭|消費税|内税|外税|税込|税抜|対象|点数|現金|クレジット|TEL|電話|〒|登録番号|レジ|担当/i;
/** 値引きを表す品名 */
const DISCOUNT_LABEL = /値引|割引|クーポン/;
/** 品名ではなく数量・単価だけの文字列（例: 「2個 x 単149」「@149 x 2」） */
const QUANTITY_ONLY_LABEL = /^[\d@xX×*個点コ本枚袋単価\s¥\\Y,.()]*$/;

/**
 * 明細行を取り出す。
 * 行末の金額を金額、その手前を品名とする。「-」「▲」「値引」の行は負の金額にする。
 * 品名だけの行の次に数量・単価と金額の行が続く場合は、2 行で 1 つの明細とする
 */
export function parseReceiptItems(lines: string[]): ReceiptItem[] {
  const items: ReceiptItem[] = [];
  let pendingName: string | null = null;

  for (const line of lines) {
    const normalized = normalizeReceiptText(line);
    if (normalized === "") continue;
    const compact = normalized.replace(/\s/g, "");
    if (NOT_ITEM_LINE.test(compact)) {
      pendingName = null;
      continue;
    }

    const parsed = parseTrailingAmount(normalized);
    if (!parsed) {
      // 金額のない行は、次の行の品名の候補として覚えておく
      pendingName = compact.length >= 2 ? normalized : null;
      continue;
    }

    let name = parsed.label;
    if (name === "" || QUANTITY_ONLY_LABEL.test(name)) {
      if (!pendingName) continue;
      name = pendingName;
    }
    pendingName = null;

    const isDiscount = DISCOUNT_LABEL.test(name);
    const amount = isDiscount ? -Math.abs(parsed.amount) : parsed.amount;
    if (amount === 0) continue;
    items.push({ name: name.slice(0, RECEIPT_TEXT_MAX_LENGTH), amount });
  }

  return items;
}

/** 明細の金額の合計 */
export function sumReceiptItems(items: ReceiptItem[]): number {
  return items.reduce((sum, item) => sum + item.amount, 0);
}

/**
 * 枠ごとに読み取った文字列から、レシート 1 枚の読取り結果を作る。
 * 同じ種類の枠が複数あるときは、店名・日付・合計は最初に読み取れたもの、明細はすべてを順につなげる
 */
export function parseReceiptRegions(
  regions: ReceiptRegionText[]
): ReceiptParseResult {
  const result: ReceiptParseResult = {
    storeName: null,
    date: null,
    total: null,
    items: [],
  };

  for (const region of regions) {
    if (region.type === "store") {
      result.storeName ??= parseReceiptStoreName(region.lines);
    } else if (region.type === "date") {
      if (result.date === null) {
        for (const line of region.lines) {
          const date = parseReceiptDate(line);
          if (date) {
            result.date = date;
            break;
          }
        }
      }
    } else if (region.type === "total") {
      result.total ??= parseReceiptTotal(region.lines);
    } else {
      result.items.push(...parseReceiptItems(region.lines));
    }
  }

  return result;
}

/** 複数の矩形を囲む矩形 */
function unionBoxes(boxes: ReceiptBox[]): ReceiptBox {
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.width));
  const y1 = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** 矩形を外側に広げ、画像の範囲に収める */
function padBox(
  box: ReceiptBox,
  padding: number,
  imageWidth: number,
  imageHeight: number
): ReceiptBox {
  const x = Math.max(0, box.x - padding);
  const y = Math.max(0, box.y - padding);
  const right = Math.min(imageWidth, box.x + box.width + padding);
  const bottom = Math.min(imageHeight, box.y + box.height + padding);
  return { x, y, width: right - x, height: bottom - y };
}

/** 明細らしい行か（行末が金額で、品名があり、小計・合計などではない） */
function isItemLikeLine(text: string): boolean {
  const normalized = normalizeReceiptText(text);
  const compact = normalized.replace(/\s/g, "");
  if (NOT_ITEM_LINE.test(compact)) return false;
  if (parseReceiptDate(normalized)) return false;
  const parsed = parseTrailingAmount(normalized);
  return parsed !== null && parsed.amount !== 0;
}

/**
 * 画像全体を OCR した行（文字列と位置）から、店名・日付・明細・合計の読取り枠を推定する。
 * 推定できなかった種類の枠は返さない（利用者が手で追加する）
 */
export function detectReceiptRegions(
  lines: OcrLine[],
  imageWidth: number,
  imageHeight: number
): DetectedReceiptRegion[] {
  const sorted = lines
    .filter(
      (line) =>
        normalizeReceiptText(line.text) !== "" &&
        line.box.width > 0 &&
        line.box.height > 0
    )
    .sort((a, b) => a.box.y - b.box.y);
  if (sorted.length === 0) return [];

  const padding = Math.max(4, Math.round(imageWidth * 0.01));
  const regions: DetectedReceiptRegion[] = [];
  const pad = (box: ReceiptBox) =>
    padBox(box, padding, imageWidth, imageHeight);

  // 店名: 上から見て最初の、店名らしい行
  const storeIndex = sorted.findIndex(
    (line) => parseReceiptStoreName([line.text]) !== null
  );
  // 日付: 最初に日付が読み取れた行
  const dateIndex = sorted.findIndex(
    (line) => parseReceiptDate(line.text) !== null
  );

  // 合計: 「合計」などの行のうち優先度が最も高い行
  let totalIndex = -1;
  let totalPriority = 0;
  sorted.forEach((line, index) => {
    const priority = getTotalPriority(line.text);
    if (priority > totalPriority && parseTrailingAmount(line.text) !== null) {
      totalIndex = index;
      totalPriority = priority;
    }
  });

  // 明細: 見出し（店名・日付）より下、最初の「小計」「合計」より上にある、金額付きの行の範囲
  const summaryIndex = sorted.findIndex((line) =>
    /小計|合計/.test(normalizeReceiptText(line.text).replace(/\s/g, ""))
  );
  const rangeEnd = summaryIndex >= 0 ? summaryIndex : sorted.length;
  let rangeStart = 0;
  if (storeIndex >= 0 && storeIndex < rangeEnd) rangeStart = storeIndex + 1;
  if (dateIndex >= 0 && dateIndex < rangeEnd)
    rangeStart = Math.max(rangeStart, dateIndex + 1);

  let firstItem = -1;
  let lastItem = -1;
  for (let i = rangeStart; i < rangeEnd; i++) {
    if (isItemLikeLine(sorted[i].text)) {
      if (firstItem < 0) firstItem = i;
      lastItem = i;
    }
  }

  if (storeIndex >= 0)
    regions.push({ type: "store", box: pad(sorted[storeIndex].box) });
  if (dateIndex >= 0)
    regions.push({ type: "date", box: pad(sorted[dateIndex].box) });
  if (firstItem >= 0) {
    // 最初の明細が数量・単価だけの行なら、直前の品名だけの行も枠に含める
    const firstParsed = parseTrailingAmount(sorted[firstItem].text);
    const startsWithQuantity =
      firstParsed !== null &&
      (firstParsed.label === "" || QUANTITY_ONLY_LABEL.test(firstParsed.label));
    const from =
      startsWithQuantity && firstItem - 1 >= rangeStart
        ? firstItem - 1
        : firstItem;
    regions.push({
      type: "items",
      box: pad(
        unionBoxes(sorted.slice(from, lastItem + 1).map((line) => line.box))
      ),
    });
  }
  if (totalIndex >= 0)
    regions.push({ type: "total", box: pad(sorted[totalIndex].box) });

  return regions;
}
