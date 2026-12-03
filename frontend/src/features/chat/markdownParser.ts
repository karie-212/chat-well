export type MarkdownBlock =
  | { type: "code"; lang: string; content: string }
  | { type: "quote"; lines: string[] }
  | { type: "paragraph"; text: string };

export type InlineToken =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "bold"; value: string }
  | { type: "italic"; value: string }
  | { type: "strike"; value: string }
  | { type: "link"; url: string }
  | { type: "mention"; value: string };

const URL_REGEX = /https?:\/\/[^\s<>()]+/g;
const TRAILING_PUNCTUATION = /[.,!?:;)\]}]+$/;

function trimUrlPunctuation(raw: string): { url: string; trailing: string } {
  const match = raw.match(TRAILING_PUNCTUATION);
  if (!match) return { url: raw, trailing: "" };
  const trailing = match[0];
  return { url: raw.slice(0, raw.length - trailing.length), trailing };
}

export function parseMarkdownBlocks(input: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const fenceRegex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;

  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(input)) !== null) {
    if (match.index > cursor) {
      pushTextAndQuoteBlocks(input.slice(cursor, match.index), blocks);
    }
    const lang = (match[1] ?? "").trim();
    const content = (match[2] ?? "").replace(/\n$/, "");
    blocks.push({ type: "code", lang, content });
    cursor = match.index + match[0].length;
  }

  if (cursor < input.length) {
    pushTextAndQuoteBlocks(input.slice(cursor), blocks);
  }

  return blocks;
}

function pushTextAndQuoteBlocks(chunk: string, blocks: MarkdownBlock[]) {
  const lines = chunk.split("\n");
  let quoteBuf: string[] = [];
  let paraBuf: string[] = [];

  const flushQuote = () => {
    if (quoteBuf.length > 0) {
      blocks.push({ type: "quote", lines: quoteBuf });
      quoteBuf = [];
    }
  };
  const flushPara = () => {
    const joined = paraBuf.join("\n").replace(/^\n+|\n+$/g, "");
    if (joined.length > 0) {
      blocks.push({ type: "paragraph", text: joined });
    }
    paraBuf = [];
  };

  for (const line of lines) {
    if (/^>\s?/.test(line)) {
      flushPara();
      quoteBuf.push(line.replace(/^>\s?/, ""));
    } else {
      flushQuote();
      paraBuf.push(line);
    }
  }
  flushQuote();
  flushPara();
}

export function parseInlineTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern =
    /(`[^`\n]+`)|(https?:\/\/[^\s<>()]+)|(\*\*[^*\n]+\*\*)|(~~[^~\n]+~~)|(\*[^*\n]+\*)|((?:^|[\s(])[@#][\p{L}\p{N}_.-]{1,40})/gu;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const full = match[0];
    const start = match.index;

    if (match[6]) {
      const prefixLen = full.startsWith("@") || full.startsWith("#") ? 0 : 1;
      const before = text.slice(lastIndex, start + prefixLen);
      if (before) tokens.push({ type: "text", value: before });
      tokens.push({ type: "mention", value: full.slice(prefixLen) });
      lastIndex = start + full.length;
      continue;
    }

    if (start > lastIndex) {
      tokens.push({ type: "text", value: text.slice(lastIndex, start) });
    }

    if (match[1]) {
      tokens.push({ type: "code", value: full.slice(1, -1) });
    } else if (match[2]) {
      const { url, trailing } = trimUrlPunctuation(full);
      if (url.length > "https://".length) {
        tokens.push({ type: "link", url });
      } else {
        tokens.push({ type: "text", value: url });
      }
      if (trailing) {
        tokens.push({ type: "text", value: trailing });
      }
    } else if (match[3]) {
      tokens.push({ type: "bold", value: full.slice(2, -2) });
    } else if (match[4]) {
      tokens.push({ type: "strike", value: full.slice(2, -2) });
    } else if (match[5]) {
      tokens.push({ type: "italic", value: full.slice(1, -1) });
    }

    lastIndex = start + full.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: "text", value: text.slice(lastIndex) });
  }
  return tokens;
}

export function extractFirstUrl(body: string): string | null {
  const blocks = parseMarkdownBlocks(body);
  for (const block of blocks) {
    if (block.type === "code") continue;
    const text = block.type === "quote" ? block.lines.join("\n") : block.text;
    const matches = text.match(URL_REGEX);
    if (matches && matches.length > 0) {
      const { url } = trimUrlPunctuation(matches[0]);
      if (url.startsWith("http://") || url.startsWith("https://")) {
        return url;
      }
    }
  }
  return null;
}
