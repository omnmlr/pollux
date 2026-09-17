# Project Pollux — Build Plan

## Goal

Build a working hackathon MVP demonstrating how Pollux can connect African
last-mile payment rails to Pollar's settlement infrastructure.

Primary demo corridor:

Nigeria NGN
→ Pollux
→ Pollar
→ Stellar USDC
→ Bolivia BOB

The Nigerian local-payment verification and Bolivia payout may be simulated or
semi-manual for the hackathon, but the Pollar/Stellar portion should use the real
testnet SDK wherever possible.

---

## Current Implementation State

A previous implementation pass has already created an initial `/pollux` route.

Currently implemented:

- Initial NGN → verification → USDC → mocked BOB walkthrough.
- Invalid amount handling.
- Illustrative FX labelling.
- Simulated steps are identified as simulated.
- Real settlement is intentionally not presented as successful.
- Existing Pollar provider/integration is reused.

Still unresolved:

- Real USDC settlement has not been completed.
- The current user wallet's USDC trustline is blocked by an insufficient-XLM reserve issue.
- A pre-existing TypeScript issue exists elsewhere in the Pollar starter demo and should remain separate from Pollux-specific verification.

Treat the existing `/pollux` implementation as preliminary work to inspect and improve, not as a completed milestone.

---

## Architecture

### African Side

The user chooses an amount to send in NGN.

Pollux creates a local funding instruction through a Rail Adapter.

For the MVP:

`NigerianBankTransferAdapter`

The adapter should represent:

- Funding instructions
- Payment reference
- Amount expected
- Verification state
- Operator confirmation
- Rail metadata

The verification may initially be simulated/manual.

### Settlement Layer

After local funding is verified:

Pollux
→ Pollar SDK
→ Stellar Testnet
→ USDC

The application should expose real settlement information when available,
including:

- Wallet
- Asset
- Amount
- Status
- Stellar transaction hash
- Explorer link if available

Never fabricate these values.

### Latin America Side

After successful settlement, Pollux presents the Bolivia BOB payout handoff.

For the MVP this may be mocked/documented.

It must be clearly labelled as a demo or simulated payout when it is not a live
transaction.

---

## Milestones

### M0 — Preserve Baseline

Goal:

Keep the official Pollar demo working before major Pollux changes.

Requirements:

- Pollar login works.
- User wallet creation works.
- Testnet remains selected.
- `.env.local` remains ignored.
- Existing SDK integration remains available.

Status:

Baseline preserved.

Known blocker:

The current user-wallet USDC trustline has encountered an insufficient-XLM
reserve error. This must be resolved before real USDC settlement is considered
complete.

---

### M1 — Pollux Product Shell

Build Pollux as a recognizable product rather than a generic Pollar demo page.

Requirements:

- Pollux branding.
- Clear African last-mile infrastructure positioning.
- Dedicated `/pollux` route.
- Preserve access to underlying Pollar functionality.

---

### M2 — Nigeria → Bolivia Transfer Experience

Build the primary transfer walkthrough.

User enters:

- NGN amount.
- Recipient/payout information needed for the demo.

Show:

NGN Funding
→ Verification
→ USDC Settlement
→ BOB Payout

Requirements:

- Invalid amounts blocked.
- Illustrative FX clearly labelled.
- No fake live quotes.
- User always knows which stage is active.

---

### M3 — Nigerian Bank Transfer Rail Adapter

Create a clean abstraction for the Nigerian funding rail.

Initial adapter:

`NigerianBankTransferAdapter`

It should support states such as:

- awaiting_payment
- payment_submitted
- verifying
- verified
- failed

Future payment methods should be able to implement the same interface.

Do not build future adapters yet unless the MVP is already complete.

---

### M4 — Operator Confirmation

Create a simple demo operator flow that can confirm a simulated Nigerian bank
transfer.

Requirements:

- Payment reference visible.
- Amount visible.
- Verification action.
- Status transition reflected in sender flow.
- Clearly state that confirmation is simulated/semi-manual.

---

### M5 — Real Pollar / Stellar Settlement

Once Nigerian funding is verified, trigger the real Pollar testnet settlement
path.

Requirements:

- Real Pollar SDK call.
- Real connected wallet.
- Real Stellar Testnet operation.
- Real result/status.
- No fabricated success state.

Current dependency:

Resolve the user-wallet USDC trustline / XLM reserve issue.

---

### M6 — Settlement Proof

Display evidence of real testnet usage.

Requirements:

- Transaction status.
- Transaction hash.
- Stellar network indication.
- Explorer link when supported.
- Copy transaction hash control if useful.

The transaction hash must come from the actual transaction response.

---

### M7 — Bolivia BOB Handoff

Show the final payout handoff.

For the hackathon this can be mocked/documented if a live Bolivia payout is not
available.

Requirements:

- BOB amount.
- Destination/payout method.
- Handoff state.
- Clear "Demo" or "Simulated" label when appropriate.

---

### M8 — Modular Rail Architecture

Demonstrate that Pollux can support additional African rails without pretending
they are already integrated.

Architecture should allow future adapters such as:

- MobileMoneyAdapter
- P2PAdapter
- AgentNetworkAdapter
- BankTransferAdapter for other countries

The demo only needs one working African adapter.

---

### M9 — Submission Polish

Before submission:

- Test the complete walkthrough.
- Verify mobile/desktop usability.
- Remove confusing starter-demo wording from the Pollux experience.
- Ensure simulated steps are labelled.
- Ensure Pollar integration is visually obvious.
- Verify the real Stellar transaction proof.
- Deploy the demo.
- Prepare a concise README.
- Prepare demo video/script.
- Prepare architecture diagram.
- Prepare submission screenshots.

---

## Non-Goals Before MVP Completion

Do not spend critical hackathon time on:

- Production Nigerian banking integrations.
- Mainnet.
- Multiple African countries.
- Multiple payment rails.
- Complex KYC implementation.
- Large admin systems.
- Premature database infrastructure.
- x402 unless the core submission is already working.
- Cosmetic animation that delays the end-to-end demo.

Working infrastructure proof comes first.
