import type { PollarClient } from "@pollar/core";
import type { SigningDiagnostic } from "./x402-signing-diagnostics";

const NETWORK = "stellar:testnet";
const USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const PAY_TO = "GC4Q5TWWXI7IHN6DYCBEKCOWJWCKY4JE2NLKLU5SE3YL44IUUFPKUOPC";
const RESOURCE = "https://nirium-agent.fly.dev/api/v1/premium/market";
export const INTELLIGENCE_ENDPOINT = "/api/pollux/intelligence";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid x402 response object.");
  }
  return value as Record<string, unknown>;
}

function decodeHeader(value: string | null): Record<string, unknown> {
  if (!value) throw new Error("Missing x402 payment evidence header.");
  return record(JSON.parse(atob(value)));
}

export function validateChallenge(header: string | null) {
  const challenge = decodeHeader(header);
  if (
    challenge.x402Version !== 2 ||
    record(challenge.resource).url !== RESOURCE ||
    !Array.isArray(challenge.accepts) ||
    challenge.accepts.length !== 1
  ) {
    throw new Error("Unexpected Nirium x402 challenge; no payment authorized.");
  }
  const terms = record(challenge.accepts[0]);
  if (
    terms.network !== NETWORK ||
    terms.scheme !== "exact" ||
    terms.asset !== USDC ||
    terms.payTo !== PAY_TO ||
    terms.amount !== "500000" ||
    record(terms.extra).areFeesSponsored !== true
  ) {
    throw new Error(
      "Nirium terms changed: only 0.05 USDC on Stellar Testnet with sponsored fees is permitted.",
    );
  }
}

export function readIntelligence(data: unknown, receiptHeader: string | null) {
  const receipt = decodeHeader(receiptHeader);
  if (
    receipt.success !== true ||
    receipt.network !== NETWORK ||
    typeof receipt.transaction !== "string" ||
    !/^[a-f0-9]{64}$/i.test(receipt.transaction)
  ) {
    throw new Error(
      "Nirium returned no confirmed Testnet payment receipt. Payment status is unknown; check your wallet before retrying.",
    );
  }
  const body = record(data);

  // Nirium market state can be nested under .market or at the top level
  const market =
    body.market && typeof body.market === "object" && !Array.isArray(body.market)
      ? (body.market as Record<string, unknown>)
      : body;

  const baseFee =
    typeof market.baseFee === "number"
      ? market.baseFee
      : typeof body.baseFee === "number"
        ? body.baseFee
        : null;

  const xlmPrice =
    typeof market.xlmPrice === "number"
      ? market.xlmPrice
      : typeof body.xlmPrice === "number"
        ? body.xlmPrice
        : null;

  const cetesRate =
    typeof market.cetesRate === "number"
      ? market.cetesRate
      : typeof body.cetesRate === "number"
        ? body.cetesRate
        : null;

  const soroswapPoolDepth =
    typeof market.soroswapPoolDepth === "number"
      ? market.soroswapPoolDepth
      : typeof body.soroswapPoolDepth === "number"
        ? body.soroswapPoolDepth
        : null;

  const sdexSpread =
    typeof market.sdexSpread === "number"
      ? market.sdexSpread
      : typeof body.sdexSpread === "number"
        ? body.sdexSpread
        : null;

  const rawNetworkConditions =
    typeof body.networkConditions === "string"
      ? body.networkConditions
      : typeof (body.enriched as Record<string, unknown> | undefined)?.networkConditions === "string"
        ? String((body.enriched as Record<string, unknown>).networkConditions)
        : null;

  const rawFeeAlert =
    typeof body.feeAlert === "string"
      ? body.feeAlert
      : typeof (body.enriched as Record<string, unknown> | undefined)?.feeAlert === "string"
        ? String((body.enriched as Record<string, unknown>).feeAlert)
        : null;

  // Genuine Nirium response must provide either baseFee, xlmPrice, or explicit conditions
  if (baseFee === null && xlmPrice === null && rawNetworkConditions === null) {
    throw new Error(
      `x402 payment ${receipt.transaction} settled, but the protected market response has an unexpected format. Do not pay again to fix this.`,
    );
  }

  const network =
    typeof body.network === "string"
      ? body.network
      : typeof market.network === "string"
        ? market.network
        : "testnet";

  const timestamp =
    typeof body.timestamp === "string"
      ? body.timestamp
      : typeof market.timestamp === "string"
        ? market.timestamp
        : new Date().toISOString();

  const tickers = Array.isArray(body.tickers)
    ? (body.tickers as Array<Record<string, unknown>>)
        .filter((t) => t && typeof t.symbol === "string")
        .map((t) => ({
          symbol: String(t.symbol),
          price: typeof t.price === "number" ? t.price : null,
          change24h: typeof t.change24h === "number" ? t.change24h : null,
          network: typeof t.network === "string" ? t.network : undefined,
        }))
    : [];

  const networkConditions =
    rawNetworkConditions ??
    (baseFee !== null
      ? baseFee <= 100
        ? `Nominal network fee pressure (${baseFee} stroops base fee). Stellar Testnet operating normally.`
        : `Elevated network fee pressure (${baseFee} stroops base fee).`
      : "Stellar Testnet market conditions active.");

  const feeAlert =
    rawFeeAlert ??
    (baseFee !== null && baseFee > 500
      ? `High base fee detected: ${baseFee} stroops`
      : "Base fee nominal · no congestion");

  return {
    hash: receipt.transaction,
    network,
    timestamp,
    receivedAt: new Date().toISOString(),
    baseFee,
    xlmPrice,
    cetesRate,
    soroswapPoolDepth,
    sdexSpread,
    tickers,
    networkConditions,
    feeAlert,
  };
}

