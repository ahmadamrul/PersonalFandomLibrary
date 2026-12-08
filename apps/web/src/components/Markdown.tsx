import type { ReactNode } from "react";

/**
 * Renderer markdown minimal yang aman — tanpa dangerouslySetInnerHTML.
 * Mendukung heading (#, ##, ###), list tak berurut (- / *), list berurut
 * (1.), paragraf, dan inline **bold**, *italic*, `code`, [label](url).
 * URL hanya diizinkan http(s) atau path relatif; sisanya dirender sebagai teks.
 */

function isSafeHref(href: string): boolean {
  return href.startsWith("http://") || href.startsWith("https://") || href.startsWith("/");
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  // Tokenisasi inline: **bold**, *italic*, `code`, [label](url).
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  const parts = text.split(pattern).filter((part) => part !== "");
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    const bold = /^\*\*([^*]+)\*\*$/.exec(part);
    if (bold?.[1]) return <strong key={key}>{bold[1]}</strong>;
    const italic = /^\*([^*]+)\*$/.exec(part);
    if (italic?.[1]) return <em key={key}>{italic[1]}</em>;
    const code = /^`([^`]+)`$/.exec(part);
    if (code?.[1]) {
      return (
        <code
          key={key}
          className="rounded bg-muted px-1 py-0.5 text-[0.85em] font-mono"
        >
          {code[1]}
        </code>
      );
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link?.[1] && link[2]) {
      const href = link[2];
      if (isSafeHref(href)) {
        return (
          <a
            key={key}
            href={href}
            target={href.startsWith("http") ? "_blank" : undefined}
            rel={href.startsWith("http") ? "noreferrer" : undefined}
            className="text-accent underline underline-offset-2"
          >
            {link[1]}
          </a>
        );
      }
      return <span key={key}>{link[1]}</span>;
    }
    return <span key={key}>{part}</span>;
  });
}

type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "paragraph"; text: string };

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
      paragraph = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading?.[1] && heading[2]) {
      flushParagraph();
      blocks.push({
        kind: "heading",
        level: heading[1].length as 1 | 2 | 3,
        text: heading[2],
      });
      i += 1;
      continue;
    }
    const unordered = /^[-*]\s+(.+)$/.exec(trimmed);
    const ordered = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (unordered || ordered) {
      flushParagraph();
      const items: string[] = [];
      const orderedList = Boolean(ordered);
      while (i < lines.length) {
        const itemLine = (lines[i] ?? "").trim();
        const u = /^[-*]\s+(.+)$/.exec(itemLine);
        const o = /^\d+\.\s+(.+)$/.exec(itemLine);
        if (orderedList && o?.[1]) {
          items.push(o[1]);
          i += 1;
        } else if (!orderedList && u?.[1]) {
          items.push(u[1]);
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ kind: "list", ordered: orderedList, items });
      continue;
    }
    if (trimmed === "") {
      flushParagraph();
      i += 1;
      continue;
    }
    paragraph.push(trimmed);
    i += 1;
  }
  flushParagraph();
  return blocks;
}

export default function Markdown({ content }: { content: string }) {
  const blocks = parseBlocks(content);
  if (blocks.length === 0) {
    return <p className="text-sm text-[rgb(var(--color-text-muted))]">—</p>;
  }
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      {blocks.map((block, index) => {
        if (block.kind === "heading") {
          if (block.level === 1) {
            return (
              <h2 key={index} className="text-xl font-bold tracking-tight">
                {renderInline(block.text, `h1-${index}`)}
              </h2>
            );
          }
          if (block.level === 2) {
            return (
              <h3 key={index} className="text-lg font-semibold">
                {renderInline(block.text, `h2-${index}`)}
              </h3>
            );
          }
          return (
            <h4 key={index} className="text-base font-semibold">
              {renderInline(block.text, `h3-${index}`)}
            </h4>
          );
        }
        if (block.kind === "list") {
          const ListTag = block.ordered ? "ol" : "ul";
          return (
            <ListTag
              key={index}
              className={
                block.ordered ? "list-decimal space-y-1 pl-5" : "list-disc space-y-1 pl-5"
              }
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{renderInline(item, `li-${index}-${itemIndex}`)}</li>
              ))}
            </ListTag>
          );
        }
        return <p key={index}>{renderInline(block.text, `p-${index}`)}</p>;
      })}
    </div>
  );
}
