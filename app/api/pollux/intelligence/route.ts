// Fixed upstream: this is not an open proxy and never receives wallet keys.
const UPSTREAM = "https://nirium-agent.fly.dev/api/v1/premium/market";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const origin = request.headers.get("origin");
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    (origin && origin !== new URL(request.url).origin)
  ) {
    return Response.json(
      { error: "Same-origin requests only." },
      { status: 403 },
    );
  }

  const headers = new Headers({ Accept: "application/json" });
  // Forward only x402 credentials, never the app's cookies or Authorization.
  for (const name of ["payment-signature", "x-payment"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  try {
    const upstream = await fetch(UPSTREAM, {
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(90_000),
    });
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    for (const name of [
      "content-type",
      "payment-required",
      "payment-response",
      "x-payment-response",
      "www-authenticate",
      "retry-after",
    ]) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    return new Response(await upstream.arrayBuffer(), {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    // A timeout after a signed retry is ambiguous; do not retry or claim unpaid.
    return Response.json(
      {
        error:
          "Nirium request failed or timed out. If signing occurred, check your wallet before retrying; payment status is unknown.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
