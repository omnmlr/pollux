"use client";

import { useState } from "react";
import Link from "next/link";
import { usePollar } from "@pollar/react";
import { useApiKeyHref } from "@/app/_useApiKeyHref";
import styles from "./pollux.module.css";

const steps = [
  "Transfer details",
  "NGN deposit",
  "Rail verification",
  "USDC settlement",
  "Bolivia handoff",
];
const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).format(amount);

export default function PolluxPage() {
  const { isAuthenticated, openLoginModal, enabledAssets, refreshAssets } =
    usePollar();
  const withApiKey = useApiKeyHref();
  const [amount, setAmount] = useState("150000");
  const [step, setStep] = useState(0);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ngn = Number(amount);
  const valid =
    /^\d+(\.\d{1,2})?$/.test(amount) && ngn >= 1000 && ngn <= 10000000;
  // Fixed illustrative rates only. Replace with a server-issued quote before live use.
  const usdc = valid ? ngn / 1500 : 0;
  const bob = usdc * 6.9;
  const assets =
    isAuthenticated && enabledAssets.step === "loaded"
      ? enabledAssets.data.assets.filter((a) => a.code === "USDC")
      : [];
  const readiness = !isAuthenticated
    ? "Sign in to check your wallet"
    : enabledAssets.step !== "loaded"
      ? "Wallet readiness not checked"
      : assets.length === 0
        ? "USDC is not available for this app"
        : assets.some((a) => a.trustlineEstablished)
          ? "USDC trustline detected · settlement not connected"
          : "USDC trustline not opened";

  async function checkWallet() {
    setBusy(true);
    setError("");
    try {
      await refreshAssets();
    } catch {
      setError(
        "Could not refresh wallet readiness. Try again or open wallet assets.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <Link href={withApiKey("/")}>← Pollar demo</Link>
        <span>HACKATHON PREVIEW · NO MONEY MOVES</span>
      </div>
      <header className={styles.hero}>
        <div className={styles.eyebrow}>✦ POLLUX / CROSS-BORDER PAYMENTS</div>
        <h1>
          Local money.
          <br />
          <em>Further possibilities.</em>
        </h1>
        <p>
          From a bank transfer in Nigeria to a payout in Bolivia. One clear
          journey, with settlement built around Pollar and Stellar.
        </p>
        <div className={styles.route}>
          <span>NG Nigeria · NGN</span>
          <span aria-hidden="true">→</span>
          <span>Stellar · USDC</span>
          <span aria-hidden="true">→</span>
          <span>BO Bolivia · BOB</span>
        </div>
      </header>
      <div className={styles.grid}>
        <section className={styles.card} aria-labelledby="flow-title">
          <div className={styles.cardTop}>
            <span className={styles.eyebrow}>YOUR TRANSFER</span>
            <span>0{Math.min(step + 1, 5)} / 05</span>
          </div>
          <ol className={styles.progress} aria-label="Transfer progress">
            {steps.map((label, index) => (
              <li
                key={label}
                aria-current={step === index ? "step" : undefined}
                className={index <= step ? styles.active : ""}
              >
                <span>{index < step ? "✓" : index + 1}</span>
                <small>{label}</small>
              </li>
            ))}
          </ol>
          <div aria-live="polite">
            <h2 id="flow-title">
              {step === 5 ? "Demo handoff complete" : steps[step]}
            </h2>
            {step === 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (valid) {
                    setReference(
                      `PLX-DEMO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
                    );
                    setStep(1);
                  }
                }}
              >
                <p>
                  Explore the Nigeria → Bolivia corridor with an illustrative
                  quote.
                </p>
                <label className={styles.label} htmlFor="ngn">
                  You send · NGN
                </label>
                <input
                  id="ngn"
                  className={styles.input}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  aria-describedby="amount-help"
                />
                <small id="amount-help">
                  Enter ₦1,000–₦10,000,000, with up to two decimal places.
                </small>
                <div className={styles.quote}>
                  <span>Recipient gets · estimate</span>
                  <strong>{money(bob, "BOB")}</strong>
                  <small>Via {usdc.toFixed(2)} USDC · demo fees: 0</small>
                </div>
                <button className={styles.primary} disabled={!valid}>
                  Continue to demo deposit →
                </button>
              </form>
            )}
            {step === 1 && (
              <>
                <p>
                  In a live flow, a payment partner would issue bank details and
                  a unique deposit reference here.
                </p>
                <dl className={styles.details}>
                  <div>
                    <dt>Amount</dt>
                    <dd>{money(ngn, "NGN")}</dd>
                  </div>
                  <div>
                    <dt>Bank account</dt>
                    <dd>Demo only · no payable account</dd>
                  </div>
                  <div>
                    <dt>Reference</dt>
                    <dd>{reference}</dd>
                  </div>
                </dl>
                <p className={styles.notice}>
                  Do not send money. This milestone simulates the bank deposit.
                </p>
                <button className={styles.primary} onClick={() => setStep(2)}>
                  Simulate deposit received →
                </button>
              </>
            )}
            {step === 2 && (
              <>
                <p>
                  Pollux matches the incoming deposit to its transfer before
                  settlement can begin.
                </p>
                <dl className={styles.details}>
                  <div>
                    <dt>Reference match</dt>
                    <dd>Matched · simulated</dd>
                  </div>
                  <div>
                    <dt>Amount match</dt>
                    <dd>{money(ngn, "NGN")} · simulated</dd>
                  </div>
                  <div>
                    <dt>Bank confirmation</dt>
                    <dd>Mock event · no bank connected</dd>
                  </div>
                </dl>
                <button className={styles.primary} onClick={() => setStep(3)}>
                  Accept simulated verification →
                </button>
              </>
            )}
            {step === 3 && (
              <>
                <p>
                  The intended next step is {usdc.toFixed(2)} USDC settlement
                  through Pollar on Stellar.
                </p>
                <div className={styles.notice}>
                  <strong>Live settlement is unavailable</strong>
                  <p>
                    The last reported trustline attempt required about 0.3000120
                    more XLM. Refresh wallet readiness to see the current
                    trustline state. Opening a trustline alone does not fund
                    USDC or complete settlement.
                  </p>
                </div>
                <p>
                  This preview can continue with a simulated settlement. No
                  transaction will be submitted and no transaction hash will be
                  generated.
                </p>
                <button className={styles.primary} onClick={() => setStep(4)}>
                  Simulate USDC settlement →
                </button>
              </>
            )}
            {step === 4 && (
              <>
                <p>
                  The payout partner would receive a BOB payout instruction
                  after confirmed settlement.
                </p>
                <dl className={styles.details}>
                  <div>
                    <dt>Destination</dt>
                    <dd>Bolivia · demo recipient</dd>
                  </div>
                  <div>
                    <dt>Payout instruction</dt>
                    <dd>{money(bob, "BOB")}</dd>
                  </div>
                  <div>
                    <dt>Partner</dt>
                    <dd>Mock adapter · not connected</dd>
                  </div>
                </dl>
                <button className={styles.primary} onClick={() => setStep(5)}>
                  Simulate payout handoff →
                </button>
              </>
            )}
            {step === 5 && (
              <>
                <div className={styles.complete}>✓</div>
                <p>
                  {money(ngn, "NGN")} → {usdc.toFixed(2)} USDC →{" "}
                  {money(bob, "BOB")}
                </p>
                <p>
                  The simulated instruction reached the mock Bolivia adapter. No
                  funds were transferred and no real payout was made.
                </p>
                <dl className={styles.details}>
                  <div>
                    <dt>Transfer reference</dt>
                    <dd>{reference}</dd>
                  </div>
                  <div>
                    <dt>Stellar transaction</dt>
                    <dd>None · simulated settlement</dd>
                  </div>
                </dl>
              </>
            )}
          </div>
          {step > 0 && (
            <button
              className={styles.secondary}
              onClick={() => {
                setStep(0);
                setReference("");
              }}
            >
              Start a new demo
            </button>
          )}
        </section>
        <aside className={styles.aside}>
          <section className={styles.card}>
            <span className={styles.eyebrow}>LIVE CONNECTION</span>
            <h2>Pollar wallet</h2>
            <p>
              {isAuthenticated
                ? "Authenticated with Pollar"
                : "Connect your existing Pollar account."}
            </p>
            <div className={styles.notice} role="status">
              {readiness}
            </div>
            {!isAuthenticated ? (
              <button className={styles.secondary} onClick={openLoginModal}>
                Sign in with Pollar
              </button>
            ) : (
              <button
                className={styles.secondary}
                disabled={busy}
                onClick={checkWallet}
              >
                {busy ? "Checking…" : "Refresh wallet readiness"}
              </button>
            )}
            {error && <p role="alert">{error}</p>}
            <Link
              className={styles.link}
              href={withApiKey("/pollar/wallet/assets")}
            >
              Open wallet assets ↗
            </Link>
          </section>
          <section className={styles.note}>
            <span className={styles.eyebrow}>WHAT THIS PREVIEW SHOWS</span>
            <h3>A visible path for every payment.</h3>
            <p>
              Bank deposit → rail verification → USDC settlement → local payout.
            </p>
            <p>
              Rates are illustrative: 1 USDC = ₦1,500 and Bs 6.90. These are not
              live quotes. Verification, settlement and payout in this
              walkthrough are simulated.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
