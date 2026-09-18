"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePollar } from "@pollar/react";
import { useApiKeyHref } from "@/app/_useApiKeyHref";
import {
  NigerianBankTransferAdapter,
  type NigerianBankTransferSnapshot,
  type NigerianBankTransferState,
} from "./rails/nigerian-bank-transfer";
import { parsePaymentIntent, type PaymentIntent } from "./payment-intent";
import {
  translatePaymentContext,
  type PaymentTranslationResult,
} from "./translation";
import {
  evaluateTransactionRisk,
  type RiskAnalysisResult,
  type RiskLevel,
} from "./risk-engine";
import { X402Intelligence } from "./X402Intelligence";
import styles from "./pollux.module.css";

const steps = [
  "Transfer details",
  "NGN deposit",
  "Rail verification",
  "USDC settlement",
  "Bolivia handoff",
];

const railStateLabels: Record<NigerianBankTransferState, string> = {
  awaiting_payment: "Awaiting payment · simulated",
  payment_submitted: "Payment submitted · simulated",
  verifying: "Verifying · simulated/manual",
  verified: "Verified · simulated/manual",
  failed: "Failed · simulated/manual",
};

type Screen =
  | "transfer_details"
  | "ngn_deposit"
  | "rail_verification"
  | "usdc_settlement"
  | "bolivia_handoff"
  | "complete";

type ProgressStatus = "pending" | "active" | "complete" | "blocked";
type StellarSettlementState =
  "not_started" | "ready" | "pending" | "success" | "error";
type BoliviaHandoffPreview = "not_started" | "ready" | "complete";
type SpeechInputState =
  | "idle"
  | "listening"
  | "captured"
  | "permission_error"
  | "recognition_error"
  | "unsupported";

const speechStateLabels: Record<SpeechInputState, string> = {
  idle: "Idle",
  listening: "Listening",
  captured: "Speech captured",
  permission_error: "Microphone permission or audio error",
  recognition_error: "Speech recognition error",
  unsupported: "Unsupported browser — use typed input",
};

type SpeechRecognitionEventLike = {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
};

type SpeechRecognitionErrorLike = {
  error: string;
};

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

declare global {
  interface Window {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
  }
}

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).format(amount);

function activeNetworkIsTestnet() {
  const customApiKey = new URLSearchParams(window.location.search).get(
    "apiKey",
  );
  const savedDemoNetwork = localStorage.getItem("pollar-demo-network");
  return customApiKey
    ? customApiKey.split("_")[1] === "testnet"
    : savedDemoNetwork !== "mainnet";
}

function subscribeToNetworkChange(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

function browserSupportsSpeechRecognition() {
  return Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition);
}

function subscribeToSpeechSupport() {
  return () => {};
}

