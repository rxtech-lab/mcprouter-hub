"use client";

import { useState } from "react";
import { ToolModeField } from "@/components/tool-mode-dialog";
import type { ToolMode } from "@/db/schema";

/**
 * Lets the user pick how the app sees tools before allowing it: every tool by name, or only
 * search_tools, read_tool and use_tool. Sent with the form as `tool-mode` (the radio's own name).
 */
export function ToolModeChoice({ initial }: { initial: ToolMode }) {
  const [mode, setMode] = useState<ToolMode>(initial);
  return <ToolModeField value={mode} onChange={(next) => setMode(next ?? initial)} />;
}
