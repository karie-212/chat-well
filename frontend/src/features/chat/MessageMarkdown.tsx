import { Check, Copy } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { parseInlineTokens, parseMarkdownBlocks } from "./markdownParser";

function CodeBlock({ lang, content }: { lang: string; content: string }) {
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    navigator.clipboard?.writeText(content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="my-1.5 overflow-hidden rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-neutral-50)]">
      <div className="flex items-center justify-between border-b border-[var(--color-border-subtle)] px-3 py-1 text-[11px] text-[var(--color-text-muted)]">
        <span className="font-mono uppercase">{lang || "code"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-text-secondary)] transition hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-primary)]"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? "Đã chép" : "Sao chép"}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12.5px] leading-[1.5] text-[var(--color-text-primary)]">
        <code>{content}</code>
      </pre>
    </div>
  );
}

function renderInlineNodes(text: string): ReactNode[] {
  return parseInlineTokens(text).map((token, idx) => {
    switch (token.type) {
      case "code":
        return (
          <code
            key={idx}
            className="rounded-[4px] border border-[var(--color-border-subtle)] bg-[var(--color-neutral-100)] px-1.5 py-0.5 font-mono text-[12.5px] text-[var(--color-text-primary)]"
          >
            {token.value}
          </code>
        );
      case "bold":
        return (
          <strong key={idx} className="font-semibold">
            {token.value}
          </strong>
        );
      case "italic":
        return (
          <em key={idx} className="italic">
            {token.value}
          </em>
        );
      case "strike":
        return (
          <del key={idx} className="line-through opacity-75">
            {token.value}
          </del>
        );
      case "link":
        return (
          <a
            key={idx}
            href={token.url}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-[var(--color-action-primary)] underline decoration-[var(--color-action-primary)]/40 underline-offset-2 hover:decoration-[var(--color-action-primary)]"
          >
            {token.url}
          </a>
        );
      case "mention":
        return (
          <span
            key={idx}
            className="rounded-[4px] bg-[var(--color-brand-soft)] px-1 py-0.5 font-medium text-[var(--color-brand-soft-fg)]"
          >
            {token.value}
          </span>
        );
      default:
        return <Fragment key={idx}>{token.value}</Fragment>;
    }
  });
}

function renderLinesWithBreaks(text: string): ReactNode {
  const lines = text.split("\n");
  return lines.map((line, i) => (
    <Fragment key={i}>
      {renderInlineNodes(line)}
      {i < lines.length - 1 && <br />}
    </Fragment>
  ));
}

interface MessageMarkdownProps {
  body: string;
  edited?: boolean;
}

export function MessageMarkdown({ body, edited = false }: MessageMarkdownProps) {
  const blocks = parseMarkdownBlocks(body);

  return (
    <div className="space-y-1 break-words text-[14px] leading-[1.55] text-[var(--color-text-primary)]">
      {blocks.map((block, idx) => {
        const isLast = idx === blocks.length - 1;
        const editedBadge =
          edited && isLast ? (
            <span className="ml-1.5 text-[11px] text-[var(--color-text-muted)]">(đã sửa)</span>
          ) : null;

        if (block.type === "code") {
          return (
            <div key={idx}>
              <CodeBlock lang={block.lang} content={block.content} />
              {editedBadge}
            </div>
          );
        }

        if (block.type === "quote") {
          return (
            <blockquote
              key={idx}
              className="my-1 border-l-[3px] border-[var(--color-border-focus)] bg-[var(--color-neutral-50)] py-1 pr-2.5 pl-3 text-[13.5px] text-[var(--color-text-secondary)]"
            >
              {renderLinesWithBreaks(block.lines.join("\n"))}
              {editedBadge}
            </blockquote>
          );
        }

        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderLinesWithBreaks(block.text)}
            {editedBadge}
          </p>
        );
      })}
    </div>
  );
}
