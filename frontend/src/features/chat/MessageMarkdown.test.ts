import { describe, expect, it } from "vitest";
import { extractFirstUrl, parseInlineTokens, parseMarkdownBlocks } from "./markdownParser";

describe("MessageMarkdown parser", () => {
  it("splits fenced code blocks, blockquotes, and paragraphs", () => {
    const input = "Hello\n> quoted line\n```ts\nconst x = 1;\n```\nAfter";
    const blocks = parseMarkdownBlocks(input);

    expect(blocks).toEqual([
      { type: "paragraph", text: "Hello" },
      { type: "quote", lines: ["quoted line"] },
      { type: "code", lang: "ts", content: "const x = 1;" },
      { type: "paragraph", text: "After" },
    ]);
  });

  it("parses inline formatting, links, and mentions cleanly", () => {
    const tokens = parseInlineTokens(
      "Hi @alice, check **bold**, `code`, ~~old~~ and https://example.com/a.",
    );

    expect(tokens).toContainEqual({ type: "mention", value: "@alice" });
    expect(tokens).toContainEqual({ type: "bold", value: "bold" });
    expect(tokens).toContainEqual({ type: "code", value: "code" });
    expect(tokens).toContainEqual({ type: "strike", value: "old" });
    expect(tokens).toContainEqual({ type: "link", url: "https://example.com/a" });
  });

  it("extracts first URL outside fenced code blocks", () => {
    expect(extractFirstUrl("```\nhttps://ignored.example\n```\nSee https://chatwell.dev/docs.")).toBe(
      "https://chatwell.dev/docs",
    );
    expect(extractFirstUrl("No link here")).toBeNull();
  });
});
