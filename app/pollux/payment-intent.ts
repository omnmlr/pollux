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
  "Benin",
  "Bolivia",
  "Brazil",
  "Cameroon",
  "Canada",
  "Chile",
  "China",
  "Colombia",
  "Cote d'Ivoire",
  "Egypt",
  "France",
  "Germany",
  "Ghana",
  "India",
  "Italy",
  "Ivory Coast",
  "Japan",
  "Kenya",
  "Mexico",
  "Morocco",
  "Nigeria",
  "Peru",
  "Rwanda",
  "Senegal",
  "South Africa",
  "Spain",
  "Tanzania",
  "Togo",
  "Uganda",
  "United Arab Emirates",
  "United Kingdom",
  "United States",
  "Zambia",
  "Zimbabwe",
];

const countryAliases: Record<string, string> = {
  usa: "United States",
  us: "United States",
  uk: "United Kingdom",
  uae: "United Arab Emirates",
};

const allCountryTokens = [...countries, ...Object.keys(countryAliases)];

const countryPattern = allCountryTokens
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

const businessRecipients: Record<string, string> = {
  supplier: "supplier",
  supply: "supplier",
  suppler: "supplier",
  vendor: "vendor",
  vender: "vendor",
  merchant: "merchant",
  merchent: "merchant",
  contractor: "contractor",
  contracter: "contractor",
};

function cleanRecipient(value: string) {
  const cleaned = cleanPhrase(value);
  if (!cleaned) return "";

  // Reject currencies, digits, or non-recipient words
  if (/^(?:₦|\$|\d|NGN\b|USD\b|USDC\b|BOB\b|naira\b|money\b)/i.test(cleaned)) {
    return "";
  }

  // Reject if it's a known country or alias
  const lower = cleaned.toLowerCase();
  if (
    countries.some((c) => c.toLowerCase() === lower) ||
    lower in countryAliases
  ) {
    return "";
  }

  // Normalize business recipient
  if (lower in businessRecipients) {
    return businessRecipients[lower];
  }

  return cleaned;
}

const numberWords: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const magnitudeWords: Record<string, number> = {
  hundred: 100,
  thousand: 1_000,
  million: 1_000_000,
};

function parseNumberWords(text: string): number | null {
  const words = text.toLowerCase().trim().split(/\s+/);
  let total = 0;
  let current = 0;
  let foundAny = false;

  for (const word of words) {
    if (word === "and") continue;
    if (word in numberWords) {
      current += numberWords[word];
      foundAny = true;
    } else if (word in magnitudeWords) {
      const mult = magnitudeWords[word];
      if (mult === 100) {
        current = (current || 1) * 100;
      } else {
        current = (current || 1) * mult;
        total += current;
        current = 0;
      }
      foundAny = true;
    } else {
      return null;
    }
  }

  if (!foundAny) return null;
  return total + current;
}

function normalizeAmount(value: string, suffix = "") {
  const numeric = Number(value.replace(/[\s,]/g, ""));
  if (!Number.isFinite(numeric)) return "";
  const multiplier =
    suffix.toLowerCase() === "m" ? 1_000_000 : suffix ? 1_000 : 1;
  return String(numeric * multiplier);
}

function normalizeCurrency(code: string) {
  const upper = code.trim().toUpperCase();
  if (upper === "₦" || upper === "NAIRA" || upper === "NGN") return "NGN";
  if (upper === "$" || upper === "USD") return "USD";
  if (upper === "USDC") return "USDC";
  if (upper === "BOB") return "BOB";
  return upper;
}

function extractAmountAndCurrency(text: string) {
  // 1. Symbol prefix: ₦150,000, $50, ₦ 75,000
  const symbolPrefix = text.match(/(₦|\$)\s*([\d][\d,.]*)(?:\s*([km]))?\b/i);
  if (symbolPrefix) {
    return {
      amount: normalizeAmount(symbolPrefix[2], symbolPrefix[3]),
      sourceCurrency: normalizeCurrency(symbolPrefix[1]),
    };
  }

  // 2. Word currency prefix: NGN 150000, naira 500, USD 100
  const wordPrefix = text.match(
    /\b(NGN|naira|USD|USDC|BOB)\s+([\d][\d,.]*)(?:\s*([km]))?\b/i,
  );
  if (wordPrefix) {
    return {
      amount: normalizeAmount(wordPrefix[2], wordPrefix[3]),
      sourceCurrency: normalizeCurrency(wordPrefix[1]),
    };
  }

  // 3. Suffix: 500 naira, 150000 NGN, 75,000 NGN, 100 USD
  const suffixed = text.match(
    /([\d][\d,.]*)(?:\s*([km]))?\s*(₦|\bNGN\b|\bnaira\b|\bUSD\b|\bUSDC\b|\bBOB\b)/i,
  );
  if (suffixed) {
    return {
      amount: normalizeAmount(suffixed[1], suffixed[2]),
      sourceCurrency: normalizeCurrency(suffixed[3]),
    };
  }

  // 4. Word numbers: "five hundred naira", "naira five hundred"
  const numberWordToken =
    "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|and)";
  const wordNumberSuffixRegex = new RegExp(
    `\\b((?:${numberWordToken}\\s+)+)(₦|\\bNGN\\b|\\bnaira\\b|\\bUSD\\b|\\bUSDC\\b|\\bBOB\\b)\\b`,
    "i",
  );
  const wordNumSuffixMatch = text.match(wordNumberSuffixRegex);
  if (wordNumSuffixMatch) {
    const parsed = parseNumberWords(wordNumSuffixMatch[1]);
    if (parsed !== null) {
      return {
        amount: String(parsed),
        sourceCurrency: normalizeCurrency(wordNumSuffixMatch[2]),
      };
    }
  }

  const wordNumberPrefixRegex = new RegExp(
    `\\b(NGN|naira|USD|USDC|BOB)\\s+((?:${numberWordToken}\\s*)+)\\b`,
    "i",
  );
  const wordNumPrefixMatch = text.match(wordNumberPrefixRegex);
  if (wordNumPrefixMatch) {
    const parsed = parseNumberWords(wordNumPrefixMatch[2]);
    if (parsed !== null) {
      return {
        amount: String(parsed),
        sourceCurrency: normalizeCurrency(wordNumPrefixMatch[1]),
      };
    }
  }

  return { amount: "", sourceCurrency: "" };
}

