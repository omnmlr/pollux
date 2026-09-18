export type RiskLevel = "Low" | "Moderate" | "High" | "Extreme";

export type RiskSignalCategory =
  | "urgency_coercive_language"
  | "amount_mismatch"
  | "unusually_large_amount"
  | "first_time_recipient"
  | "changed_beneficiary"
  | "duplicate_payment";

export type RiskSignalDetail = {
  category: RiskSignalCategory;
  name: string;
  detected: boolean;
  severity: "info" | "moderate" | "high";
  reason?: string;
};

export type RiskAnalysisResult = {
  level: RiskLevel;
  headline:
    | "No notable risk indicators"
    | "Review recommended"
    | "Risk indicators detected"
    | "Risk indicators detected — heightened review recommended";
  reasons: string[];
  reviewAction: string;
  signals: RiskSignalDetail[];
  checksSummary: {
    paymentContext: string;
    recipientSignals: string;
    amountConsistency: string;
    routeExposure: string;
  };
};

export type RiskEvaluationInput = {
  originalText: string;
  reviewedAmount: string;
  sourceCurrency: string;
  recipient: string;
  destinationCountry: string;
  purpose: string;
  railAmount?: string;
  initialParsedAmount?: string;
  priorPayments?: Array<{
    recipient: string;
    amount: string;
    purpose: string;
  }>;
};

const knownRepeatRecipients = new Set([
  "acme bolivia",
  "verified partner",
  "repeat supplier",
  "trusted vendor",
]);

const urgencyRegex =
  /\b(urgent|urgently|asap|immediately|right now|emergency|hurry|quick|rush|critical|instant|promptly|act fast|without delay|expires soon|time sensitive|immediate)\b/i;

function formatCurrency(val: string | number, currency = "NGN"): string {
  const num = typeof val === "string" ? Number(val.replace(/[\s,]/g, "")) : val;
  if (!Number.isFinite(num)) return String(val);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase() === "NGN" ? "NGN" : "USD",
    maximumFractionDigits: 0,
  }).format(num);
}

