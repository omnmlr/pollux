export type PaymentTranslationResult = {
  originalText: string;
  originalPurpose: string;
  translatedPurpose: string;
  recipientFacingContext: string;
  sourceLanguage: "en";
  targetLanguage: "es" | "en";
  isTranslated: boolean;
  status: "translated" | "preserved_untranslated" | "same_language";
  explanation: string;
  settlementSeparationNote: string;
};

const spanishSpeakingCountries = new Set([
  "argentina",
  "bolivia",
  "chile",
  "colombia",
  "costa rica",
  "cuba",
  "dominican republic",
  "ecuador",
  "el salvador",
  "guatemala",
  "honduras",
  "mexico",
  "nicaragua",
  "panama",
  "paraguay",
  "peru",
  "spain",
  "uruguay",
  "venezuela",
]);

const deterministicPhrases: Record<string, string> = {
  // Shipments & Deliveries
  "second shipment": "segundo envío",
  "the second shipment": "el segundo envío",
  "for the second shipment": "por el segundo envío",
  "for second shipment": "por el segundo envío",
  "first shipment": "primer envío",
  "the first shipment": "el primer envío",
  "for the first shipment": "por el primer envío",
  "for first shipment": "por el primer envío",
  "third shipment": "tercer envío",
  "final shipment": "envío final",
  "partial shipment": "envío parcial",
  "urgent shipment": "envío urgente",
  "shipment": "envío",
  "delivery": "entrega",
  "order fulfillment": "cumplimiento de pedido",
  "second order": "segundo pedido",
  "first order": "primer pedido",
  "order": "pedido",

  // Goods & Supplies
  "payment for goods": "pago por mercancías",
  "for goods": "por mercancías",
  "goods": "mercancías",
  "raw materials": "materias primas",
  "for raw materials": "por materias primas",
  "supplies": "suministros",
  "agricultural supplies": "insumos agrícolas",
  "equipment purchase": "compra de equipo",
  "equipment": "equipo",
  "inventory restock": "reabastecimiento de inventario",
  "inventory": "inventario",
  "spare parts": "repuestos",
  "parts": "repuestos",
  "packaging materials": "materiales de embalaje",
  "packaging": "embalaje",

  // Services & Fees
  "payment for services": "pago por servicios",
  "for services": "por servicios",
  "services": "servicios",
  "consulting services": "servicios de consultoría",
  "consulting fee": "honorarios de consultoría",
  "consulting": "consultoría",
  "maintenance": "mantenimiento",
  "inspection": "inspección",
  "freight": "flete",
  "logistics": "logística",
  "shipping fee": "tarifa de envío",
  "customs fee": "tarifa de aduanas",
  "customs clearance": "despacho de aduanas",

  // Invoices & Commercial milestones
  "invoice": "factura",
  "advance payment": "pago anticipado",
  "deposit": "depósito",
  "down payment": "pago inicial",
  "balance payment": "pago de saldo",
  "balance": "saldo",
  "contract milestone": "hito de contrato",
  "contract": "contrato",
};

export function isSpanishDestination(country: string): boolean {
  if (!country) return false;
  return spanishSpeakingCountries.has(country.trim().toLowerCase());
}

function cleanPurposeForLookup(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:]+$/, "")
    .replace(/\s+/g, " ");
}

export function translatePaymentContext(
  originalText: string,
  purpose: string,
  destinationCountry: string,
  forceSpanish = false,
): PaymentTranslationResult {
  const isSpanish = forceSpanish || isSpanishDestination(destinationCountry);
  const targetLanguage: "es" | "en" = isSpanish ? "es" : "en";
  const trimmedPurpose = purpose.trim();

  const separationNote =
    "Settlement data (amounts, asset codes, wallet addresses, and Stellar transaction hashes) are strictly excluded from translation.";

  if (!isSpanish) {
    return {
      originalText,
      originalPurpose: trimmedPurpose,
      translatedPurpose: trimmedPurpose,
      recipientFacingContext: trimmedPurpose || originalText,
      sourceLanguage: "en",
      targetLanguage,
      isTranslated: false,
      status: "same_language",
      explanation:
        "Destination corridor operates in English; original payment context preserved without translation.",
      settlementSeparationNote: separationNote,
    };
  }

  if (!trimmedPurpose) {
    return {
      originalText,
      originalPurpose: "",
      translatedPurpose: "",
      recipientFacingContext: originalText,
      sourceLanguage: "en",
      targetLanguage,
      isTranslated: false,
      status: "preserved_untranslated",
      explanation:
        "No specific payment purpose extracted; original text preserved for recipient context.",
      settlementSeparationNote: separationNote,
    };
  }

  const cleaned = cleanPurposeForLookup(trimmedPurpose);

  // 1. Direct dictionary match
  if (cleaned in deterministicPhrases) {
    const translated = deterministicPhrases[cleaned];
    return {
      originalText,
      originalPurpose: trimmedPurpose,
      translatedPurpose: translated,
      recipientFacingContext: translated,
      sourceLanguage: "en",
      targetLanguage: "es",
      isTranslated: true,
      status: "translated",
      explanation:
        `Deterministic commercial translation for ${destinationCountry || "Spanish"} recipient context.`,
      settlementSeparationNote: separationNote,
    };
  }

  // 2. Identifier patterns: "invoice #102", "order #45B", "shipment #3"
  const invoiceMatch = cleaned.match(
    /\b(invoice|order|shipment|delivery|contract)\s*#?\s*([a-z0-9_-]+)\b/i,
  );
  if (invoiceMatch) {
    const typeWord = invoiceMatch[1].toLowerCase();
    const id = invoiceMatch[2];
    const typeEs: Record<string, string> = {
      invoice: "factura",
      order: "pedido",
      shipment: "envío",
      delivery: "entrega",
      contract: "contrato",
    };
    const translated = `${typeEs[typeWord]} #${id}`;
    return {
      originalText,
      originalPurpose: trimmedPurpose,
      translatedPurpose: translated,
      recipientFacingContext: translated,
      sourceLanguage: "en",
      targetLanguage: "es",
      isTranslated: true,
      status: "translated",
      explanation:
        `Deterministic reference translation for ${destinationCountry || "Spanish"} recipient context; identifier #${id} preserved untranslated.`,
      settlementSeparationNote: separationNote,
    };
  }

  // 3. Composite pattern: "payment for <known phrase>"
  const paymentForMatch = cleaned.match(/^payment\s+for\s+(.+)$/i);
  if (paymentForMatch) {
    const subPhrase = paymentForMatch[1].trim();
    if (subPhrase in deterministicPhrases) {
      const translated = `pago por ${deterministicPhrases[subPhrase]}`;
      return {
        originalText,
        originalPurpose: trimmedPurpose,
        translatedPurpose: translated,
        recipientFacingContext: translated,
        sourceLanguage: "en",
        targetLanguage: "es",
        isTranslated: true,
        status: "translated",
        explanation:
          `Deterministic composite translation for ${destinationCountry || "Spanish"} recipient context.`,
        settlementSeparationNote: separationNote,
      };
    }
  }

  // 4. Safe fallback: unmapped phrases are preserved as-is without guessing
  return {
    originalText,
    originalPurpose: trimmedPurpose,
    translatedPurpose: trimmedPurpose,
    recipientFacingContext: trimmedPurpose,
    sourceLanguage: "en",
    targetLanguage: "es",
    isTranslated: false,
    status: "preserved_untranslated",
    explanation:
      "Original payment context preserved: no confident deterministic match found. Pollux will never invent an unverified translation.",
    settlementSeparationNote: separationNote,
  };
}
