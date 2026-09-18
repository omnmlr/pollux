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
    | "No elevated risk indicators"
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
  const textMatches = originalText.match(new RegExp(urgencyRegex.source, "gi"));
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
      reason: `Urgency or time-pressure language was detected in the payment request (${termList}). Time pressure can reduce review time, so the request should be checked independently.`,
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
  let amountChangeType: "reviewed_parser_change" | "rail_mismatch" | null =
    null;
  let mismatchDescription = "";

  if (
    numParsedAmount !== undefined &&
    Number.isFinite(numParsedAmount) &&
    Number.isFinite(numReviewedAmount) &&
    numParsedAmount !== numReviewedAmount
  ) {
    hasAmountMismatch = true;
    amountChangeType = "reviewed_parser_change";
    mismatchDescription = `The reviewed amount changed from the parser's initial extraction (${formatCurrency(numParsedAmount)} to ${formatCurrency(numReviewedAmount)}).`;
  } else if (
    numRailAmount !== undefined &&
    Number.isFinite(numRailAmount) &&
    Number.isFinite(numReviewedAmount) &&
    numRailAmount !== numReviewedAmount
  ) {
    hasAmountMismatch = true;
    amountChangeType = "rail_mismatch";
    mismatchDescription = `Reviewed intent specifies ${formatCurrency(numReviewedAmount)}, but rail input amount is ${formatCurrency(numRailAmount)}.`;
  }

  if (hasAmountMismatch) {
    signals.push({
      category: "amount_mismatch",
      name: "Amount Consistency",
      detected: true,
      severity: amountChangeType === "rail_mismatch" ? "high" : "moderate",
      reason: `Amount consistency check: ${mismatchDescription}`,
    });
    reasons.push(`Amount review needed: ${mismatchDescription}`);
    score += amountChangeType === "rail_mismatch" ? 2 : 1;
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
      reason: `Transfer amount (${formatCurrency(numReviewedAmount)}) exceeds the local demo's heightened-review threshold of ₦5,000,000.`,
    });
    reasons.push(
      `The amount (${formatCurrency(numReviewedAmount)}) triggers the local demo's heightened-review rule.`,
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
      reason: `Transfer amount (${formatCurrency(numReviewedAmount)}) exceeds the local demo's review threshold of ₦2,000,000.`,
    });
    reasons.push(
      `The amount (${formatCurrency(numReviewedAmount)}) triggers the local demo's additional-review rule.`,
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
  const isRepeat = priorPayments.some(
    (p) => p.recipient.trim().toLowerCase() === cleanRecipient,
  );

  if (cleanRecipient && !isRepeat) {
    signals.push({
      category: "first_time_recipient",
      name: "Recipient History",
      detected: true,
      severity: "info",
      reason: `No prior completed payment history was supplied for '${recipient}' in this demo session.`,
    });
    reasons.push(
      `Recipient history was not supplied for '${recipient}', so the recipient details should be reviewed.`,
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

  if (
    score === 0 ||
    (score === 1 &&
      cleanRecipient &&
      !isRepeat &&
      numReviewedAmount < 2000000 &&
      !hasAmountMismatch &&
      urgencyMatches.length === 0)
  ) {
    level = "Low";
    headline = "No elevated risk indicators";
    reviewAction =
      "Review recipient destination and settlement parameters before initiating the transfer.";
    reasons.unshift(
      "Transfer amount is within normal corridor demonstration parameters.",
      "No high-pressure or coercive phrasing identified in the request.",
    );
  } else if (
    score <= 2 &&
    urgencyMatches.length === 0 &&
    amountChangeType !== "rail_mismatch"
  ) {
    level = "Moderate";
    headline = "Review recommended";
    reviewAction =
      "Review the listed signals and confirm recipient and invoice details before proceeding.";
  } else if (score < 4) {
    level = "High";
    headline = "Risk indicators detected";
    reviewAction =
      "Pause and independently verify the listed payment details through a separate communication channel before proceeding.";
  } else {
    level = "Extreme";
    headline = "Risk indicators detected — heightened review recommended";
    reviewAction =
      "Pause the demo and independently review each listed signal before proceeding.";
  }

  // Structured summary for checks list
  const checksSummary = {
    paymentContext:
      urgencyMatches.length > 0
        ? `Urgency detected (${urgencyMatches.join(", ")})`
        : "Standard commercial context (no urgency)",
    recipientSignals:
      cleanRecipient && !isRepeat
        ? "No prior history supplied for this recipient"
        : "Prior recipient history supplied",
    amountConsistency:
      amountChangeType === "reviewed_parser_change"
        ? "Reviewed amount differs from initial extraction"
        : amountChangeType === "rail_mismatch"
          ? "Rail amount differs from reviewed intent"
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
