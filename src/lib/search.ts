import { Product } from "./types";

/**
 * Calculates the Damerau-Levenshtein distance between two strings,
 * including adjacent character transpositions (e.g. "mycaer" -> "mycare").
 */
export function damerauLevenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const d: number[][] = [];
  for (let i = 0; i <= la; i++) {
    d[i] = [];
    d[i][0] = i;
  }
  for (let j = 0; j <= lb; j++) {
    d[0][j] = j;
  }

  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,       // deletion
        d[i][j - 1] + 1,       // insertion
        d[i - 1][j - 1] + cost // substitution
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); // transposition
      }
    }
  }

  return d[la][lb];
}

/**
 * Normalizes text: lowercase, strip accents/diacritics, keep letters/digits/spaces
 */
export function normalizeText(text?: string | null): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Strips all spaces and special characters for compound/spaceless comparisons
 * (e.g. "My Care" -> "mycare", "Face Wash" -> "facewash")
 */
export function stripSpaces(text?: string | null): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Checks if a search term matches a target word with typo tolerance (Fuzzy Match)
 */
export function isWordFuzzyMatch(
  queryTerm: string,
  targetWord: string
): { isMatch: boolean; dist: number; prefix?: boolean } {
  if (queryTerm === targetWord) {
    return { isMatch: true, dist: 0 };
  }

  const qLen = queryTerm.length;
  const tLen = targetWord.length;

  // Prefix match (e.g. "sha" matches "shampoo", "radi" matches "radiance")
  if (qLen >= 3 && targetWord.startsWith(queryTerm)) {
    return { isMatch: true, dist: 0, prefix: true };
  }

  // Max typo allowance based on word length
  let maxDist = 0;
  if (qLen <= 3) {
    maxDist = 0; // Short words must match exactly or prefix
  } else if (qLen <= 5) {
    maxDist = 1; // 1 typo allowed for 4-5 letter words (e.g. "strax" -> "streax", "whal" -> "wahl")
  } else if (qLen <= 8) {
    maxDist = 2; // 2 typos for 6-8 letter words (e.g. "shmapoo" -> "shampoo")
  } else {
    maxDist = 3; // 3 typos for 9+ letter words
  }

  if (Math.abs(qLen - tLen) > maxDist) {
    return { isMatch: false, dist: 99 };
  }

  // First letter should match for words <= 6 chars to avoid false positives (e.g. "care" vs "bare")
  if (qLen <= 6 && queryTerm[0] !== targetWord[0]) {
    // Common phonetic swaps exception: c vs k (e.g. "iconic" vs "ikonic")
    const isPhonetic =
      (queryTerm[0] === "c" && targetWord[0] === "k") ||
      (queryTerm[0] === "k" && targetWord[0] === "c");
    if (!isPhonetic) {
      return { isMatch: false, dist: 99 };
    }
  }

  const dist = damerauLevenshtein(queryTerm, targetWord);
  if (dist <= maxDist) {
    return { isMatch: true, dist };
  }

  return { isMatch: false, dist };
}

/**
 * Powerful Smart Fuzzy Search & Scoring Engine:
 * - Tolerates merged words without spaces (e.g. "mycare" matches "My Care", "facewash" matches "Face Wash")
 * - Tolerates typos / spelling mistakes (e.g. "mycaer", "strax", "whal", "shmapoo")
 * - Multi-term matching across Name, Brand, Category, Subcategory, Tags, and Description
 * - Strict relevance scoring so exact matches rank highest
 */
