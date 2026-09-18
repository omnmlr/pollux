"use client";

import { useRef, useState } from "react";
import { usePollar } from "@pollar/react";
import {
  fetchPaidIntelligence,
  type PaidIntelligence,
} from "./x402-intelligence";
import styles from "./pollux.module.css";
import type { SigningDiagnostic } from "./x402-signing-diagnostics";

export function X402Intelligence({ disabled }: { disabled: boolean }) {
  const { getClient, isAuthenticated, verified, network, wallet } = usePollar();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<PaidIntelligence | null>(null);
  const [error, setError] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [payer, setPayer] = useState("");
  const [diagnostics, setDiagnostics] = useState<SigningDiagnostic[]>([]);

  async function buyContext() {
    if (disabled || inFlight.current || attempted) return;
    inFlight.current = true;
    setAttempted(true);
    setPending(true);
    setError("");
    setPayer(wallet?.address ?? "");
    try {
      setResult(
        await fetchPaidIntelligence(getClient(), (event) => {
          setDiagnostics((previous) => [...previous, event]);
        }),
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "x402 request failed.",
      );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <div
      className={`${styles.intelligenceSubpanel} ${styles.x402Panel}`}
      aria-label="Optional paid intelligence"
    >
      <div className={styles.intelligenceSubpanelTop}>
        <strong>Optional market context · x402</strong>
        <span className={styles.previewTag}>Testnet · 0.05 USDC</span>
      </div>
      <p className={styles.notice}>
        Pollux can make a separate 0.05 Testnet USDC payment to unlock current
        Stellar market and network context. It does not verify the supplier,
        price NGN, or start your transfer. No payment request text is sent.
      </p>
      <button
        type="button"
        className={`${styles.continueRailAction} ${styles.x402Action}`}
        disabled={
          disabled ||
          pending ||
          attempted ||
          !isAuthenticated ||
          !verified ||
          network !== "testnet"
        }
        onClick={buyContext}
      >
        {pending
          ? "Requesting paid context…"
          : attempted
            ? "Intelligence request attempted"
            : "Get context · pay 0.05 Testnet USDC"}
      </button>
      {(!isAuthenticated || !verified || network !== "testnet") && (
        <p>
          Connect and verify a Pollar Testnet wallet to request paid context.
        </p>
      )}
      <div role="status" aria-live="polite">
        {result && (
          <>
            <p>
              Pollux paid for additional context to better understand this
              payment.
            </p>
            <p>Nirium network conditions: {result.networkConditions}</p>
            <p>
              Fee status: {result.feeAlert}. Retrieved {result.receivedAt}.
            </p>
            <div className={styles.notice}>
              {result.baseFee !== null && (
                <div>Stellar base fee: <strong>{result.baseFee} stroops</strong></div>
              )}
              {result.xlmPrice !== null && (
                <div>Reference XLM price: <strong>${result.xlmPrice.toFixed(4)}</strong></div>
              )}
              {result.cetesRate !== null && (
                <div>CETES reference rate: <strong>{result.cetesRate}%</strong></div>
              )}
              {result.soroswapPoolDepth !== null && (
                <div>Soroswap pool depth: <strong>${result.soroswapPoolDepth.toLocaleString()} USDC</strong></div>
              )}
              <div>Network: <strong>{result.network}</strong> · Reported: {result.timestamp}</div>
            </div>
            <a
              href={`https://stellar.expert/explorer/testnet/tx/${result.hash}`}
              target="_blank"
              rel="noreferrer"
            >
              Intelligence payment receipt · {result.hash}
            </a>
            <p>
              This describes Stellar network conditions, not supplier
              verification or a live NGN/BOB quote. Local risk checks are
              unchanged.
            </p>
          </>
        )}
        {error && (
          <p>
            x402 unavailable: {error} You can continue the existing payment
            journey without this context.
          </p>
        )}
        {attempted && payer !== wallet?.address && (
          <p>This request belongs to the previously connected wallet.</p>
        )}
        {diagnostics.length > 0 && (
          <details>
            <summary>
              Signing diagnostics · unsigned data and redacted errors
            </summary>
            <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {JSON.stringify(diagnostics, null, 2)}
            </pre>
          </details>
        )}
      </div>
    </div>
  );
}
