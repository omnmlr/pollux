import Link from "next/link";
import { X402Intelligence } from "../X402Intelligence";

export default function X402Page() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <h1>Pollux · standalone x402 intelligence</h1>
      <p>
        Request real Nirium network context using Pollar and Stellar Testnet.
        This standalone check does not start or advance a cross-border transfer.
      </p>
      <X402Intelligence disabled={false} />
      <Link href="/pollux">Back to Pollux</Link>
    </main>
  );
}