export type PaidIntelligence = ReturnType<typeof readIntelligence>;

export async function fetchPaidIntelligence(
  pollar: PollarClient,
  report: (event: SigningDiagnostic) => void = () => {},
) {
  const auth = pollar.getAuthState();
  if (
    pollar.getNetwork() !== "testnet" ||
    auth.step !== "authenticated" ||
    !auth.verified
  ) {
    throw new Error("A verified Pollar Testnet session is required.");
  }
  const walletAddress = auth.session.wallet.address;
  if (!walletAddress || !/^G[A-Z2-7]{55}$/.test(walletAddress)) {
    throw new Error(
      "This x402 integration requires a connected classic Stellar Testnet wallet.",
    );
  }
  const assertSession = () => {
    const current = pollar.getAuthState();
    if (
      pollar.getNetwork() !== "testnet" ||
      current.step !== "authenticated" ||
      !current.verified ||
      current.session.wallet.address !== walletAddress
    ) {
      throw new Error("Pollar wallet or network changed. x402 stopped.");
    }
  };
  const { createNiriumAdapter, createPollarSigner } =
    await import("nirium-pollar-adapter");
  const { inspectAuthEntry, signWithDiagnostics } =
    await import("./x402-signing-diagnostics");
  let signingPayload = "";
  const signer = createPollarSigner(
    {
      getAuthState: () => pollar.getAuthState(),
      signAuthEntry: async (entryXdr, options) => {
        assertSession();
        try {
          const entry = await inspectAuthEntry(
            signingPayload,
            entryXdr,
            options.validUntilLedger,
            walletAddress,
          );
          report({
            stage: "Unsigned authorization passed to Pollar",
            data: entry,
          });
        } catch {
          report({
            stage: "Authorization inspection",
            data: {
              error:
                "Could not decode the authorization for diagnostics; it is passed to Pollar unchanged.",
            },
          });
        }
        return signWithDiagnostics(pollar, entryXdr, options, report);
      },
    },
    { network: NETWORK },
  );
  let challenged = false;
  let signed = false;
  const nirium = createNiriumAdapter({
    network: NETWORK,
    signer: {
      address: walletAddress,
      signAuthEntry: async (...args) => {
        assertSession();
        if (!challenged || signed)
          throw new Error("Only one reviewed x402 authorization is permitted.");
        signed = true;
        signingPayload = args[0];
        report({
          stage: "Nirium SEP-43 signing call",
          data: {
            walletAddress,
            network: pollar.getNetwork(),
            options: args[1],
          },
        });
        return signer.signAuthEntry(...args);
      },
    },
    fetchImpl: async (input, init) => {
      assertSession();
      const url = input instanceof Request ? input.url : String(input);
      if (url !== new URL(INTELLIGENCE_ENDPOINT, window.location.origin).href)
        throw new Error("Unexpected x402 request URL.");
      const response = await fetch(input, {
        ...init,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(95_000),
      });
      if (response.status === 402) {
        if (signed)
          throw new Error(
            `Nirium rejected the signed retry (HTTP 402): ${(await response.text()).slice(0, 1500)}. Check your wallet before retrying.`,
          );
        validateChallenge(response.headers.get("payment-required"));
        challenged = true;
      }
      return response;
    },
  });
  const response = await nirium.x402Fetch(INTELLIGENCE_ENDPOINT);
  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `Nirium HTTP ${response.status}: ${body.slice(0, 1500)}. If signing occurred, check your wallet before retrying.`,
    );
  }
  if (!challenged || !signed)
    throw new Error(
      "No genuine x402 challenge/signing occurred; this response is not paid intelligence.",
    );
  return readIntelligence(
    await response.json(),
    response.headers.get("payment-response"),
  );
}
