import type { PollarClient } from "@pollar/core";

export type SigningDiagnostic = {
  stage: string;
  data: Record<string, unknown>;
};

// Diagnostics stay in this page's memory. Never retain headers, session data,
// credentials, or a signed authorization entry.
export function redactSigningError(value: unknown): unknown {
  if (typeof value === "string") {
    return value
      .replace(/\b(Bearer|DPoP)\s+\S+/gi, "$1 [redacted]")
      .replace(
        /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
        "[redacted token]",
      )
      .replace(/\bS[A-Z2-7]{55}\b/g, "[redacted Stellar secret]")
      .replace(
        /\b(?:sec|pub)_(?:testnet|mainnet)_[A-Za-z0-9]+\b/g,
        "[redacted API key]",
      );
  }
  if (Array.isArray(value)) return value.map(redactSigningError);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        /token|secret|password|cookie|^authorization$|dpop|^signature$|signedAuthEntry|private.?key|api.?key/i.test(
          key,
        )
          ? "[redacted]"
          : redactSigningError(item),
      ]),
    );
  }
  return value;
}

export async function inspectAuthEntry(
  payload: string,
  entryXdr: string,
  validUntilLedger: number,
  walletAddress: string,
) {
  const { Address, Networks, scValToNative, xdr } =
    await import("@stellar/stellar-sdk");
  const preimage = xdr.HashIdPreimage.fromXDR(
    payload,
    "base64",
  ).sorobanAuthorization();
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(entryXdr, "base64");
  const credentials = entry.credentials().address();
  const expectedNetworkHash = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(Networks.TESTNET),
      ),
    ),
  )
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  function invocation(value: ReturnType<typeof entry.rootInvocation>): unknown {
    const call = value.function().contractFn();
    return {
      contract: Address.fromScAddress(call.contractAddress()).toString(),
      function: call.functionName().toString(),
      args: call.args().map((arg) => scValToNative(arg)),
      subInvocations: value.subInvocations().map(invocation),
    };
  }
  const checks = {
    testnetNetwork:
      preimage.networkId().toString("hex") === expectedNetworkHash,
    sameWallet:
      Address.fromScAddress(credentials.address()).toString() === walletAddress,
    sameNonce: credentials.nonce().toString() === preimage.nonce().toString(),
    sameExpiration:
      credentials.signatureExpirationLedger() ===
        preimage.signatureExpirationLedger() &&
      validUntilLedger === preimage.signatureExpirationLedger(),
    sameInvocation:
      entry.rootInvocation().toXDR("base64") ===
      preimage.invocation().toXDR("base64"),
    unsigned: credentials.signature().switch().name === "scvVoid",
  };
  // Convert i128/nonce values to decimal strings without precision loss.
  return JSON.parse(
    JSON.stringify(
      {
        network: "stellar:testnet",
        networkPassphrase: Networks.TESTNET,
        networkId: preimage.networkId().toString("hex"),
        walletAddress,
        credentialAddress: Address.fromScAddress(
          credentials.address(),
        ).toString(),
        nonce: credentials.nonce().toString(),
        validUntilLedger,
        entryExpiration: credentials.signatureExpirationLedger(),
        invocation: invocation(entry.rootInvocation()),
        checks,
        preimageXdr: payload,
        unsignedEntryXdr: entryXdr,
      },
      (_key, value) => (typeof value === "bigint" ? value.toString() : value),
    ),
  ) as Record<string, unknown>;
}

/** Observe one SDK call without changing its request, response, signer or retries. */
export async function signWithDiagnostics(
  pollar: Pick<PollarClient, "signAuthEntry">,
  entryXdr: string,
  options: { validUntilLedger: number },
  report: (event: SigningDiagnostic) => void,
) {
  const originalFetch = globalThis.fetch;
  let httpError: Record<string, unknown> | undefined;
  const observedFetch: typeof fetch = async (input, init) => {
    let url: URL;
    try {
      url = new URL(
        input instanceof Request ? input.url : String(input),
        typeof location === "undefined" ? "http://localhost" : location.origin,
      );
    } catch {
      return originalFetch(input, init);
    }
    const isSigning =
      url.origin === "https://sdk.api.pollar.xyz" &&
      url.pathname.endsWith("/tx/sign-auth-entry");
    let matches = false;
    if (isSigning) {
      try {
        const request =
          input instanceof Request ? input.clone() : new Request(input, init);
        const body = await request.json();
        matches = request.method === "POST" && body.entryXdr === entryXdr;
        if (matches)
          report({
            stage: "Pollar HTTP request",
            data: {
              url: `${url.origin}${url.pathname}`,
              method: request.method,
              address: body.address,
              validUntilLedger: body.validUntilLedger,
              entryXdrUnchanged: body.entryXdr === entryXdr,
              expirationUnchanged:
                body.validUntilLedger === options.validUntilLedger,
            },
          });
      } catch {
        /* Observation must not change SDK behavior. */
      }
    }
    const response = await originalFetch(input, init);
    if (matches && !response.ok) {
      let body: unknown;
      try {
        body = await response.clone().json();
      } catch {
        body = await response.clone().text();
      }
      httpError = {
        status: response.status,
        statusText: response.statusText,
        body: redactSigningError(body),
      };
      report({
        stage: "Pollar HTTP error (before SDK reduction)",
        data: httpError,
      });
    }
    return response;
  };
  globalThis.fetch = observedFetch;
  try {
    const outcome = await pollar.signAuthEntry(entryXdr, options);
    report({
      stage: "Pollar signAuthEntry outcome",
      data:
        outcome.status === "signed"
          ? { status: outcome.status, signedAuthEntry: "[not retained]" }
          : (redactSigningError(outcome) as Record<string, unknown>),
    });
    if (outcome.status === "error" && httpError) {
      return { ...outcome, details: JSON.stringify(httpError) };
    }
    return outcome;
  } finally {
    if (globalThis.fetch === observedFetch) globalThis.fetch = originalFetch;
  }
}
