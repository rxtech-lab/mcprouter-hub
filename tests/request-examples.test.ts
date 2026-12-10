import { describe, expect, it } from "vitest";
import { curlGet, hongKongApiReferences, mcpRequestExample } from "@/lib/api-reference";
import { highlightCode } from "@/lib/code-highlight";

describe("highlighted request examples", () => {
  it("distinguishes shell arguments and the embedded JSON without changing the command", () => {
    const code = mcpRequestExample("https://example.com", "demo", {
      name: "find",
      arguments: { query: "Queen's Road", count: 2, active: true },
    });
    const tokens = highlightCode(code, "curl");
    expect(tokens.map(({ text }) => text).join("")).toBe(code);
    expect(tokens).toEqual(expect.arrayContaining([
      { text: "curl", kind: "command" },
      { text: "--data-binary", kind: "option" },
      { text: "$MCPROUTER_API_KEY", kind: "variable" },
      { text: '"query"', kind: "property" },
      { text: '"Queen\'\\\'\'s Road"', kind: "string" },
      { text: "2", kind: "literal" },
      { text: "true", kind: "literal" },
    ]));
  });

  it("preserves the URL, headers, and shell substitutions in publisher examples", () => {
    for (const reference of Object.values(hongKongApiReferences)) {
      if (!reference) continue;
      const code = curlGet(reference.upstream);
      const tokens = highlightCode(code, "curl");
      expect(tokens.map(({ text }) => text).join("")).toBe(code);
      expect(tokens).toContainEqual({ text: "'" + reference.upstream.url + "'", kind: "string" });
    }
  });
});
