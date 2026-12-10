import { highlightCode, type CodeLanguage } from "@/lib/code-highlight";
import { CopyIconButton } from "./copy-button";
import { cn } from "./cn";

const tokenColors = {
  command: "font-semibold text-primary",
  option: "text-tertiary",
  string: "text-teal-800 dark:text-teal-300",
  variable: "font-medium text-amber-900 dark:text-amber-300",
  property: "text-primary",
  literal: "text-amber-900 dark:text-amber-300",
};

export function CodeBlock({ code, label, what, wrap, language }: {
  code: string;
  label?: string;
  what?: string;
  wrap?: boolean;
  language?: CodeLanguage;
}) {
  return (
    <div className="relative rounded-sm bg-surface-container-highest">
      {label ? <div className="px-4 pr-12 pt-3 type-label-medium text-on-surface-variant">{label}</div> : null}
      <pre className={cn(
        "overflow-x-auto px-4 py-3 font-mono text-[13px] leading-5 text-on-surface",
        wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "pr-12",
      )}>
        <code>{language ? highlightCode(code, language).map(({ text, kind }, index) =>
          kind ? <span className={tokenColors[kind]} key={index}>{text}</span> : text,
        ) : code}</code>
      </pre>
      <div className="absolute top-1 right-1">
        <CopyIconButton value={code} what={what ?? label} />
      </div>
    </div>
  );
}
