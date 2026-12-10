type TokenKind = "command" | "option" | "string" | "variable" | "property" | "literal";
type Token = { text: string; kind?: TokenKind };

export type CodeLanguage = "curl" | "json";

const jsonToken = /("(?:\\[\s\S]|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b)/g;
const curlToken = /('(?:[^']|'\\'')*'|"(?:\\[\s\S]|[^"\\])*"|^curl(?=\s|$)|--?[\w-]+(?=\s|$))/gm;

function highlightJson(code: string): Token[] {
  return code.split(jsonToken).map((text, index, parts) => {
    if (index % 2 === 0) return { text };
    if (!text.startsWith('"')) return { text, kind: "literal" };
    return { text, kind: /^\s*:/.test(parts[index + 1]) ? "property" : "string" };
  });
}

function highlightCurl(code: string): Token[] {
  return code.split(curlToken).flatMap<Token>((text, index) => {
    if (index % 2 === 0) return [{ text }];
    if (text.startsWith('"')) {
      return text.split(/(\$[A-Za-z_]\w*)/g).map((part, index) => ({ text: part, kind: index % 2 ? "variable" : "string" }));
    }
    if (text.startsWith("'")) return [{ text, kind: "string" }];
    return [{ text, kind: text === "curl" ? "command" : "option" }];
  });
}

/** The reference samples are generated cURL commands with an optional trailing JSON body. */
export function highlightCode(code: string, language: CodeLanguage): Token[] {
  if (language === "json") return highlightJson(code);
  const payloadArgument = "--data-binary '";
  const payload = code.indexOf("\n  " + payloadArgument);
  if (payload === -1 || !code.endsWith("'")) return highlightCurl(code);
  const quote = payload + 3 + payloadArgument.length - 1;
  return [
    ...highlightCurl(code.slice(0, quote)),
    { text: "'", kind: "string" },
    ...highlightJson(code.slice(quote + 1, -1)),
    { text: "'", kind: "string" },
  ];
}