export default function PolluxPage() {
  const {
    isAuthenticated,
    openLoginModal,
    enabledAssets,
    refreshAssets,
    walletBalance,
    refreshWalletBalance,
    runTx,
    tx,
  } = usePollar();
  const withApiKey = useApiKeyHref();
  const [paymentIntent, setPaymentIntent] = useState("");
  const [plannerMessage, setPlannerMessage] = useState(
    "Type or speak a payment request. Pollux will extract only what it can identify locally, then ask you to review it.",
  );
  const [intentReview, setIntentReview] = useState<PaymentIntent | null>(null);
  const [confirmedIntent, setConfirmedIntent] = useState<PaymentIntent | null>(
    null,
  );
  const [initialParsedAmount, setInitialParsedAmount] = useState("");
  const [speechState, setSpeechState] = useState<SpeechInputState>("idle");
  const speechRecognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const speechSupported = useSyncExternalStore(
    subscribeToSpeechSupport,
    browserSupportsSpeechRecognition,
    () => true,
  );
  const displayedSpeechState: SpeechInputState = speechSupported
    ? speechState
    : "unsupported";
  const [amount, setAmount] = useState("150000");
  const adapterRef = useRef<NigerianBankTransferAdapter | null>(null);
  const [railTransfer, setRailTransfer] =
    useState<NigerianBankTransferSnapshot | null>(null);
  const [settlementState, setSettlementState] =
    useState<StellarSettlementState>("not_started");
  const [settlementDestination, setSettlementDestination] = useState("");
  const [settlementAmount, setSettlementAmount] = useState("");
  const [settlementHash, setSettlementHash] = useState("");
  const [settlementError, setSettlementError] = useState("");
  const [submittedSettlementAmount, setSubmittedSettlementAmount] =
    useState("");
  const [settlementReviewOpen, setSettlementReviewOpen] = useState(false);
  const isTestnet = useSyncExternalStore(
    subscribeToNetworkChange,
    activeNetworkIsTestnet,
    () => true,
  );
  const [handoffPreview, setHandoffPreview] =
    useState<BoliviaHandoffPreview>("not_started");
  const [busy, setBusy] = useState(false);
  const [walletError, setWalletError] = useState("");
  const [railError, setRailError] = useState("");
  const intentConfirmed = confirmedIntent !== null;
  const journeyLocked = railTransfer !== null;
  const ngn = Number(amount);
  const valid =
    /^\d+(\.\d{1,2})?$/.test(amount) && ngn >= 1000 && ngn <= 10000000;
  const transferNgn = railTransfer?.expectedAmount.amount ?? (valid ? ngn : 0);
  // Fixed illustrative rates only. Replace with a server-issued quote before live use.
  const usdc = transferNgn / 1500;
  const bob = usdc * 6.9;
  const settledBob = Number(submittedSettlementAmount || 0) * 6.9;
  const settlementAmountValid =
    /^\d+(\.\d{1,7})?$/.test(settlementAmount) && Number(settlementAmount) > 0;
  const stellarBalances =
    walletBalance.step === "loaded"
      ? walletBalance.data.balances.filter(
          (balance) => (balance.chain ?? "STELLAR") === "STELLAR",
        )
      : [];
  const assets =
    isAuthenticated && enabledAssets.step === "loaded"
      ? enabledAssets.data.assets.filter((asset) => asset.code === "USDC")
      : [];
  const enabledUsdcAsset = assets.find(
    (asset) => asset.trustlineEstablished && Boolean(asset.issuer),
  );
  const usdcBalance = stellarBalances.find(
    (balance) =>
      balance.type !== "native" &&
      balance.type !== "token" &&
      balance.code === "USDC" &&
      "issuer" in balance &&
      Boolean(balance.issuer) &&
      balance.issuer === enabledUsdcAsset?.issuer,
  );
  const readiness = !isTestnet
    ? "Mainnet settlement is disabled in Pollux"
    : !isAuthenticated
      ? "Sign in to check your wallet"
      : enabledAssets.step !== "loaded" || walletBalance.step !== "loaded"
        ? "Wallet readiness not checked"
        : assets.length === 0
          ? "USDC is not available for this app"
          : assets.some((a) => a.trustlineEstablished)
            ? usdcBalance
              ? `USDC ready on Stellar Testnet · ${usdcBalance.available ?? "unknown"} available`
              : "USDC trustline detected · no spendable USDC balance found"
            : "USDC trustline not opened";

  useEffect(() => {
    if (isAuthenticated && walletBalance.step === "idle") {
      refreshWalletBalance().catch(() => {});
    }
  }, [isAuthenticated, walletBalance.step, refreshWalletBalance]);

  useEffect(
    () => () => {
      speechRecognitionRef.current?.stop();
      speechRecognitionRef.current = null;
    },
    [],
  );

  const intentComplete = Boolean(
    intentReview &&
    Number(intentReview.amount) > 0 &&
    intentReview.sourceCurrency.trim() &&
    intentReview.recipient.trim() &&
    intentReview.destinationCountry.trim() &&
    intentReview.purpose.trim(),
  );

  const translationResult: PaymentTranslationResult | null = confirmedIntent
    ? translatePaymentContext(
        confirmedIntent.originalText,
        confirmedIntent.purpose,
        confirmedIntent.destinationCountry,
      )
    : null;

  const riskResult: RiskAnalysisResult | null = confirmedIntent
    ? evaluateTransactionRisk({
        originalText: confirmedIntent.originalText,
        reviewedAmount: confirmedIntent.amount,
        sourceCurrency: confirmedIntent.sourceCurrency,
        recipient: confirmedIntent.recipient,
        destinationCountry: confirmedIntent.destinationCountry,
        purpose: confirmedIntent.purpose,
        railAmount: amount,
        initialParsedAmount: initialParsedAmount,
      })
    : null;
  const availableRouteMatchesIntent = Boolean(
    confirmedIntent &&
    confirmedIntent.sourceCurrency.trim().toUpperCase() === "NGN" &&
    confirmedIntent.destinationCountry.trim().toLowerCase() === "bolivia",
  );
  const confirmedAmountMatchesRail = Boolean(
    confirmedIntent && Number(confirmedIntent.amount) === ngn,
  );
  const journeyPrepared = Boolean(
    confirmedIntent &&
    translationResult &&
    riskResult &&
    availableRouteMatchesIntent,
  );

  function getRiskBadgeClass(level?: RiskLevel) {
    switch (level) {
      case "Low":
        return styles.riskBadgeLow;
      case "Moderate":
        return styles.riskBadgeModerate;
      case "High":
        return styles.riskBadgeHigh;
      case "Extreme":
        return styles.riskBadgeExtreme;
      default:
        return styles.unscoredBadge;
    }
  }

  const railState = railTransfer?.state;
  const screen: Screen = !railTransfer
    ? "transfer_details"
    : railState === "awaiting_payment"
      ? "ngn_deposit"
      : railState === "payment_submitted" ||
          railState === "verifying" ||
          railState === "failed"
        ? "rail_verification"
        : handoffPreview === "ready"
          ? "bolivia_handoff"
          : handoffPreview === "complete"
            ? "complete"
            : "usdc_settlement";

  const screenIndex: Record<Screen, number> = {
    transfer_details: 0,
    ngn_deposit: 1,
    rail_verification: 2,
    usdc_settlement: 3,
    bolivia_handoff: 4,
    complete: 4,
  };
  const screenTitles: Record<Screen, string> = {
    transfer_details: steps[0],
    ngn_deposit: steps[1],
    rail_verification: steps[2],
    usdc_settlement: steps[3],
    bolivia_handoff: steps[4],
    complete: "Mock handoff preview complete",
  };
  const currentStep = screenIndex[screen];

  const paymentSubmitted =
    railState === "payment_submitted" ||
    railState === "verifying" ||
    railState === "verified" ||
    railState === "failed";
  const progress: ProgressStatus[] = [
    railTransfer ? "complete" : "active",
    !railTransfer
      ? "pending"
      : railState === "awaiting_payment"
        ? "active"
        : paymentSubmitted
          ? "complete"
          : "blocked",
    railState === "verified"
      ? "complete"
      : railState === "failed"
        ? "blocked"
        : railState === "payment_submitted" || railState === "verifying"
          ? "active"
          : "pending",
    railState !== "verified"
      ? "pending"
      : settlementState === "success"
        ? "complete"
        : "active",
    handoffPreview === "complete"
      ? "complete"
      : handoffPreview === "ready"
        ? "active"
        : "pending",
  ];

  function startTransfer() {
    if (!valid || !journeyPrepared || !confirmedAmountMatchesRail) {
      setRailError(
        "Confirm a complete NGN-to-Bolivia payment plan and keep the rail amount aligned with it before starting the Nigerian rail.",
      );
      return;
    }

    try {
      speechRecognitionRef.current?.stop();
      speechRecognitionRef.current = null;
      setSpeechState("idle");
      const adapter = NigerianBankTransferAdapter.create(ngn);
      adapterRef.current = adapter;
      setRailTransfer(adapter.getSnapshot());
      setSettlementState("not_started");
      setSettlementAmount((ngn / 1500).toFixed(2));
      setSettlementDestination("");
      setSettlementHash("");
      setSettlementError("");
      setSubmittedSettlementAmount("");
      setSettlementReviewOpen(false);
      setHandoffPreview("not_started");
      setRailError("");
    } catch (caught) {
      setRailError(
        caught instanceof Error
          ? caught.message
          : "Could not create the demo rail transfer.",
      );
    }
  }

  function updateRail(
    action: (
      adapter: NigerianBankTransferAdapter,
    ) => NigerianBankTransferSnapshot,
  ) {
    const adapter = adapterRef.current;
    if (!adapter) {
      setRailError("The in-memory rail transfer is unavailable. Start again.");
      return null;
    }

    try {
      const next = action(adapter);
      setRailTransfer(next);
      setRailError("");
      return next;
    } catch (caught) {
      setRailError(
        caught instanceof Error
          ? caught.message
          : "The rail state could not be updated.",
      );
      return null;
    }
  }

  function confirmRailVerification() {
    const next = updateRail((adapter) => adapter.confirmVerification());
    if (next?.state === "verified") {
      // Local verification unlocks only the settlement stage. It never marks
      // Stellar settlement as successful.
      setSettlementState("ready");
    }
  }

  function resetDemo() {
    adapterRef.current = null;
    setRailTransfer(null);
    setSettlementState("not_started");
    setSettlementDestination("");
    setSettlementAmount("");
    setSettlementHash("");
    setSettlementError("");
    setSubmittedSettlementAmount("");
    setSettlementReviewOpen(false);
    setHandoffPreview("not_started");
    setRailError("");
  }

  function updatePaymentIntent(value: string) {
    if (adapterRef.current) return;
    setPaymentIntent(value);
    setIntentReview(null);
    setConfirmedIntent(null);
    setInitialParsedAmount("");
    setRailError("");
  }

  function planPayment() {
    if (adapterRef.current) return;

    if (!paymentIntent.trim()) {
      setIntentReview(null);
      setConfirmedIntent(null);
      setInitialParsedAmount("");
      setPlannerMessage(
        "Describe a payment first. Typed input remains available even when voice input is unsupported.",
      );
      return;
    }

    const parsed = parsePaymentIntent(paymentIntent);
    setIntentReview(parsed);
    setInitialParsedAmount(parsed.amount);
    setConfirmedIntent(null);
    setPlannerMessage(
      "Review every field below. Missing values are left blank and must be confirmed before the plan can be used.",
    );
  }

  function updateIntentField(
    field: Exclude<keyof PaymentIntent, "originalText">,
    value: string,
  ) {
    if (adapterRef.current) return;
    setIntentReview((current) =>
      current ? { ...current, [field]: value } : current,
    );
    setConfirmedIntent(null);
    setRailError("");
  }

  function updateRailAmount(value: string) {
    if (adapterRef.current) return;
    setAmount(value);
    setRailError("");
    if (intentReview) {
      setIntentReview((current) =>
        current ? { ...current, amount: value } : current,
      );
      setConfirmedIntent(null);
      setPlannerMessage(
        "The NGN amount changed. Review and confirm the updated intent before starting the rail.",
      );
    }
  }

  function applyIntentPlan() {
    if (adapterRef.current || !intentReview || !intentComplete) return;

    const parsedAmount = Number(intentReview.amount);
    const canPrefillNgn =
      intentReview.sourceCurrency.trim().toUpperCase() === "NGN" &&
      Number.isFinite(parsedAmount) &&
      parsedAmount >= 1000 &&
      parsedAmount <= 10000000;

    if (canPrefillNgn) {
      setAmount(String(parsedAmount));
      setPlannerMessage(
        "Plan confirmed. Payment context translation and explainable risk analysis are available below. The reviewed NGN amount prefills the rail flow; no rail or settlement action has started.",
      );
    } else {
      setPlannerMessage(
        "Plan confirmed. Payment context translation and explainable risk analysis are available below. The amount was not applied because the current working rail accepts NGN amounts from ₦1,000 to ₦10,000,000. No payment action has started.",
      );
    }
    setConfirmedIntent({ ...intentReview });
    setRailError("");
  }

  function toggleSpeechInput() {
    if (adapterRef.current) return;

    if (speechState === "listening") {
      speechRecognitionRef.current?.stop();
      speechRecognitionRef.current = null;
      setSpeechState("idle");
      setPlannerMessage(
        "Listening stopped. You can keep editing the request as typed text.",
      );
      return;
    }

    if (!speechSupported) {
      setSpeechState("unsupported");
      setPlannerMessage(
        "Voice input is not supported in this browser. Type the request instead.",
      );
      return;
    }

    const SpeechRecognitionApi =
      window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!SpeechRecognitionApi) return;

    const recognition = new SpeechRecognitionApi();
    recognition.lang = "en-NG";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (transcript) {
        updatePaymentIntent(transcript);
        setSpeechState("captured");
        setPlannerMessage(
          "Speech captured in the composer. Review the text, then choose Plan payment; nothing has been submitted.",
        );
      }
    };
    recognition.onerror = (event) => {
      const permissionError =
        event.error === "not-allowed" ||
        event.error === "service-not-allowed" ||
        event.error === "audio-capture";
      setSpeechState(
        permissionError ? "permission_error" : "recognition_error",
      );
      setPlannerMessage(
        permissionError
          ? "Microphone permission or audio access was unavailable. Type the request or allow microphone access and try again."
          : `Speech recognition could not capture the request (${event.error}). Type it instead or try again.`,
      );
    };
    recognition.onend = () => {
      speechRecognitionRef.current = null;
      setSpeechState((current) => (current === "listening" ? "idle" : current));
    };

    speechRecognitionRef.current = recognition;
    setSpeechState("listening");
    setPlannerMessage(
      "Listening… Speak one payment request. Speech will only populate the composer.",
    );
    try {
      recognition.start();
    } catch {
      speechRecognitionRef.current = null;
      setSpeechState("recognition_error");
      setPlannerMessage(
        "Speech recognition could not start. Type the request instead or try again.",
      );
    }
  }

  async function checkWallet() {
    setBusy(true);
    setWalletError("");
    try {
      await Promise.all([refreshAssets(), refreshWalletBalance()]);
    } catch {
      setWalletError(
        "Could not refresh wallet readiness. Try again or open wallet assets.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function submitSettlement() {
    setSettlementReviewOpen(false);
    setSettlementError("");
    setSettlementHash("");
    setHandoffPreview("not_started");

    if (railTransfer?.state !== "verified") {
      setSettlementState("error");
      setSettlementError(
        "The simulated Nigerian rail must be verified before settlement.",
      );
      return;
    }
    if (!activeNetworkIsTestnet()) {
      setSettlementState("error");
      setSettlementError(
        "Pollux only permits Stellar Testnet settlement. Switch back to Testnet and retry.",
      );
      return;
    }
    if (!isAuthenticated) {
      setSettlementState("error");
      setSettlementError("Sign in with Pollar before submitting settlement.");
      return;
    }
    if (
      !enabledUsdcAsset ||
      !usdcBalance ||
      usdcBalance.type === "native" ||
      usdcBalance.type === "token"
    ) {
      setSettlementState("error");
      setSettlementError(
        "A spendable Stellar Testnet USDC balance was not found. Refresh wallet readiness and retry.",
      );
      return;
    }
    if (!settlementDestination.trim() || !settlementAmountValid) {
      setSettlementState("error");
      setSettlementError(
        "Enter a destination and a positive USDC amount with no more than seven decimal places.",
      );
      return;
    }

    setSettlementState("pending");
    try {
      const outcome = await runTx("payment", {
        destination: settlementDestination.trim(),
        asset: {
          type: usdcBalance.type,
          code: usdcBalance.code,
          issuer: usdcBalance.issuer,
        },
        amount: settlementAmount.trim(),
      } as never);

      if (outcome.hash) setSettlementHash(outcome.hash);
      if (outcome.status === "success") {
        setSubmittedSettlementAmount(settlementAmount.trim());
        setSettlementState("success");
        setHandoffPreview("ready");
        return;
      }
      if (outcome.status === "pending") {
        setSettlementState("pending");
        return;
      }

      setSettlementState("error");
      setSettlementError(
        outcome.details ??
          outcome.message ??
          "Pollar could not complete the Stellar Testnet settlement.",
      );
    } catch (caught) {
      setSettlementState("error");
      setSettlementError(
        caught instanceof Error
          ? caught.message
          : "Pollar could not complete the Stellar Testnet settlement.",
      );
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.ambientGlow} aria-hidden="true" />
      <nav className={styles.top} aria-label="Pollux navigation">
        <Link className={styles.brand} href={withApiKey("/pollux")}>
          <span className={styles.brandMark} aria-hidden="true">
            <svg viewBox="0 0 44 36" focusable="false">
              <path
                className={styles.brandCurrentPrimary}
                d="M3 29c9 0 11-11 19-13 8-2 10-9 19-9"
              />
              <path
                className={styles.brandCurrentAccent}
                d="M41 17c-8 0-11 10-19 10C13 27 12 9 3 9"
              />
            </svg>
          </span>
          <span>
            <strong>pollux</strong>
            <small>payments that understand you</small>
          </span>
        </Link>
        <div className={styles.topActions}>
          <span className={styles.environmentBadge}>
            Stellar Testnet · Test assets only
          </span>
          <button
            type="button"
            className={styles.languageButton}
            onClick={() =>
              setPlannerMessage(
                translationResult?.isTranslated
                  ? `Active corridor: ${confirmedIntent?.destinationCountry} (Spanish context: “${translationResult.translatedPurpose}”). Settlement data remains in its original form.`
                  : "Language translation provides deterministic Spanish context for Bolivia and Latin American corridors while strictly isolating settlement data.",
              )
            }
          >
            {translationResult?.isTranslated ? "ES · Bolivia" : "EN"}
            <small>
              {translationResult?.isTranslated
                ? "Spanish context active"
                : "Language preview"}
            </small>
          </button>
          <Link className={styles.demoLink} href={withApiKey("/")}>
            Pollar demo ↗
          </Link>
        </div>
      </nav>
      <header className={styles.hero}>
        <div className={styles.heroCopy}>
          <div className={styles.eyebrow}>
            PAYMENT INTELLIGENCE · STELLAR TESTNET
          </div>
          <h1>
            Payments that
            <br />
            <em>understand you.</em>
          </h1>
          <p>
            Tell Pollux who you need to pay and why. It turns a natural request
            into a clear, reviewable journey from local rail to settlement.
          </p>
          <div className={styles.heroSignals} aria-label="Pollux product focus">
            <span>Intent-aware</span>
            <span>Explainable</span>
            <span>Rail-agnostic</span>
          </div>
        </div>
        <section className={styles.composer} aria-labelledby="composer-title">
          <div className={styles.composerTop}>
            <div>
              <span className={styles.assistantDot} aria-hidden="true" />
              <strong id="composer-title">Tell Pollux what you need to pay.</strong>
            </div>
            <span className={styles.previewTag}>Intent preview</span>
          </div>
          <textarea
            className={styles.intentInput}
            value={paymentIntent}
            onChange={(event) => updatePaymentIntent(event.target.value)}
            placeholder="Pay my supplier in Bolivia ₦150,000 for the second shipment."
            rows={4}
            aria-describedby="planner-status"
            disabled={journeyLocked}
          />
          <div className={styles.composerControls}>
            <button
              type="button"
              className={styles.micButton}
              aria-label={
                displayedSpeechState === "listening"
                  ? "Stop listening"
                  : "Speak payment request"
              }
              aria-pressed={displayedSpeechState === "listening"}
              title="Populate the composer with browser speech recognition"
              disabled={displayedSpeechState === "unsupported" || journeyLocked}
              onClick={toggleSpeechInput}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6" />
              </svg>
              <span>
                {displayedSpeechState === "listening"
                  ? "Listening…"
                  : displayedSpeechState === "captured"
                    ? "Speak again"
                    : displayedSpeechState === "unsupported"
                      ? "Voice unsupported"
                      : "Speak request"}
              </span>
            </button>
            <button
              type="button"
              className={styles.composerAction}
              onClick={planPayment}
              disabled={journeyLocked}
            >
              Plan payment
              <span aria-hidden="true">↗</span>
            </button>
          </div>
          <p
            id="planner-status"
            className={styles.plannerStatus}
            aria-live="polite"
          >
            {plannerMessage} Voice status:{" "}
            {speechStateLabels[displayedSpeechState]}.
          </p>
          {intentReview && (
            <form
              className={styles.notice}
              aria-labelledby="intent-review-title"
              onSubmit={(event) => {
                event.preventDefault();
                applyIntentPlan();
              }}
            >
              <strong id="intent-review-title">Here’s what I understood.</strong>
              <p>Original request: “{intentReview.originalText}”</p>
              <label className={styles.label} htmlFor="intent-amount">
                Amount
              </label>
              <input
                id="intent-amount"
                className={styles.input}
                inputMode="decimal"
                value={intentReview.amount}
                disabled={journeyLocked}
                onChange={(event) =>
                  updateIntentField("amount", event.target.value)
                }
              />
              <small>
                {intentReview.amount
                  ? "Review and edit if needed."
                  : "Needs confirmation — no explicit amount was found."}
              </small>
              <label className={styles.label} htmlFor="intent-currency">
                Source currency
              </label>
              <input
                id="intent-currency"
                className={styles.input}
                value={intentReview.sourceCurrency}
                disabled={journeyLocked}
                onChange={(event) =>
                  updateIntentField(
                    "sourceCurrency",
                    event.target.value.toUpperCase(),
                  )
                }
              />
              <small>
                {intentReview.sourceCurrency
                  ? "Review and edit if needed."
                  : "Needs confirmation — the currency was missing or ambiguous."}
              </small>
              <label className={styles.label} htmlFor="intent-recipient">
                Recipient
              </label>
              <input
                id="intent-recipient"
                className={styles.input}
                value={intentReview.recipient}
                disabled={journeyLocked}
                onChange={(event) =>
                  updateIntentField("recipient", event.target.value)
                }
              />
              <small>
                {intentReview.recipient
                  ? "Review and edit if needed."
                  : "Needs confirmation — no recipient was found."}
              </small>
              <label className={styles.label} htmlFor="intent-country">
                Destination country
              </label>
              <input
                id="intent-country"
                className={styles.input}
                value={intentReview.destinationCountry}
                disabled={journeyLocked}
                onChange={(event) =>
                  updateIntentField("destinationCountry", event.target.value)
                }
              />
              <small>
                {intentReview.destinationCountry
                  ? "Review and edit if needed."
                  : "Needs confirmation — no supported country name was found."}
              </small>
              <label className={styles.label} htmlFor="intent-purpose">
                Purpose
              </label>
              <input
                id="intent-purpose"
                className={styles.input}
                value={intentReview.purpose}
                disabled={journeyLocked}
                onChange={(event) =>
                  updateIntentField("purpose", event.target.value)
                }
              />
              <small>
                {intentReview.purpose
                  ? "Review and edit if needed."
                  : "Needs confirmation — no payment purpose was found."}
              </small>
              <button
                type="submit"
                className={styles.primary}
                disabled={!intentComplete || intentConfirmed || journeyLocked}
              >
                {intentConfirmed ? "Plan applied" : "Use this plan"}
              </button>
              <p>
                This action can only prefill the existing NGN amount. It cannot
                create a rail transfer or submit settlement.
              </p>
              {confirmedIntent && translationResult && riskResult && (
                <div
                  className={styles.intelligenceCard}
                  aria-label="Pollux payment intelligence"
                >
                  <div className={styles.intelligenceSubpanel}>
                    <div className={styles.intelligenceSubpanelTop}>
                      <strong>
                        Recipient context · Payment translation
                      </strong>
                      <span className={styles.previewTag}>
                        {translationResult.isTranslated
                          ? `Spanish (${confirmedIntent.destinationCountry || "Bolivia"})`
                          : "Original preserved"}
                      </span>
                    </div>
                    <dl
                      className={styles.details}
                      style={{ margin: "4px 0 0" }}
                    >
                      <div className={styles.intelligenceDataRow}>
                        <dt>Original request text</dt>
                        <dd>“{translationResult.originalText}”</dd>
                      </div>
                      <div className={styles.intelligenceDataRow}>
                        <dt>Payment purpose (Original)</dt>
                        <dd>
                          {translationResult.originalPurpose ||
                            "None specified"}
                        </dd>
                      </div>
                      <div className={styles.intelligenceDataRow}>
                        <dt>
                          Recipient-facing context (
                          {translationResult.targetLanguage === "es"
                            ? "Spanish"
                            : "English"}
                          )
                        </dt>
                        <dd>
                          <strong>
                            {translationResult.translatedPurpose ||
                              translationResult.originalPurpose ||
                              "None"}
                          </strong>
                        </dd>
                      </div>
                      <div className={styles.intelligenceDataRow}>
                        <dt>Corridor destination</dt>
                        <dd>
                          {confirmedIntent.destinationCountry || "Unspecified"}
                        </dd>
                      </div>
                    </dl>
                    <p
                      style={{ margin: 0, fontSize: "10px", color: "#68736f" }}
                    >
                      {translationResult.explanation}
                    </p>
                    <p className={styles.notice} style={{ margin: 0 }}>
                      {translationResult.settlementSeparationNote}
                    </p>
                  </div>

                  <X402Intelligence
                    key={JSON.stringify(confirmedIntent)}
                    disabled={journeyLocked}
                  />

                  <div className={styles.intelligenceSubpanel}>
                    <div className={styles.intelligenceSubpanelTop}>
                      <strong>Explainable transaction risk</strong>
                      <span className={getRiskBadgeClass(riskResult.level)}>
                        {riskResult.level} · {riskResult.headline}
                      </span>
                    </div>
                    <div className={styles.reviewCallout}>
                      <strong>What to review before paying</strong>
                      <span>{riskResult.reviewAction}</span>
                    </div>
                    <strong style={{ fontSize: "10px", color: "#40504b" }}>
                      Evaluation reasons:
                    </strong>
                    <ul className={styles.reasonsList}>
                      {riskResult.reasons.map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                    <p
                      style={{ margin: 0, fontSize: "10px", color: "#68736f" }}
                    >
                      Pollux risk analysis runs locally. It never accuses
                      recipients, claims fraud, or invents fake confidence
                      percentages.
                    </p>
                  </div>

                  <p className={styles.notice} style={{ margin: 0 }}>
                    Neither translation nor risk analysis has started or
                    advanced this payment. You must still review the transfer
                    details and explicitly continue into the Nigerian rail
                    below.
                  </p>

                  <a href="#rail-demo" className={styles.continueRailAction}>
                    Continue to Nigerian rail transfer ↓
                  </a>
                </div>
              )}
            </form>
          )}
        </section>
      </header>

      <section
        className={styles.capabilityGrid}
        aria-label="Planned intelligence capabilities"
      >
        <article className={styles.capabilityCard}>
          <span className={styles.capabilityIcon}>01</span>
          <div>
            <h2>Understand intent</h2>
            <p>
              Local extraction of amount, currency, recipient, country, and
              purpose.
            </p>
          </div>
          <span className={styles.previewTag}>Local</span>
        </article>
        <article className={styles.capabilityCard}>
          <span className={styles.capabilityIcon}>02</span>
          <div>
            <h2>Bridge language</h2>
            <p>
              {translationResult?.isTranslated
                ? `Active · Spanish corridor context (${translationResult.translatedPurpose}) strictly isolated from settlement.`
                : "Deterministic translation of payment descriptions for Spanish corridors."}
            </p>
          </div>
          <span className={styles.previewTag}>
            {translationResult?.isTranslated ? "Active" : "Preview"}
          </span>
        </article>
        <article className={styles.capabilityCard}>
          <span className={styles.capabilityIcon}>03</span>
          <div>
            <h2>Show the available route</h2>
            <p>
              {journeyPrepared
                ? "Available corridor · Nigerian bank-transfer demo rail to Bolivia via real Pollar/Stellar Testnet settlement."
                : "The current demo has one integrated corridor: NGN bank transfer to Bolivia via Pollar/Stellar Testnet."}
            </p>
          </div>
          <span className={styles.previewTag}>
            {journeyPrepared ? "Available" : "Awaiting plan"}
          </span>
        </article>
        <article className={styles.capabilityCard}>
          <span className={styles.capabilityIcon}>04</span>
          <div>
            <h2>Explain risk</h2>
            <p>
              {riskResult
                ? `Active · ${riskResult.headline} (${riskResult.level} risk) with objective, explainable signals.`
                : "Deterministic contextual checks with reasons a human can understand."}
            </p>
          </div>
          <span className={styles.previewTag}>
            {riskResult ? "Active" : "Preview"}
          </span>
        </article>
      </section>

      <section className={styles.routePanel} aria-labelledby="route-title">
        <div className={styles.sectionHeading}>
          <div>
            <span className={styles.eyebrow}>AVAILABLE ROUTE</span>
            <h2 id="route-title">One integrated corridor, clearly labeled.</h2>
          </div>
          <span className={styles.previewTag}>
            {journeyPrepared ? "Ready after review" : "Locked"}
          </span>
        </div>
        <div className={styles.routeFlow}>
          <div className={styles.routeNode}>
            <span>01</span>
            <strong>Local rail</strong>
            <small>Nigeria bank transfer · simulated/manual</small>
          </div>
          <span className={styles.routeArrow} aria-hidden="true">
            →
          </span>
          <div className={`${styles.routeNode} ${styles.polluxNode}`}>
            <span>02 · ORCHESTRATION</span>
            <strong>Pollux</strong>
            <small>Confirmed intent · local checks · orchestration</small>
          </div>
          <span className={styles.routeArrow} aria-hidden="true">
            →
          </span>
          <div className={styles.routeNode}>
            <span>03</span>
            <strong>Pollar</strong>
            <small>Real settlement infrastructure · Testnet</small>
          </div>
          <span className={styles.routeArrow} aria-hidden="true">
            →
          </span>
          <div className={styles.routeNode}>
            <span>04 · TECHNICAL</span>
            <strong>Stellar settlement</strong>
            <small>Testnet · real Pollar payment</small>
          </div>
          <span className={styles.routeArrow} aria-hidden="true">
            →
          </span>
          <div className={styles.routeNode}>
            <span>05</span>
            <strong>Destination payout</strong>
            <small>Bolivia BOB · mocked preview</small>
          </div>
        </div>
        <p className={styles.notice} role="status">
          <strong>
            {journeyPrepared
              ? "Route available for the confirmed plan"
              : confirmedIntent
                ? "No integrated route matches the confirmed plan"
                : "Route locked until intent review is confirmed"}
          </strong>
          {journeyPrepared
            ? " This is the only currently integrated Pollux demo route; no cost, speed, or best-route comparison is claimed."
            : confirmedIntent
              ? " The working corridor requires NGN as the source currency and Bolivia as the destination. Edit and re-confirm the intent to continue."
              : " Confirm the reviewed intent first. Translation and risk checks then run from that confirmed snapshot before rail execution becomes available."}
        </p>
      </section>

      <div className={styles.intelligenceGrid}>
        <section className={styles.riskPanel} aria-labelledby="risk-title">
          <div className={styles.sectionHeading}>
            <div>
              <span className={styles.eyebrow}>EXPLAINABLE RISK</span>
              <h2 id="risk-title">Know what is being checked.</h2>
            </div>
            <span className={getRiskBadgeClass(riskResult?.level)}>
              {riskResult
                ? `${riskResult.level} · ${riskResult.headline}`
                : "No analysis run"}
            </span>
          </div>
          <p>
            {riskResult
              ? "Deterministic local evaluation based on payment context, amounts, and counterparty signals. Never claims fraud, never accuses recipients, and never invents fake probabilities."
              : "Plan and confirm an intent above to run the explainable risk engine. This engine does not produce a fraud accusation or invent fake confidence percentages."}
          </p>
          <div
            className={styles.riskScale}
            aria-label={`Risk levels; ${riskResult ? `${riskResult.level} active` : "none selected"}`}
          >
            <span
              className={`${styles.riskLow} ${riskResult?.level === "Low" ? styles.riskScaleActive : ""}`}
            >
              Low {riskResult?.level === "Low" ? "✓" : ""}
            </span>
            <span
              className={`${styles.riskModerate} ${riskResult?.level === "Moderate" ? styles.riskScaleActive : ""}`}
            >
              Moderate {riskResult?.level === "Moderate" ? "✓" : ""}
            </span>
            <span
              className={`${styles.riskHigh} ${riskResult?.level === "High" ? styles.riskScaleActive : ""}`}
            >
              High {riskResult?.level === "High" ? "✓" : ""}
            </span>
            <span
              className={`${styles.riskExtreme} ${riskResult?.level === "Extreme" ? styles.riskScaleActive : ""}`}
            >
              Extreme {riskResult?.level === "Extreme" ? "✓" : ""}
            </span>
          </div>
          <dl className={styles.riskChecks}>
            <div>
              <dt>Payment context</dt>
              <dd>
                {riskResult
                  ? riskResult.checksSummary.paymentContext
                  : "Not evaluated"}
              </dd>
            </div>
            <div>
              <dt>Recipient signals</dt>
              <dd>
                {riskResult
                  ? riskResult.checksSummary.recipientSignals
                  : "Not evaluated"}
              </dd>
            </div>
            <div>
              <dt>Amount consistency</dt>
              <dd>
                {riskResult
                  ? riskResult.checksSummary.amountConsistency
                  : "Not evaluated"}
              </dd>
            </div>
            <div>
              <dt>Route exposure</dt>
              <dd>
                {riskResult
                  ? riskResult.checksSummary.routeExposure
                  : "Not evaluated"}
              </dd>
            </div>
          </dl>
          {riskResult && (
            <div style={{ marginTop: "16px", display: "grid", gap: "10px" }}>
              <div className={styles.reviewCallout}>
                <strong>What to review</strong>
                <span>{riskResult.reviewAction}</span>
              </div>
              <ul className={styles.reasonsList}>
                {riskResult.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section
          className={styles.clarityPanel}
          aria-labelledby="clarity-title"
        >
          <span className={styles.eyebrow}>COMPLEXITY, HIDDEN</span>
          <h2 id="clarity-title">
            You describe the outcome. Pollux handles the path.
          </h2>
          <div className={styles.clarityRows}>
            <div>
              <span>You say</span>
              <strong>“Pay my supplier.”</strong>
            </div>
            <div>
              <span>Pollux plans</span>
              <strong>Intent · checks · rail · handoff</strong>
            </div>
            <div>
              <span>You see</span>
              <strong>A clear status and proof</strong>
            </div>
          </div>
          <details className={styles.technicalDetails}>
            <summary>Technical payment layer</summary>
            <p>
              Pollar remains central to settlement infrastructure. Stellar
              Testnet and USDC proof will appear here only after a real
              confirmed transaction exists.
            </p>
          </details>
        </section>
      </div>

      <section id="rail-demo" className={styles.workbenchHeader}>
        <div>
          <span className={styles.eyebrow}>WORKING RAIL · M3</span>
          <h2>Nigerian bank-transfer sandbox</h2>
          <p>
            A confirmed intent, local translation, risk checks, and the single
            available route must be ready before this in-memory adapter can
            start.
          </p>
        </div>
        <span className={styles.simulationBadge}>Simulated / manual</span>
      </section>

      <div className={styles.grid}>
        <section
          className={`${styles.card} ${styles.flowCard}`}
          aria-labelledby="flow-title"
        >
          <div className={styles.cardTop}>
            <span className={styles.eyebrow}>RAIL EXECUTION</span>
            <span>0{currentStep + 1} / 05</span>
          </div>
          <ol className={styles.progress} aria-label="Transfer progress">
            {steps.map((label, index) => (
              <li
                key={label}
                aria-current={progress[index] === "active" ? "step" : undefined}
                aria-label={`${label}: ${progress[index]}`}
                className={
                  progress[index] === "active" || progress[index] === "complete"
                    ? styles.active
                    : ""
                }
              >
                <span>
                  {progress[index] === "complete"
                    ? "✓"
                    : progress[index] === "blocked"
                      ? "!"
                      : index + 1}
                </span>
                <small>{label}</small>
              </li>
            ))}
          </ol>
          <div aria-live="polite">
            <h2 id="flow-title">{screenTitles[screen]}</h2>
            {screen === "transfer_details" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  startTransfer();
                }}
              >
                <p>
                  Start the working Nigerian bank-transfer adapter only after
                  the reviewed intent and local checks establish the available
                  NGN-to-Bolivia route. The destination estimate remains
                  illustrative.
                </p>
                <div className={styles.notice} role="status">
                  <strong>
                    {journeyPrepared
                      ? "Confirmed plan ready for rail execution"
                      : "Rail execution locked"}
                  </strong>
                  <p>
                    {journeyPrepared
                      ? `${confirmedIntent?.recipient} · ${confirmedIntent?.purpose} · ${confirmedIntent?.destinationCountry}. Starting the rail still requires the button below.`
                      : "Enter a request above, review every parsed field, and choose Use this plan. Pollux will then run local translation and risk checks before making this route available."}
                  </p>
                </div>
                <label className={styles.label} htmlFor="ngn">
                  You send · NGN
                </label>
                <input
                  id="ngn"
                  className={styles.input}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => updateRailAmount(e.target.value)}
                  aria-describedby="amount-help"
                />
                <small id="amount-help">
                  Enter ₦1,000–₦10,000,000, with up to two decimal places. Any
                  change must be reviewed and confirmed again above.
                </small>
                <div className={styles.quote}>
                  <span>Recipient gets · estimate</span>
                  <strong>{money(bob, "BOB")}</strong>
                  <small>Via {usdc.toFixed(2)} USDC · demo fees: 0</small>
                </div>
                <button
                  className={styles.primary}
                  disabled={
                    !valid || !journeyPrepared || !confirmedAmountMatchesRail
                  }
                >
                  Continue to demo deposit →
                </button>
              </form>
            )}
            {screen === "ngn_deposit" && railTransfer && (
              <>
                <p>
                  In a live flow, a payment partner would issue bank details and
                  a unique deposit reference here.
                </p>
                <dl className={styles.details}>
                  <div>
                    <dt>Amount</dt>
                    <dd>
                      {money(
                        railTransfer.expectedAmount.amount,
                        railTransfer.expectedAmount.currency,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Bank account</dt>
                    <dd>{railTransfer.fundingInstructions.displayLabel}</dd>
                  </div>
                  <div>
                    <dt>Reference</dt>
                    <dd>{railTransfer.paymentReference}</dd>
                  </div>
                  <div>
                    <dt>Rail adapter</dt>
                    <dd>NigerianBankTransferAdapter</dd>
                  </div>
                  <div>
                    <dt>Rail state</dt>
                    <dd>{railStateLabels[railTransfer.state]}</dd>
                  </div>
                </dl>
                <p className={styles.notice}>
                  Do not send money. This in-memory adapter has no live bank
                  connection. The deposit action below is simulated.
                </p>
                <button
                  type="button"
                  className={styles.primary}
                  onClick={() =>
                    updateRail((adapter) => adapter.markPaymentSubmitted())
                  }
                >
                  Simulate deposit received →
                </button>
              </>
            )}
            {screen === "rail_verification" && railTransfer && (
              <>
                {railTransfer.state === "payment_submitted" && (
                  <>
                    <p>
                      The simulated payment submission is recorded in memory.
                      Verification has not started and no bank has confirmed it.
                    </p>
                    <dl className={styles.details}>
                      <div>
                        <dt>Payment reference</dt>
                        <dd>{railTransfer.paymentReference}</dd>
                      </div>
                      <div>
                        <dt>Expected amount</dt>
                        <dd>{money(transferNgn, "NGN")}</dd>
                      </div>
                      <div>
                        <dt>Rail state</dt>
                        <dd>{railStateLabels[railTransfer.state]}</dd>
                      </div>
                    </dl>
                    <p className={styles.notice}>
                      M4 operator confirmation is not implemented. This button
                      only advances the in-memory simulated/manual workflow.
                    </p>
                    <button
                      type="button"
                      className={styles.primary}
                      onClick={() =>
                        updateRail((adapter) => adapter.startVerification())
                      }
                    >
                      Begin simulated verification →
                    </button>
                  </>
                )}
                {railTransfer.state === "verifying" && (
                  <>
                    <p>
                      Pollux is comparing the simulated submission with the
                      adapter-owned funding instruction. No bank is connected.
                    </p>
                    <dl className={styles.details}>
                      <div>
                        <dt>Reference match</dt>
                        <dd>Matched · simulated</dd>
                      </div>
                      <div>
                        <dt>Amount match</dt>
                        <dd>{money(transferNgn, "NGN")} · simulated</dd>
                      </div>
                      <div>
                        <dt>Verification mode</dt>
                        <dd>{railTransfer.metadata.verificationMode}</dd>
                      </div>
                      <div>
                        <dt>Rail state</dt>
                        <dd>{railStateLabels[railTransfer.state]}</dd>
                      </div>
                    </dl>
                    <p className={styles.notice}>
                      The actions below simulate a manual verification result
                      inside the sender demo. A separate operator flow is M4.
                    </p>
                    <button
                      type="button"
                      className={styles.primary}
                      onClick={confirmRailVerification}
                    >
                      Accept simulated verification →
                    </button>
                    <button
                      type="button"
                      className={styles.secondary}
                      onClick={() =>
                        updateRail((adapter) =>
                          adapter.failVerification(
                            "Simulated manual verification rejected the deposit.",
                          ),
                        )
                      }
                    >
                      Simulate verification failure
                    </button>
                  </>
                )}
                {railTransfer.state === "failed" && (
                  <>
                    <div className={styles.notice} role="status">
                      <strong>
                        Local rail verification failed · simulated
                      </strong>
                      <p>{railTransfer.failureReason}</p>
                    </div>
                    <p>
                      Settlement remains unavailable. Start a new demo to create
                      a fresh in-memory transfer and reference.
                    </p>
                  </>
                )}
              </>
            )}
            {screen === "usdc_settlement" && railTransfer && (
              <>
                <p>
                  The Nigerian rail is verified in the simulated/manual adapter.
                  Settlement below is a separate, real Pollar payment on Stellar
                  Testnet. The corridor estimate is {usdc.toFixed(2)} USDC.
                </p>
                <dl className={styles.details}>
                  <div>
                    <dt>Nigerian rail</dt>
                    <dd>{railStateLabels[railTransfer.state]}</dd>
                  </div>
                  <div>
                    <dt>Stellar settlement</dt>
                    <dd>
                      {settlementState === "pending"
                        ? `${tx.step} · awaiting confirmed success`
                        : settlementState}
                    </dd>
                  </div>
                  <div>
                    <dt>Transaction hash</dt>
                    <dd>{settlementHash || "None"}</dd>
                  </div>
                </dl>
                <label
                  className={styles.label}
                  htmlFor="settlement-destination"
                >
                  Recipient Stellar address · Testnet
                </label>
                <input
                  id="settlement-destination"
                  className={styles.input}
                  value={settlementDestination}
                  onChange={(event) =>
                    setSettlementDestination(event.target.value)
                  }
                  placeholder="G…"
                  spellCheck={false}
                  disabled={settlementState === "pending"}
                />
                <label className={styles.label} htmlFor="settlement-amount">
                  Settlement amount · USDC
                </label>
                <input
                  id="settlement-amount"
                  className={styles.input}
                  inputMode="decimal"
                  value={settlementAmount}
                  onChange={(event) => setSettlementAmount(event.target.value)}
                  aria-describedby="settlement-amount-help"
                  disabled={settlementState === "pending"}
                />
                <small id="settlement-amount-help">
                  Uses the exact USDC asset and issuer held by the connected
                  wallet. Up to seven decimal places.
                </small>
                <div className={styles.notice}>
                  <strong>Real Stellar Testnet transaction</strong>
                  <p>
                    Local rail verification is simulated and does not imply
                    settlement. Pollar will build, sign, and submit this payment
                    only after the separate confirmation below.
                  </p>
                </div>
                {settlementError && (
                  <div className={styles.notice} role="alert">
                    <strong>Settlement failed</strong>
                    <p>{settlementError}</p>
                  </div>
                )}
                {settlementState === "pending" && (
                  <div className={styles.notice} role="status">
                    <strong>Settlement pending</strong>
                    <p>
                      Pollar transaction state: {tx.step}. Bolivia remains
                      locked until an actual success response is returned.
                    </p>
                  </div>
                )}
                {!settlementReviewOpen ? (
                  <button
                    type="button"
                    className={styles.primary}
                    disabled={
                      settlementState === "pending" ||
                      !isTestnet ||
                      !isAuthenticated ||
                      !enabledUsdcAsset ||
                      !usdcBalance ||
                      !settlementDestination.trim() ||
                      !settlementAmountValid
                    }
                    onClick={() => setSettlementReviewOpen(true)}
                  >
                    Review real testnet payment →
                  </button>
                ) : (
                  <div
                    className={styles.notice}
                    role="group"
                    aria-label="Confirm settlement"
                  >
                    <strong>Confirm real Testnet payment</strong>
                    <p>
                      Send {settlementAmount} USDC to {settlementDestination}.
                      This submits a real Stellar Testnet transaction through
                      Pollar.
                    </p>
                    <button
                      type="button"
                      className={styles.primary}
                      onClick={submitSettlement}
                    >
                      Confirm and submit {settlementAmount} USDC
                    </button>
                    <button
                      type="button"
                      className={styles.secondary}
                      onClick={() => setSettlementReviewOpen(false)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </>
            )}
            {screen === "bolivia_handoff" && railTransfer && (
              <>
                <div
                  className={`${styles.notice} ${styles.successProof}`}
                  role="status"
                >
                  <strong>Settlement succeeded · Stellar Testnet</strong>
                  <p>
                    Actual transaction hash:{" "}
                    <code className={styles.proofHash}>{settlementHash}</code>
                  </p>
                </div>
                <p>
                  Pollar returned a real Stellar Testnet settlement success. The
                  payout partner handoff below is still a mocked downstream
                  preview.
                </p>
                <dl className={styles.details}>
                  <div>
                    <dt>Destination</dt>
                    <dd>Bolivia · demo recipient</dd>
                  </div>
                  <div>
                    <dt>Payout instruction</dt>
                    <dd>{money(settledBob, "BOB")}</dd>
                  </div>
                  <div>
                    <dt>Partner</dt>
                    <dd>Mock adapter · not connected</dd>
                  </div>
                  <div>
                    <dt>Stellar settlement</dt>
                    <dd>{settlementState} · Stellar Testnet</dd>
                  </div>
                  <div>
                    <dt>Transaction hash</dt>
                    <dd className={styles.proofHash}>{settlementHash}</dd>
                  </div>
                </dl>
                <button
                  type="button"
                  className={styles.primary}
                  onClick={() => setHandoffPreview("complete")}
                >
                  Simulate payout handoff →
                </button>
              </>
            )}
            {screen === "complete" && railTransfer && (
              <>
                <div className={styles.complete}>✓</div>
                <p>
                  {money(transferNgn, "NGN")} local rail · {usdc.toFixed(2)}{" "}
                  USDC corridor estimate · {submittedSettlementAmount} USDC real
                  Testnet settlement · {money(settledBob, "BOB")} mock payout
                  estimate
                </p>
                <p>
                  The Nigerian rail verification and Bolivia payout are
                  simulated. The Pollar/Stellar Testnet settlement succeeded and
                  its actual transaction hash is shown below. No real Bolivia
                  payout was made.
                </p>
                <dl className={styles.details}>
                  <div>
                    <dt>Transfer reference</dt>
                    <dd>{railTransfer.paymentReference}</dd>
                  </div>
                  <div>
                    <dt>Nigerian rail</dt>
                    <dd>{railStateLabels[railTransfer.state]}</dd>
                  </div>
                  <div>
                    <dt>Stellar transaction</dt>
                    <dd className={styles.proofHash}>{settlementHash}</dd>
                  </div>
                </dl>
              </>
            )}
            {railError && <p role="alert">{railError}</p>}
          </div>
          {railTransfer && (
            <button
              type="button"
              className={styles.secondary}
              onClick={resetDemo}
            >
              Start a new demo
            </button>
          )}
        </section>
        <aside className={styles.aside}>
          <section className={`${styles.card} ${styles.technicalCard}`}>
            <span className={styles.eyebrow}>TECHNICAL READINESS</span>
            <h2>Pollar connection</h2>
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
            {walletError && <p role="alert">{walletError}</p>}
            <Link
              className={styles.link}
              href={withApiKey("/pollar/wallet/assets")}
            >
              Open wallet assets ↗
            </Link>
          </section>
          <section className={styles.note}>
            <span className={styles.eyebrow}>TRUST BOUNDARIES</span>
            <h3>Clear about what is real.</h3>
            <p>
              Bank deposit → Pollux rail adapter → Pollar/Stellar settlement →
              local payout.
            </p>
            <p>
              Rates are illustrative: 1 USDC = ₦1,500 and Bs 6.90. These are not
              live quotes. Nigerian verification is simulated/manual, Stellar
              settlement uses a separately confirmed real Testnet payment, and
              the Bolivia handoff is mocked.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
