export type PaymentIntent = {
  originalText: string;
  amount: string;
  sourceCurrency: string;
  recipient: string;
  destinationCountry: string;
  purpose: string;
};

const countries = [
  "Argentina",
  "Bolivia",
  "Brazil",
  "Chile",
  "Colombia",
  "Ghana",
  "Kenya",
  "Mexico",
  "Nigeria",
  "Peru",
  "South Africa",
];

const countryPattern = countries
  .sort((a, b) => b.length - a.length)
  .map((country) => country.replace(/\s+/g, "\\s+"))
  .join("|");

function cleanPhrase(value: string) {
  return value
    .trim()
    .replace(/^(?:my|the|a|an)\s+/i, "")
    .replace(/[,.!?]+$/, "")
    .trim();
}

function cleanRecipient(value: string) {
  const recipient = cleanPhrase(value);
  return /^(?:₦|\d|NGN\b|USD\b|USDC\b|BOB\b)/i.test(recipient) ? "" : recipient;
}

function normalizeAmount(value: string, suffix = "") {
  const numeric = Number(value.replace(/[\s,]/g, ""));
  if (!Number.isFinite(numeric)) return "";
  const multiplier =
    suffix.toLowerCase() === "m" ? 1_000_000 : suffix ? 1_000 : 1;
  return String(numeric * multiplier);
}

function extractAmountAndCurrency(text: string) {
  const prefixed = [
    { currency: "NGN", pattern: /₦\s*([\d][\d,.]*)(?:\s*([km]))?/i },
    { currency: "NGN", pattern: /\bNGN\s*([\d][\d,.]*)(?:\s*([km]))?/i },
    { currency: "USD", pattern: /\bUSD\s*([\d][\d,.]*)(?:\s*([km]))?/i },
    { currency: "USDC", pattern: /\bUSDC\s*([\d][\d,.]*)(?:\s*([km]))?/i },
    { currency: "BOB", pattern: /\bBOB\s*([\d][\d,.]*)(?:\s*([km]))?/i },
  ];

  for (const candidate of prefixed) {
    const match = text.match(candidate.pattern);
    if (match) {
      return {
        amount: normalizeAmount(match[1], match[2]),
        sourceCurrency: candidate.currency,
      };
    }
  }

  const suffixed = text.match(
    /([\d][\d,.]*)(?:\s*([km]))?\s*(NGN|USD|USDC|BOB)\b/i,
  );
  if (suffixed) {
    return {
      amount: normalizeAmount(suffixed[1], suffixed[2]),
      sourceCurrency: suffixed[3].toUpperCase(),
    };
  }

  return { amount: "", sourceCurrency: "" };
}

export function parsePaymentIntent(input: string): PaymentIntent {
  const originalText = input.trim();
  const amountAndCurrency = extractAmountAndCurrency(originalText);
  const destinationMatch = originalText.match(
    new RegExp(`\\b(?:in|to)\\s+(${countryPattern})\\b`, "i"),
  );
  const recipientMatch = originalText.match(
    new RegExp(
      `\\bpay\\s+(?:my\\s+|the\\s+|a\\s+|an\\s+)?(.+?)(?=\\s+(?:in|to)\\s+(?:${countryPattern})\\b|\\s+(?:₦|NGN|USD|USDC|BOB)\\b|\\s+for\\b|[,.!?]|$)`,
      "i",
    ),
  );
  const purposeMatch = originalText.match(/\bfor\s+(.+?)(?:[.!?]|$)/i);

  return {
    originalText,
    amount: amountAndCurrency.amount,
    sourceCurrency: amountAndCurrency.sourceCurrency,
    recipient: recipientMatch ? cleanRecipient(recipientMatch[1]) : "",
    destinationCountry: destinationMatch
      ? (countries.find(
          (country) =>
            country.toLowerCase() ===
            destinationMatch[1].replace(/\s+/g, " ").toLowerCase(),
        ) ?? cleanPhrase(destinationMatch[1]))
      : "",
    purpose: purposeMatch ? cleanPhrase(purposeMatch[1]) : "",
  };
}
