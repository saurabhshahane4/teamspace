"use client";

import type { ReactNode } from "react";
import { isBigEmoji } from "@/lib/messages/big-emoji";
import { type Block, type Inline, parseMessage } from "@/lib/messages/format";
import { CodeBlock } from "./code-block";
import { MentionChip, useMentionView, type MentionView } from "./mentions";

/**
 * A message body as React elements (AC-47, handoff §2 Code, Mention). Built from the tree of
 * `parseMessage`: text nodes, mention chips and the subset's elements only, never HTML (security
 * rule 7), so typed markup shows as typed. `suffix` ("(edited)") goes inside the last paragraph.
 */
export function MessageBody({ body, suffix }: { body: string; suffix?: ReactNode }) {
  const view = useMentionView();
  // AC-96: only 1 to 3 emoji: the same text, larger. Screen readers read it as usual.
  if (isBigEmoji(body))
    return (
      <p data-big-emoji className="whitespace-pre-wrap">
        <span className="emoji-big">{body.trim()}</span>
        {suffix}
      </p>
    );
  const blocks = parseMessage(body);
  const last = blocks.at(-1);
  return (
    <>
      {blocks.map((block, index) => (
        <BlockView
          key={index}
          block={block}
          view={view}
          suffix={block === last && block.type === "paragraph" ? suffix : undefined}
        />
      ))}
      {suffix && last?.type !== "paragraph" && <p>{suffix}</p>}
    </>
  );
}

function BlockView({
  block,
  view,
  suffix,
}: {
  block: Block;
  view: MentionView | null;
  suffix?: ReactNode;
}) {
  switch (block.type) {
    case "paragraph":
      return (
        <p className="whitespace-pre-wrap">
          <Inlines nodes={block.children} view={view} />
          {suffix}
        </p>
      );
    case "quote":
      return (
        <blockquote className="border-l-2 border-ink-muted pl-300 whitespace-pre-wrap text-ink-muted">
          <Inlines nodes={block.children} view={view} />
        </blockquote>
      );
    case "code":
      // AC-102: language label, Copy, and highlighting from tokens (never HTML).
      return <CodeBlock text={block.text} lang={block.lang} />;
    case "list": {
      const items = block.items.map((item, index) => (
        <li key={index}>
          <Inlines nodes={item} view={view} />
        </li>
      ));
      return block.ordered ? (
        <ol start={block.start === 1 ? undefined : block.start} className="list-decimal pl-500">
          {items}
        </ol>
      ) : (
        <ul className="list-disc pl-500">{items}</ul>
      );
    }
  }
}

function Inlines({ nodes, view }: { nodes: Inline[]; view: MentionView | null }) {
  return (
    <>
      {nodes.map((node, index) => {
        switch (node.type) {
          case "text":
            return node.text;
          case "mention":
            return <MentionChip key={index} userId={node.userId} view={view} />;
          case "bold":
            return (
              <strong key={index}>
                <Inlines nodes={node.children} view={view} />
              </strong>
            );
          case "italic":
            return (
              <em key={index}>
                <Inlines nodes={node.children} view={view} />
              </em>
            );
          case "strike":
            return (
              <s key={index}>
                <Inlines nodes={node.children} view={view} />
              </s>
            );
          case "code":
            return (
              <code key={index} className="code rounded-sm bg-ink-muted/15 px-050">
                {node.text}
              </code>
            );
          case "link":
            return (
              <a
                key={index}
                href={node.href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="text-link underline underline-offset-2"
              >
                {node.text}
              </a>
            );
        }
      })}
    </>
  );
}
