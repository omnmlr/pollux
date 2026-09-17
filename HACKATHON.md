# Project Pollux — Hackathon Strategy

## Mission

Build the clearest possible demonstration that Pollar can become useful at the
African last mile through Pollux.

Pollux should answer:

"How does someone move from a local African payment method into Pollar's
cross-border settlement infrastructure?"

Our answer:

Nigeria Bank Transfer
→ Pollux
→ Pollar
→ Stellar USDC
→ Bolivia BOB

---

## Judging Priorities

Optimize every major decision around:

1. Working end-to-end payment flow.
2. Quality of Pollar SDK integration.
3. Proof of real usage.
4. Project clarity.

If a feature does not improve one of these four things, question whether it is
worth building before submission.

---

## Hackathon Cheat Code

### One Rail That Works Beats Five Fake Rails

Do not pretend Pollux already supports every African payment method.

Demonstrate one Nigerian bank-transfer rail clearly and architect the system so
additional adapters are believable.

Architecture communicates scalability.

The demo proves execution.

---

### Make Pollar Impossible to Miss

The submission is for a Pollar integration challenge.

Pollar must not look like an incidental API hidden behind the product.

The demo should visibly communicate:

Local Rail
→ Pollux
→ Pollar
→ Stellar

When real settlement happens, show it.

---

### Proof Beats Claims

The strongest evidence is not:

"Pollux uses Stellar."

The stronger evidence is:

- Connected Pollar wallet.
- Real Stellar Testnet transaction.
- Real transaction hash.
- Real transaction status.
- Real asset movement where possible.

Never fake this evidence.

---

### Build Infrastructure, Demo It Like a Product

Pollux's long-term idea is infrastructure.

The hackathon demo still needs to be understandable by a human immediately.

The user should not need to understand Stellar, trustlines, adapters, or SDK
architecture before completing the demo.

Expose technical proof after the flow makes sense.

---

### Make the Differentiator Obvious

Pollux is not:

"Send money from Nigeria to Bolivia."

Pollux is:

"A modular African last-mile rail layer for Pollar."

The Nigeria → Bolivia corridor is the proof-of-concept.

The architecture should communicate that another African payment rail could be
plugged in without rebuilding the settlement layer.

---

### Be Extremely Honest About Simulation

The African bank-transfer verification may be simulated/semi-manual.

The Bolivia payout may be mocked.

That is acceptable for the MVP when clearly labelled.

Never make a simulated step look like a live banking transaction.

This protects credibility and makes the real Pollar/Stellar portion more
valuable.

---

## Ideal Demo Story

The demo should be understandable in roughly 60–90 seconds.

### Act 1 — Problem

"Africa has many fragmented local payment rails. Pollar handles global
settlement, but connecting those local rails repeatedly is expensive."

### Act 2 — Pollux

"Pollux standardizes those African last-mile rails behind modular adapters."

Show:

Nigeria Bank Transfer
→ Pollux Rail Adapter
→ Pollar
→ Stellar USDC
→ Bolivia

### Act 3 — Payment

Enter an NGN amount.

Generate bank-transfer instructions.

Confirm the local payment.

Watch Pollux move through verification.

Trigger Pollar settlement.

### Act 4 — Proof

Show:

- Pollar wallet
- USDC settlement
- Stellar Testnet
- Transaction hash/status

This is the technical proof.

### Act 5 — Destination

Show the Bolivia BOB handoff.

If mocked, state that directly.

### Act 6 — Scale

Briefly show the adapter architecture:

Nigeria Bank Transfer ✓

Mobile Money
P2P
Agent Network
Other African Banks

The message:

"Pollux doesn't replace Pollar. Pollux gives Pollar a reusable African last
mile."

---

## UI Priorities

The primary transfer screen should make the route visually obvious.

Prefer:

NGN
Nigeria
↓
Pollux Rail
↓
Pollar
↓
Stellar USDC
↓
BOB
Bolivia

The user should always know:

- What stage they are in.
- Which parts are local.
- Which part uses Pollar.
- Which step is real.
- Which step is simulated.
- Whether settlement succeeded.

---

## What Not To Waste Time On

Avoid feature spam.

Do not prioritize:

- Huge dashboards.
- Ten unfinished rail integrations.
- Unnecessary AI features.
- Fancy blockchain jargon.
- Mainnet.
- Premature authentication redesign.
- A complex backend when local demo state is enough.
- x402 before the core flow works.
- Animations that obscure the payment flow.

A polished working corridor is more compelling than a giant unfinished platform.

---

## Final Submission Checklist

Before submitting, we must be able to answer "yes" to:

Does the demo run?

Can a judge understand Pollux quickly?

Is Pollar central to the architecture?

Does the Pollar SDK perform real work?

Can we show proof of real testnet usage?

Can we show a real Stellar transaction hash?

Are simulated steps clearly identified?

Does the demo explain why Pollux is different from a normal remittance UI?

Does the adapter architecture make expansion credible?

Can we demonstrate the full flow without manually explaining broken pieces?

If any answer is "no", prioritize that before adding another feature.
