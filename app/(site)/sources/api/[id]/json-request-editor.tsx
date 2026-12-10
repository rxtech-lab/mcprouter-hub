"use client";

import { editor } from "monaco-editor/editor";
import "monaco-editor/features/register.all";
import "monaco-editor/languages/features/json/register";
import { useEffect, useRef, useState } from "react";

globalThis.MonacoEnvironment ??= {
  getWorker(_id, label) {
    if (label === "json") {
      return new Worker(new URL("monaco-editor/languages/features/json/json.worker.js", import.meta.url), { type: "module" });
    }
    return new Worker(new URL("monaco-editor/editor/editor.worker.js", import.meta.url), { type: "module" });
  },
};

export default function JsonRequestEditor({ label, defaultValue, readOnly, onChange }: {
  label: string;
  defaultValue: string;
  readOnly: boolean;
  onChange: (value: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<editor.IStandaloneCodeEditor>(null);
  const [initialValue] = useState(defaultValue);

  useEffect(() => {
    if (!hostRef.current) return;
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const theme = () => dark.matches ? "vs-dark" : "vs";
    const model = editor.createModel(initialValue, "json");
    model.updateOptions({ tabSize: 2, insertSpaces: true });
    const instance = editor.create(hostRef.current, {
      model,
      theme: theme(),
      minimap: { enabled: false },
      automaticLayout: true,
      fontSize: 13,
      lineHeight: 20,
      lineNumbersMinChars: 2,
      padding: { top: 10, bottom: 10 },
      folding: false,
      renderLineHighlight: "none",
      scrollBeyondLastLine: false,
      wordWrap: "on",
      tabFocusMode: true,
      scrollbar: { alwaysConsumeMouseWheel: false },
    });
    instanceRef.current = instance;
    const subscription = model.onDidChangeContent(() => onChange(model.getValue()));
    const applyTheme = () => editor.setTheme(theme());
    dark.addEventListener("change", applyTheme);
    return () => {
      dark.removeEventListener("change", applyTheme);
      subscription.dispose();
      instanceRef.current = null;
      instance.dispose();
      model.dispose();
    };
  }, [initialValue, onChange]);

  useEffect(() => {
    instanceRef.current?.updateOptions({ ariaLabel: label, readOnly });
  }, [label, readOnly]);

  return <div ref={hostRef} className="h-36 min-w-0 overflow-hidden rounded-xs border border-outline focus-within:border-primary" />;
}
