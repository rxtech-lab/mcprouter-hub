"use client";

import { createContext, useContext } from "react";

export const PublicSettings = createContext({ mapboxToken: "", sandboxUrl: "/mcp-app-sandbox" });

export function usePublicSettings() {
  return useContext(PublicSettings);
}
