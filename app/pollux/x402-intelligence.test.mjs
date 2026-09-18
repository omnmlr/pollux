// Unit fixtures only: these tests never sign, pay, or represent a live payment.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  inspectAuthEntry,
  signWithDiagnostics,
} from "./x402-signing-diagnostics.ts";
import {
  Address,
  Networks,
  hash,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { createPollarSigner } from "nirium-pollar-adapter";
import { GET } from "../api/pollux/intelligence/route.ts";
import {
  validateChallenge,
  readIntelligence,
  fetchPaidIntelligence,
} from "./x402-intelligence.ts";

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64");
const terms = {
  scheme: "exact",
  network: "stellar:testnet",
  amount: "500000",
  asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  payTo: "GC4Q5TWWXI7IHN6DYCBEKCOWJWCKY4JE2NLKLU5SE3YL44IUUFPKUOPC",
  extra: { areFeesSponsored: true },
};

test("official Nirium conversion preserves the exact Testnet preimage fields", async () => {
  const wallet = "GDVOAUWPT264CLDM7JC6PSJMYQJO4TAVPGYSV3J7BAOVTZVC4ZLEQDPW";
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function:
      xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(terms.asset).toScAddress(),
          functionName: "transfer",
          args: [
            nativeToScVal(wallet, { type: "address" }),
            nativeToScVal(terms.payTo, { type: "address" }),
            nativeToScVal("500000", { type: "i128" }),
          ],
        }),
      ),
    subInvocations: [],
  });
  const payload = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: hash(Buffer.from(Networks.TESTNET)),
      nonce: xdr.Int64.fromString("123"),
      signatureExpirationLedger: 123456,
      invocation,
    }),
  ).toXDR("base64");
  let diagnostic;
  const signer = createPollarSigner(
    {
      address: wallet,
      signAuthEntry: async (entry, options) => {
        diagnostic = await inspectAuthEntry(
          payload,
          entry,
          options.validUntilLedger,
          wallet,
        );
        return {
          status: "error",
          details: "UNIT TEST ONLY: no signature created",
        };
      },
    },
    { network: "stellar:testnet" },
  );
  await assert.rejects(
    signer.signAuthEntry(payload, {
      networkPassphrase: Networks.TESTNET,
      address: wallet,
    }),
    /UNIT TEST ONLY/,
  );
  assert.equal(Object.values(diagnostic.checks).every(Boolean), true);
  assert.equal(diagnostic.invocation.contract, terms.asset);
  assert.deepEqual(diagnostic.invocation.args, [wallet, terms.payTo, "500000"]);
  assert.equal(diagnostic.nonce, "123");
  assert.equal(diagnostic.validUntilLedger, 123456);
});

test("scoped signing observer retains a real error shape before SDK reduction and restores fetch", async (t) => {
  const entry = "UNSIGNED_UNIT_TEST_ENTRY";
  const request = new Request(
    "https://sdk.api.pollar.xyz/v2/tx/sign-auth-entry",
    {
      method: "POST",
      body: JSON.stringify({
        address: "UNIT_TEST_ACCOUNT",
        entryXdr: entry,
        validUntilLedger: 123,
      }),
    },
  );
  const response = Response.json(
    {
      code: "UNIT_TEST_REJECTION",
      message: "Full fixture message",
      accessToken: "DO_NOT_RETAIN",
      signatureExpirationLedger: 123,
    },
    { status: 403 },
  );
  t.mock.method(globalThis, "fetch", async (input) => {
    assert.equal(input, request);
    return response;
  });
  const original = globalThis.fetch;
  const events = [];
  const outcome = await signWithDiagnostics(
    {
      signAuthEntry: async (actualEntry, options) => {
        assert.equal(actualEntry, entry);
        assert.equal(options.validUntilLedger, 123);
        const actualResponse = await fetch(request);
        assert.equal(actualResponse, response);
        return { status: "error" };
      },
    },
    entry,
    { validUntilLedger: 123 },
    (event) => events.push(event),
  );
  assert.match(outcome.details, /UNIT_TEST_REJECTION/);
  assert.match(outcome.details, /Full fixture message/);
  assert.doesNotMatch(JSON.stringify(events), /DO_NOT_RETAIN/);
  assert.match(JSON.stringify(events), /signatureExpirationLedger/);
  assert.equal(globalThis.fetch, original);
  await assert.rejects(
    signWithDiagnostics(
      {
        signAuthEntry: async () => {
          throw new Error("UNIT TEST transport failure");
        },
      },
      entry,
      { validUntilLedger: 123 },
      () => {},
    ),
    /transport failure/,
  );
  assert.equal(globalThis.fetch, original);
});
const challenge = (override) =>
  encode({
    x402Version: 2,
    resource: { url: "https://nirium-agent.fly.dev/api/v1/premium/market" },
    accepts: [{ ...terms, ...override }],
  });

test("only the reviewed Testnet price, asset and recipient can reach signing", () => {
  assert.doesNotThrow(() => validateChallenge(challenge({})));
  for (const changed of [
    { network: "stellar:pubnet" },
    { amount: "500001" },
    { asset: "another-asset" },
    { payTo: "another-recipient" },
    { scheme: "upto" },
    { extra: { areFeesSponsored: false } },
  ])
    assert.throws(() => validateChallenge(challenge(changed)));
  assert.throws(() => validateChallenge(null));
  assert.throws(() => validateChallenge("invalid"));
});