export function evaluateTransactionRisk(
  input: RiskEvaluationInput,
): RiskAnalysisResult {
  const {
    originalText,
    reviewedAmount,
    recipient,
    purpose,
    railAmount,
    initialParsedAmount,
    priorPayments = [],
  } = input;

  const numReviewedAmount = Number(reviewedAmount.replace(/[\s,]/g, ""));
  const numRailAmount = railAmount
    ? Number(railAmount.replace(/[\s,]/g, ""))
    : undefined;
  const numParsedAmount = initialParsedAmount
    ? Number(initialParsedAmount.replace(/[\s,]/g, ""))
    : undefined;

  const signals: RiskSignalDetail[] = [];
  const reasons: string[] = [];
  let score = 0;

  // 1. Urgency / coercive language
  const urgencyMatches: string[] = [];
  const textMatches = originalText.match(
    new RegExp(urgencyRegex.source, "gi"),
  );
  if (textMatches) {
    for (const match of textMatches) {
      if (!urgencyMatches.includes(match.toLowerCase())) {
        urgencyMatches.push(match.toLowerCase());
      }
    }
  }

  if (urgencyMatches.length > 0) {
    const termList = urgencyMatches.map((t) => `'${t}'`).join(", ");
    signals.push({
      category: "urgency_coercive_language",
      name: "Urgency / Coercive Language",
      detected: true,
      severity: "high",
      reason: `Urgency or time-pressure language detected in the payment request (${termList}). High-pressure requests may be intended to bypass standard verification.`,
    });
    reasons.push(
      `Urgency language identified (${termList}). Time-sensitive framing warrants independent validation.`,
    );
    score += 2;
  } else {
    signals.push({
      category: "urgency_coercive_language",
      name: "Urgency / Coercive Language",
      detected: false,
      severity: "info",
    });
  }

  // 2. Amount mismatch against reviewed intent or rail amount
  let hasAmountMismatch = false;
  let mismatchDescription = "";

  if (
    numParsedAmount !== undefined &&
    Number.isFinite(numParsedAmount) &&
    Number.isFinite(numReviewedAmount) &&
    numParsedAmount !== numReviewedAmount
  ) {
    hasAmountMismatch = true;
    mismatchDescription = `Parsed intent specified ${formatCurrency(numParsedAmount)}, but reviewed amount is ${formatCurrency(numReviewedAmount)}.`;
  } else if (
    numRailAmount !== undefined &&
    Number.isFinite(numRailAmount) &&
    Number.isFinite(numReviewedAmount) &&
    numRailAmount !== numReviewedAmount
  ) {
    hasAmountMismatch = true;
    mismatchDescription = `Reviewed intent specifies ${formatCurrency(numReviewedAmount)}, but rail input amount is ${formatCurrency(numRailAmount)}.`;
  }

  if (hasAmountMismatch) {
    signals.push({
      category: "amount_mismatch",
      name: "Amount Consistency",
      detected: true,
      severity: "high",
      reason: `Amount mismatch detected: ${mismatchDescription}`,
    });
    reasons.push(`Amount mismatch: ${mismatchDescription}`);
    score += 2;
  } else {
    signals.push({
      category: "amount_mismatch",
      name: "Amount Consistency",
      detected: false,
      severity: "info",
    });
  }

  // 3. Unusually large amount relative to demo context
  if (Number.isFinite(numReviewedAmount) && numReviewedAmount >= 5000000) {
    signals.push({
      category: "unusually_large_amount",
      name: "Corridor Volume",
      detected: true,
      severity: "high",
      reason: `Transfer amount (${formatCurrency(numReviewedAmount)}) is unusually large relative to standard demo corridor parameters (₦100,000–₦500,000).`,
    });
    reasons.push(
      `High-value corridor transfer (${formatCurrency(numReviewedAmount)}) approaches demonstration limits.`,
    );
    score += 2;
  } else if (
    Number.isFinite(numReviewedAmount) &&
    numReviewedAmount >= 2000000
  ) {
    signals.push({
      category: "unusually_large_amount",
      name: "Corridor Volume",
      detected: true,
      severity: "moderate",
      reason: `Transfer amount (${formatCurrency(numReviewedAmount)}) is substantially above typical commercial sample transactions.`,
    });
    reasons.push(
      `Elevated transfer amount (${formatCurrency(numReviewedAmount)}) requires verification of invoice terms.`,
    );
    score += 1;
  } else {
    signals.push({
      category: "unusually_large_amount",
      name: "Corridor Volume",
      detected: false,
      severity: "info",
    });
  }

  // 4. First-time recipient
  const cleanRecipient = recipient.trim().toLowerCase();
  const isRepeat =
    knownRepeatRecipients.has(cleanRecipient) ||
    priorPayments.some(
      (p) => p.recipient.trim().toLowerCase() === cleanRecipient,
    );

  if (cleanRecipient && !isRepeat) {
    signals.push({
      category: "first_time_recipient",
      name: "Recipient History",
      detected: true,
      severity: "info",
      reason: `First-time recipient: No prior transfer history recorded for '${recipient}'.`,
    });
    reasons.push(
      `First-time recipient: '${recipient}' has no prior completed payment history in this environment.`,
    );
    score += 1;
  } else {
    signals.push({
      category: "first_time_recipient",
      name: "Recipient History",
      detected: false,
      severity: "info",
    });
  }

  // 5. Duplicate reference / payment description
  const cleanPurpose = purpose.trim().toLowerCase();
  const isDuplicate =
    cleanPurpose &&
    priorPayments.some(
      (p) =>
        p.purpose.trim().toLowerCase() === cleanPurpose &&
        p.recipient.trim().toLowerCase() === cleanRecipient,
    );

  if (isDuplicate) {
    signals.push({
      category: "duplicate_payment",
      name: "Duplicate Payment Check",
      detected: true,
      severity: "moderate",
      reason: `Potential duplicate payment: An identical description ('${purpose}') and recipient was recorded previously.`,
    });
    reasons.push(
      `Possible duplicate payment: Identical description ('${purpose}') previously registered for this recipient.`,
    );
    score += 2;
  } else {
    signals.push({
      category: "duplicate_payment",
      name: "Duplicate Payment Check",
      detected: false,
      severity: "info",
    });
  }

  // Determine Level and Action
  let level: RiskLevel;
  let headline: RiskAnalysisResult["headline"];
  let reviewAction: string;

  if (score === 0 || (score === 1 && cleanRecipient && !isRepeat && numReviewedAmount < 2000000 && !hasAmountMismatch && urgencyMatches.length === 0)) {
    level = "Low";
    headline = "No notable risk indicators";
    reviewAction =
      "Review recipient destination and settlement parameters before initiating the transfer.";
    reasons.unshift(
      "Transfer amount is within normal corridor demonstration parameters.",
      "No high-pressure or coercive phrasing identified in the request.",
    );
  } else if (score <= 2 && urgencyMatches.length === 0 && !hasAmountMismatch) {
    level = "Moderate";
    headline = "Review recommended";
    reviewAction =
      "Confirm recipient identity and ensure invoice details match your purchase order.";
  } else if (score < 4) {
    level = "High";
    headline = "Risk indicators detected";
    reviewAction =
      "Pause and independently verify the payment request, recipient identity, and amount through a separate communication channel.";
  } else {
    level = "Extreme";
    headline = "Risk indicators detected — heightened review recommended";
    reviewAction =
      "Do not proceed until all inconsistencies, urgency claims, and beneficiary credentials have been independently validated via out-of-band contact.";
  }

  // Structured summary for checks list
  const checksSummary = {
    paymentContext:
      urgencyMatches.length > 0
        ? `Urgency detected (${urgencyMatches.join(", ")})`
        : "Standard commercial context (no urgency)",
    recipientSignals:
      cleanRecipient && !isRepeat
        ? "First-time counterparty (no prior history)"
        : "Recognized repeat counterparty",
    amountConsistency: hasAmountMismatch
      ? "Amount mismatch identified"
      : "Amount matches reviewed intent",
    routeExposure:
      numReviewedAmount >= 5000000
        ? `High-value transfer (${formatCurrency(numReviewedAmount)})`
        : numReviewedAmount >= 2000000
          ? `Elevated transfer (${formatCurrency(numReviewedAmount)})`
          : `Standard corridor volume (${formatCurrency(numReviewedAmount || 0)})`,
  };

  return {
    level,
    headline,
    reasons,
    reviewAction,
    signals,
    checksSummary,
  };
}
