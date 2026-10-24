/**
 * 文中の URL をリンク化するための分割処理（課題の本文・コメントの表示用）
 */

export type LinkifySegment =
  | { type: "text"; value: string }
  | { type: "url"; value: string; href: string };

/**
 * http:// / https:// で始まり、ASCII の URL 用文字（RFC 3986 の unreserved・reserved と %）が続く部分。
 * 日本語・全角括弧・全角空白などが来たらそこで URL を終える
 */
const URL_PATTERN = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/gi;

/** URL の末尾にあれば URL に含めずテキスト側に戻す句読点 */
const TRAILING_PUNCTUATION = new Set([
  ".",
  ",",
  "!",
  "?",
  ":",
  ";",
  "'",
  '"',
  ")",
  "]",
]);

function countChar(value: string, char: string): number {
  let count = 0;
  for (const c of value) if (c === char) count++;
  return count;
}

/**
 * URL 末尾の句読点を取り除く。
 * 閉じ括弧は、URL 内の開き括弧より多い分だけ取り除く（「(https://example.com/a)」の「)」は外し、
 * 「https://ja.wikipedia.org/wiki/Foo_(bar)」の「)」は URL に含める）
 */
function trimTrailingPunctuation(url: string): string {
  let end = url.length;
  while (end > 0) {
    const last = url[end - 1];
    if (!TRAILING_PUNCTUATION.has(last)) break;
    if (last === ")" || last === "]") {
      const open = last === ")" ? "(" : "[";
      const head = url.slice(0, end);
      if (countChar(head, open) >= countChar(head, last)) break;
    }
    end--;
  }
  return url.slice(0, end);
}

/** URL として解釈でき、http: / https: のものか */
function isLinkableUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * テキストを通常テキストと URL のセグメントに分割する。
 * 改行・空白はテキストとしてそのまま残す（whitespace-pre-wrap の表示を崩さない）。
 * リンクにできない部分はテキストとして返し、隣り合うテキストは 1 つにまとめる
 */
export function splitTextWithUrls(text: string): LinkifySegment[] {
  const segments: LinkifySegment[] = [];
  const pushText = (value: string) => {
    if (!value) return;
    const last = segments[segments.length - 1];
    if (last?.type === "text") last.value += value;
    else segments.push({ type: "text", value });
  };

  let cursor = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index;
    const url = trimTrailingPunctuation(match[0]);
    pushText(text.slice(cursor, start));
    if (isLinkableUrl(url)) {
      segments.push({ type: "url", value: url, href: url });
    } else {
      pushText(url);
    }
    cursor = start + url.length;
  }
  pushText(text.slice(cursor));
  return segments;
}