test("no success without a genuine-looking receipt AND protected context", () => {
  const fixtureReceipt = {
    success: true,
    network: "stellar:testnet",
    transaction: "a".repeat(64),
  };
  const fixtureBody = {
    meta: { network: "stellar:testnet" },
    enriched: { networkConditions: "UNIT TEST FIXTURE", feeAlert: "FIXTURE" },
  };
  assert.equal(
    readIntelligence(fixtureBody, encode(fixtureReceipt)).networkConditions,
    "UNIT TEST FIXTURE",
  );
  assert.throws(() => readIntelligence(fixtureBody, null));
  assert.throws(() =>
    readIntelligence(
      fixtureBody,
      encode({ ...fixtureReceipt, success: false }),
    ),
  );
  assert.throws(() =>
    readIntelligence(
      fixtureBody,
      encode({ ...fixtureReceipt, network: "stellar:pubnet" }),
    ),
  );
  assert.throws(() => readIntelligence({}, encode(fixtureReceipt)));
});

test("parses genuine Nirium market response with real tickers and market metrics", () => {
  const fixtureReceipt = {
    success: true,
    network: "stellar:testnet",
    transaction: "b".repeat(64),
  };
  const capturedResponse = {
    tickers: [
      {
        symbol: "XLM",
        price: 0.186552,
        volume24h: null,
        change24h: null,
        network: "testnet",
      },
      {
        symbol: "USDC",
        price: 5.360435696213388,
        volume24h: null,
        change24h: null,
        network: "testnet",
      },
    ],
    market: {
      xlmPrice: 0.186552,
      baseFee: 100,
      sdexSpread: null,
      blendSupplyRate: 0,
      blendBorrowRate: 0,
      cetesRate: 5.57,
      soroswapPoolDepth: 1759.56,
    },
    timestamp: "2026-09-18T11:06:40.943Z",
    network: "testnet",
  };

  const result = readIntelligence(capturedResponse, encode(fixtureReceipt));
  assert.equal(result.hash, "b".repeat(64));
  assert.equal(result.network, "testnet");
  assert.equal(result.timestamp, "2026-09-18T11:06:40.943Z");
  assert.equal(result.baseFee, 100);
  assert.equal(result.xlmPrice, 0.186552);
  assert.equal(result.cetesRate, 5.57);
  assert.equal(result.soroswapPoolDepth, 1759.56);
  assert.equal(result.sdexSpread, null);
  assert.match(result.networkConditions, /100 stroops/);
  assert.match(result.feeAlert, /nominal/i);
  assert.equal(result.tickers.length, 2);
  assert.equal(result.tickers[0].symbol, "XLM");
  assert.equal(result.tickers[1].symbol, "USDC");
});

test("parses flat market structure without nested market key", () => {
  const fixtureReceipt = {
    success: true,
    network: "stellar:testnet",
    transaction: "c".repeat(64),
  };
  const flatResponse = {
    xlmPrice: 0.2,
    baseFee: 250,
    timestamp: "2026-09-18T12:00:00.000Z",
  };

  const result = readIntelligence(flatResponse, encode(fixtureReceipt));
  assert.equal(result.baseFee, 250);
  assert.equal(result.xlmPrice, 0.2);
  assert.match(result.networkConditions, /250 stroops/);
});

test("unverified or Mainnet sessions stop before loading the payer", async () => {
  await assert.rejects(
    fetchPaidIntelligence({
      getAuthState: () => ({ step: "idle" }),
      getNetwork: () => "testnet",
    }),
    /verified Pollar Testnet/,
  );
  await assert.rejects(
    fetchPaidIntelligence({
      getAuthState: () => ({ step: "authenticated", verified: true }),
      getNetwork: () => "mainnet",
    }),
    /verified Pollar Testnet/,
  );
});

test("proxy preserves upstream challenge, signed retry, receipt and body without forwarding app credentials", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, init });
    const paid = init.headers.has("payment-signature");
    return new Response(paid ? '{"fixture":"protected"}' : "{}", {
      status: paid ? 200 : 402,
      headers: paid
        ? {
            "payment-response": "UNIT_TEST_RECEIPT",
            "content-type": "application/json",
          }
        : { "payment-required": challenge({}) },
    });
  });
  const unpaid = await GET(
    new Request("http://localhost:3070/api/pollux/intelligence"),
  );
  assert.equal(unpaid.status, 402);
  assert.equal(unpaid.headers.get("payment-required"), challenge({}));
  assert.equal(await unpaid.text(), "{}");
  const paid = await GET(
    new Request("http://localhost:3070/api/pollux/intelligence", {
      headers: {
        "payment-signature": "UNIT_TEST_SIGNATURE",
        cookie: "UNIT_TEST_COOKIE",
        authorization: "UNIT_TEST_AUTH",
      },
    }),
  );
  assert.equal(paid.status, 200);
  assert.equal(paid.headers.get("payment-response"), "UNIT_TEST_RECEIPT");
  assert.equal(paid.headers.get("cache-control"), "no-store");
  assert.equal(await paid.text(), '{"fixture":"protected"}');
  assert.equal(
    calls[1].init.headers.get("payment-signature"),
    "UNIT_TEST_SIGNATURE",
  );
  assert.equal(calls[1].init.headers.has("cookie"), false);
  assert.equal(calls[1].init.headers.has("authorization"), false);
  assert.equal(
    calls[1].url,
    "https://nirium-agent.fly.dev/api/v1/premium/market",
  );
  assert.equal(calls[1].init.redirect, "error");
});

test("proxy blocks cross-origin calls and reports upstream failure without success", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("UNIT TEST outage");
  });
  const blocked = await GET(
    new Request("http://localhost:3070/api/pollux/intelligence", {
      headers: { origin: "https://unrelated.example" },
    }),
  );
  assert.equal(blocked.status, 403);
  const failed = await GET(
    new Request("http://localhost:3070/api/pollux/intelligence"),
  );
  assert.equal(failed.status, 502);
  assert.match(await failed.text(), /payment status is unknown/);
});