function resolveCountry(name: string): string {
  const normalized = name.replace(/\s+/g, " ").toLowerCase();
  if (normalized in countryAliases) {
    return countryAliases[normalized];
  }
  const matched = countries.find(
    (country) => country.toLowerCase() === normalized,
  );
  return matched ?? cleanPhrase(name);
}

export function parsePaymentIntent(input: string): PaymentIntent {
  const originalText = input.trim();
  const amountAndCurrency = extractAmountAndCurrency(originalText);

  // Destination country matching
  // First check "in <Country>"
  const inCountryMatch = originalText.match(
    new RegExp(`\\bin\\s+(${countryPattern})\\b`, "i"),
  );
  let destinationCountry = "";
  if (inCountryMatch) {
    destinationCountry = resolveCountry(inCountryMatch[1]);
  } else {
    // Check "to <Country>" only if it's directly to that country
    const toCountryMatch = originalText.match(
      new RegExp(`\\bto\\s+(${countryPattern})\\b`, "i"),
    );
    if (toCountryMatch) {
      destinationCountry = resolveCountry(toCountryMatch[1]);
    }
  }

  // Recipient matching
  // Candidate 1: after "to" or "with"
  const toRecipientMatch = originalText.match(
    new RegExp(
      `\\b(?:to|with)\\s+(?:my\\s+|the\\s+|a\\s+|an\\s+)?(.+?)(?=\\s+in\\s+(?:${countryPattern})\\b|\\s+for\\b|\\s+(?:₦|\\$|NGN\\b|USD\\b|USDC\\b|BOB\\b|naira\\b|\\d)|[,.!?]|$)`,
      "i",
    ),
  );

  // Candidate 2: after payment verb (pay, send, transfer, settle)
  const verbRecipientMatch = originalText.match(
    new RegExp(
      `\\b(?:pay|send|transfer|settle)\\s+(?:with\\s+)?(?:my\\s+|the\\s+|a\\s+|an\\s+)?(.+?)(?=\\s+(?:in|to)\\s+(?:${countryPattern})\\b|\\s+(?:to|with)\\b|\\s+(?:₦|\\$|NGN\\b|USD\\b|USDC\\b|BOB\\b|naira\\b|\\d|money\\b)|\\s+for\\b|[,.!?]|$)`,
      "i",
    ),
  );

  let recipient = "";
  if (toRecipientMatch) {
    recipient = cleanRecipient(toRecipientMatch[1]);
  }
  if (!recipient && verbRecipientMatch) {
    recipient = cleanRecipient(verbRecipientMatch[1]);
  }

  // Purpose matching
  let purpose = "";
  const purposeMatch = originalText.match(
    new RegExp(
      `\\bfor\\s+(.+?)(?=\\s+(?:in|to)\\s+(?:${countryPattern})\\b|\\s+(?:₦|\\$|NGN\\b|USD\\b|USDC\\b|BOB\\b|naira\\b)|[,.!?]|$)`,
      "i",
    ),
  );

  if (purposeMatch) {
    purpose = cleanPhrase(purposeMatch[1]);
  } else {
    // Check business purpose vocabulary terms if not preceded by "for"
    const directPurposeMatch = originalText.match(
      /\b((?:invoice|shipment|order|delivery)\s*#?\s*[a-zA-Z0-9]+|goods)\b/i,
    );
    if (directPurposeMatch) {
      const candidate = cleanPhrase(directPurposeMatch[1]);
      if (candidate !== recipient && candidate !== destinationCountry) {
        purpose = candidate;
      }
    }
  }

  return {
    originalText,
    amount: amountAndCurrency.amount,
    sourceCurrency: amountAndCurrency.sourceCurrency,
    recipient,
    destinationCountry,
    purpose,
  };
}
