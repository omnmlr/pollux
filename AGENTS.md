# Project Pollux — Agent Guidelines

This repository is being adapted from the official Pollar Next.js demo for the
Pollar Hackathon.

The priority is to produce a reliable, demonstrable hackathon submission without
breaking the existing Pollar SDK integration.

## Core Rules

- Never expose secrets, private keys, API secrets, or credentials.
- Never print the contents of `.env.local`.
- Never commit `.env.local`.
- Do not modify `.env.local` unless explicitly instructed by the user.
- Use Pollar Testnet only.
- Never initiate Mainnet transactions.
- Never fabricate a transaction, wallet state, Stellar hash, payment confirmation,
  or SDK response.
- Any simulated or mocked action must be clearly labelled as simulated/mock.
- Preserve working Pollar authentication and wallet functionality.
- Do not rewrite or remove unrelated Pollar demo functionality unless it directly
  blocks Pollux.
- Prefer small, reversible changes.
- Avoid unnecessary dependencies.
- Prefer simple, readable TypeScript and React.
- Reuse existing Pollar SDK hooks/components where practical instead of rebuilding
  SDK functionality.
- Do not disable tests, lint rules, or type checks just to make a change pass.
- Do not silently fix unrelated starter-demo errors unless they block Pollux.
- Keep real settlement logic separate from simulated African and Bolivian rail
  logic.

## Verification

After meaningful changes:

1. Confirm the Pollux page loads.
2. Run the relevant lint/type checks.
3. Test the changed user flow manually.
4. Verify Pollar authentication still works.
5. Verify no secret files have become tracked.
6. Report unrelated pre-existing errors separately.

If full-project TypeScript/lint checks fail because of an existing unrelated demo
issue, document that issue and still verify Pollux-specific files independently.

## Git Safety

Before committing:

- Run `git status`.
- Ensure `.env.local` is not staged.
- Do not use broad staging commands if unrelated files are present.
- Prefer explicitly staging Pollux files.

Do not commit secrets.

## Product Integrity

Pollux must clearly distinguish between:

- Real Pollar SDK functionality.
- Real Stellar testnet activity.
- Simulated Nigerian local-rail verification.
- Mocked/documented Bolivia payout handoff.

A fake successful transaction is worse than a clearly displayed blocked or
pending state.

## Product Direction

Pollux is not intended to be presented as another generic remittance app.

Pollux is a modular African last-mile payment rail layer that connects African
local payment methods to Pollar/Stellar settlement infrastructure.

Reference flow:

NGN Bank Transfer
→ Pollux Rail Adapter
→ Local Payment Verification
→ Pollar
→ Stellar USDC
→ Bolivia BOB Payout Handoff

The initial MVP should implement one African rail extremely well:

Nigeria Bank Transfer.

Future adapters may include:

- Mobile Money
- P2P Liquidity
- Agent Networks
- Additional African bank-transfer rails

Do not build those future integrations merely to increase feature count.
