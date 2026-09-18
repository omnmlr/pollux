export type RailMoney<TCurrency extends string = string> = Readonly<{
  amount: number;
  currency: TCurrency;
}>;

export type RailProviderMetadata = Readonly<{
  providerId: string;
  providerName: string;
  countryCode: string;
  paymentMethod: string;
  verificationMode: "simulated_manual" | "live";
  liveConnection: boolean;
}>;

export type RailFundingInstructions = Readonly<{
  kind: string;
  displayLabel: string;
  payable: boolean;
}>;

export type RailTransitionOptions = Readonly<{
  failureReason?: string;
}>;

export type RailTransferSnapshot<
  TState extends string,
  TMetadata extends RailProviderMetadata,
  TInstructions extends RailFundingInstructions,
  TCurrency extends string = string,
> = Readonly<{
  state: TState;
  expectedAmount: RailMoney<TCurrency>;
  paymentReference: string;
  metadata: TMetadata;
  fundingInstructions: TInstructions;
  failureReason: string | null;
}>;

export interface PaymentRailAdapter<
  TState extends string,
  TMetadata extends RailProviderMetadata,
  TInstructions extends RailFundingInstructions,
  TCurrency extends string = string,
> {
  readonly adapterType: string;
  getSnapshot(): RailTransferSnapshot<
    TState,
    TMetadata,
    TInstructions,
    TCurrency
  >;
  canTransitionTo(nextState: TState): boolean;
  transitionTo(
    nextState: TState,
    options?: RailTransitionOptions,
  ): RailTransferSnapshot<TState, TMetadata, TInstructions, TCurrency>;
}

export class InvalidRailTransitionError extends Error {
  constructor(currentState: string, nextState: string) {
    super(`Cannot transition rail from ${currentState} to ${nextState}.`);
    this.name = "InvalidRailTransitionError";
  }
}
