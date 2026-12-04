// Snapvere by Brendigo
// Conservative local suggestions; never a guarantee of sensitive-text detection.
export function privacyKinds(text: string): string[] {
  const kinds: string[] = [];
  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text)) kinds.push("Email address");
  if (/\bhttps?:\/\/[^\s<>]+/i.test(text)) kinds.push("URL");
  if (/(?:\+?\d[\d ().-]{7,}\d)/.test(text)) kinds.push("Phone or numeric identifier");
  if (/\b(?:bearer\s+[a-z0-9._~-]{16,}|(?:api[_ -]?key|token|secret)\s*[:=]\s*[a-z0-9._~-]{12,})/i.test(text)) kinds.push("Access token");
  for (const match of text.matchAll(/(?:^|[^\d])((?:\d[ -]?){12,18}\d)(?!\d)/g)) {
    const digits = match[1].replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits)) continue;
    const sum = [...digits].reverse().reduce((total, value, i) => {
      const n = Number(value) * (i % 2 ? 2 : 1);
      return total + (n > 9 ? n - 9 : n);
    }, 0);
    if (sum % 10 === 0) { kinds.push("Possible card number"); break; }
  }
  return kinds;
}
