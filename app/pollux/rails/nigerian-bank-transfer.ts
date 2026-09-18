import {
  InvalidRailTransitionError,
  type PaymentRailAdapter,
  type RailFundingInstructions,
  type RailProviderMetadata,
  type RailTransferSnapshot,
  type RailTransitionOptions,
} from "./types";

export const NIGERIAN_BANK_TRANSFER_STATES = [
  "awaiting_payment",
  "payment_submitted",
  "verifying",
  "verified",
  "failed",
] as const;

export type NigerianBankTransferState =
  (typeof NIGERIAN_BANK_TRANSFER_STATES)[number];

export type NigerianBankTransferMetadata = RailProviderMetadata &
  Readonly<{
    providerId: "pollux-demo-ng-bank";
    providerName: "Pollux Nigerian Bank Transfer Demo Rail";
    countryCode: "NG";
    paymentMethod: "bank_transfer";
    verificationMode: "simulated_manual";
    liveConnection: false;
  }>;

export type NigerianBankTransferFundingInstructions = RailFundingInstructions &
  Readonly<{
    kind: "bank_transfer";
    displayLabel: "Demo only · no payable account";
    payable: false;
  }>;

export type NigerianBankTransferSnapshot = RailTransferSnapshot<
  NigerianBankTransferState,
  NigerianBankTransferMetadata,
  NigerianBankTransferFundingInstructions,
  "NGN"
>;

const metadata: NigerianBankTransferMetadata = {
  providerId: "pollux-demo-ng-bank",
  providerName: "Pollux Nigerian Bank Transfer Demo Rail",
  countryCode: "NG",
  paymentMethod: "bank_transfer",
  verificationMode: "simulated_manual",
  liveConnection: false,
};

const fundingInstructions: NigerianBankTransferFundingInstructions = {
  kind: "bank_transfer",
  displayLabel: "Demo only · no payable account",
  payable: false,
};

const allowedTransitions: Record<
  NigerianBankTransferState,
  readonly NigerianBankTransferState[]
> = {
  awaiting_payment: ["payment_submitted", "failed"],
  payment_submitted: ["verifying", "failed"],
  verifying: ["verified", "failed"],
  verified: [],
  failed: [],
};

function copySnapshot(
  snapshot: NigerianBankTransferSnapshot,
): NigerianBankTransferSnapshot {
  return {
    ...snapshot,
    expectedAmount: { ...snapshot.expectedAmount },
    metadata: { ...snapshot.metadata },
    fundingInstructions: { ...snapshot.fundingInstructions },
  };
}

function createPaymentReference() {
  return `PLX-DEMO-${globalThis.crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export class NigerianBankTransferAdapter implements PaymentRailAdapter<
  NigerianBankTransferState,
  NigerianBankTransferMetadata,
  NigerianBankTransferFundingInstructions,
  "NGN"
> {
  readonly adapterType = "nigerian_bank_transfer";
  private snapshot: NigerianBankTransferSnapshot;

  private constructor(expectedAmountNgn: number) {
    this.snapshot = {
      state: "awaiting_payment",
      expectedAmount: { amount: expectedAmountNgn, currency: "NGN" },
      paymentReference: createPaymentReference(),
      metadata,
      fundingInstructions,
      failureReason: null,
    };
  }

  static create(expectedAmountNgn: number) {
    if (!Number.isFinite(expectedAmountNgn) || expectedAmountNgn <= 0) {
      throw new Error("Expected NGN amount must be a positive number.");
    }

    return new NigerianBankTransferAdapter(expectedAmountNgn);
  }

  getSnapshot() {
    return copySnapshot(this.snapshot);
  }

  canTransitionTo(nextState: NigerianBankTransferState) {
    return allowedTransitions[this.snapshot.state].includes(nextState);
  }

  transitionTo(
    nextState: NigerianBankTransferState,
    options: RailTransitionOptions = {},
  ) {
    if (!this.canTransitionTo(nextState)) {
      throw new InvalidRailTransitionError(this.snapshot.state, nextState);
    }

    const failureReason = options.failureReason?.trim();
    if (nextState === "failed" && !failureReason) {
      throw new Error("A failed rail transition requires a reason.");
    }

    this.snapshot = {
      ...this.snapshot,
      state: nextState,
      failureReason: nextState === "failed" ? (failureReason ?? null) : null,
    };

    return this.getSnapshot();
  }

  markPaymentSubmitted() {
    return this.transitionTo("payment_submitted");
  }

  startVerification() {
    return this.transitionTo("verifying");
  }

  confirmVerification() {
    return this.transitionTo("verified");
  }

  failVerification(reason: string) {
    return this.transitionTo("failed", { failureReason: reason });
  }
}
