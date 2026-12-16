import { protectCodeTokens, restoreCodeTokens } from "./widget-cleaner.js";

/**
 * Clean up LaTeX math formulas by unescaping common markdown parser artifacts.
 * @param {string} latex - Raw LaTeX math string
 * @returns {string} Cleaned LaTeX math
 */
export function cleanLatexMath(latex) {
  if (!latex || typeof latex !== "string") return "";
  return latex
    .replace(/\\\\([a-zA-Z]+)/g, "\\$1")
    .replace(/\\([_\][*])/g, "$1");
}

/**
 * Standardize LaTeX math delimiters in markdown text.
 * Converts LaTeX bracket delimiters (\[...\] and \(...\)) to standard markdown
 * math delimiters ($$...$$ and $...$) while protecting code blocks, inline code,
 * escaped dollars (\$), and currency spans ($50 and $100).
 *
 * @param {string} text - Input text/markdown
 * @returns {string} Text with normalized LaTeX math delimiters
 */
export function normalizeLatexMath(text) {
  if (!text || typeof text !== "string") return "";

  const { masked, placeholders: codePlaceholders } = protectCodeTokens(text);
  const mathPlaceholders = [];
  let tokenCounter = 0;

  // 1. Protect existing display math ($$ ... $$)
  let processed = masked.replace(/\$\$([\s\S]*?)\$\$/g, (_, math) => {
    const id = `@@MATH_DISPLAY_${tokenCounter++}@@`;
    mathPlaceholders.push({ id, content: `$$${cleanLatexMath(math)}$$` });
    return id;
  });

  // 2. Protect existing inline math ($ ... $), skipping escaped \$, whitespace-bounded currency, and trailing digits ($50 and $100)
  processed = processed.replace(
    /(^|[^\\])\$([^\s$\n](?:[^$\n]*?[^\s$\n])?)\$(?!\d)/g,
    (match, prefix, math) => {
      // Skip plain currency-like spans such as "$5 and $10" or "$50-$100"
      if (/^\d[\d,.\s]*(?:and|or|to|-|–)\s*$/i.test(math)) {
        return match;
      }
      const id = `@@MATH_INLINE_${tokenCounter++}@@`;
      mathPlaceholders.push({ id, content: `$${cleanLatexMath(math)}$` });
      return `${prefix}${id}`;
    },
  );

  // 3. Convert display math: \[ ... \] or \\[ ... \\]
  processed = processed.replace(
    /\\{1,2}\[((?:(?!(?:(?:\n|^)\s*\\{1,2}\[|\\{1,2}\[\s))[\s\S])+?)\\{1,2}\]/g,
    (_, math) => `$$${cleanLatexMath(math).trim()}$$`,
  );

  // 4. Convert inline math: \( ... \) or \\( ... \\)
  processed = processed.replace(
    /\\{1,2}\(((?:(?!(?:\\{1,2}\())[\s\S])+?)\\{1,2}\)/g,
    (_, math) => `$${cleanLatexMath(math).trim()}$`,
  );

  // 5. Collapse excessive blank lines outside protected blocks
  processed = processed.replace(/\n{3,}/g, "\n\n");

  // 6. Restore math and code tokens in reverse order
  for (let i = mathPlaceholders.length - 1; i >= 0; i--) {
    const { id, content } = mathPlaceholders[i];
    processed = processed.replace(id, () => content);
  }
  return restoreCodeTokens(processed, codePlaceholders);
}