export function scoreAndFilterProducts(
  products: Product[],
  rawQuery?: string | null
): Product[] {
  if (!rawQuery || !rawQuery.trim()) {
    return products;
  }

  const queryNorm = normalizeText(rawQuery);
  const queryNoSpace = stripSpaces(rawQuery);
  const queryTerms = queryNorm.split(/\s+/).filter(Boolean);

  if (!queryNoSpace || queryTerms.length === 0) {
    return products;
  }

  const scored: { product: Product; score: number }[] = [];

  for (const p of products) {
    const pNameNorm = normalizeText(p.name || "");
    const pNameNoSpace = stripSpaces(p.name || "");
    const pBrandNorm = normalizeText(p.brand || "");
    const pBrandNoSpace = stripSpaces(p.brand || "");
    const pCatNorm = normalizeText(p.category || "");
    const pSubcatNorm = normalizeText(p.subcategory || "");
    const pTagsNorm = normalizeText(
      Array.isArray(p.tags) ? p.tags.join(" ") : (p.tags || "")
    );
    const pDescNorm = normalizeText(p.description || "");

    // Build word list for fuzzy matching
    const targetWords = Array.from(
      new Set(
        `${pNameNorm} ${pBrandNorm} ${pCatNorm} ${pSubcatNorm} ${pTagsNorm}`
          .split(/\s+/)
          .filter((w) => w.length >= 2)
      )
    );

    // Include spaceless compound versions in word list (e.g. "mycare", "facewash")
    if (pBrandNoSpace) targetWords.push(pBrandNoSpace);
    if (pSubcatNorm) targetWords.push(stripSpaces(pSubcatNorm));

    let score = 0;
    let matchedTermsCount = 0;

    // --------------------------------------------------
    // 1. Spaceless Compound / Brand Matching
    // --------------------------------------------------
    if (pBrandNoSpace === queryNoSpace) {
      score += 300; // Perfect brand match (e.g. "mycare" on "My Care")
    } else if (pBrandNoSpace.startsWith(queryNoSpace)) {
      score += 240; // Brand prefix (e.g. "streax" on "Streax Professional")
    } else if (pBrandNoSpace.includes(queryNoSpace)) {
      score += 180;
    } else {
      const fuzzyBrand = isWordFuzzyMatch(queryNoSpace, pBrandNoSpace);
      if (fuzzyBrand.isMatch) {
        score += Math.max(120, 180 - fuzzyBrand.dist * 30); // Typo in brand (e.g. "mycaer", "strax")
      }
    }

    if (pNameNoSpace === queryNoSpace) {
      score += 280;
    } else if (pNameNoSpace.startsWith(queryNoSpace)) {
      score += 220;
    } else if (pNameNoSpace.includes(queryNoSpace)) {
      score += 160;
    }

    // --------------------------------------------------
    // 2. Term-by-Term Matching (Exact, Prefix & Typo Fuzzy)
    // --------------------------------------------------
    for (const term of queryTerms) {
      let termMatched = false;
      let bestTermScore = 0;

      // Brand exact check
      if (pBrandNorm.includes(term)) {
        termMatched = true;
        bestTermScore = Math.max(bestTermScore, 80);
      } else if (pBrandNoSpace.includes(term)) {
        termMatched = true;
        bestTermScore = Math.max(bestTermScore, 70);
      }

      // Name exact check
      if (pNameNorm.includes(term)) {
        termMatched = true;
        bestTermScore = Math.max(bestTermScore, 60);
      } else if (pNameNoSpace.includes(term)) {
        termMatched = true;
        bestTermScore = Math.max(bestTermScore, 50);
      }

      // Category / Subcategory / Tags check
      if (pSubcatNorm.includes(term) || pCatNorm.includes(term)) {
        termMatched = true;
        bestTermScore = Math.max(bestTermScore, 40);
      }
      if (pTagsNorm.includes(term)) {
        termMatched = true;
        bestTermScore = Math.max(bestTermScore, 30);
      }
      if (pDescNorm.includes(term)) {
        termMatched = true;
        bestTermScore = Math.max(bestTermScore, 15);
      }

      // Fuzzy matching against all product words
      if (!termMatched) {
        for (const word of targetWords) {
          const fuzzy = isWordFuzzyMatch(term, word);
          if (fuzzy.isMatch) {
            termMatched = true;
            const fuzzyScore = fuzzy.prefix
              ? 35
              : Math.max(15, 30 - fuzzy.dist * 10);
            bestTermScore = Math.max(bestTermScore, fuzzyScore);
            break;
          }
        }
      }

      if (termMatched) {
        matchedTermsCount++;
        score += bestTermScore;
      }
    }

    // --------------------------------------------------
    // 3. Qualification & Relevance Filtering
    // --------------------------------------------------
    const isMultiTerm = queryTerms.length > 1;
    const allTermsMatched = matchedTermsCount === queryTerms.length;
    const enoughTermsMatched =
      isMultiTerm && matchedTermsCount >= Math.ceil(queryTerms.length * 0.66);

    const qualifies = score >= 120 || allTermsMatched || enoughTermsMatched;

    if (qualifies) {
      if (p.isBestseller) score += 5;
      if (p.isFeatured) score += 3;
      if (p.inStock) score += 2;
      scored.push({ product: p, score });
    }
  }

  // Sort by relevance score descending
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.product);
}
