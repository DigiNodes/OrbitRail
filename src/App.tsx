import { useEffect, useRef, useState } from "react";
import {
  Account,
  Address,
  nativeToScVal,
  Operation,
  rpc,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { createSmartAccountMppxClient } from "./mpp/smart-account-charge-client";
import {
  createCallContractContext,
  createSpendingLimitParams,
  IndexedDBStorage,
  LEDGERS_PER_DAY,
  SmartAccountKit,
} from "smart-account-kit";

const TESTNET = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  accountWasmHash:
    "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifierAddress:
    "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  ed25519VerifierAddress:
    "CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4",
  nativeTokenContract:
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  spendingLimitPolicy:
    "CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5",
  relayerUrl:
    "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev",
} as const;

const DEFAULT_TESTNET_RECIPIENT =
  "GD2NBCZJGYYDKVBHXHM3DR5KPGKTVVZYKOLIMV7R6IMP6QUT6RMEXMLV";

type WalletState = { contractId: string; credentialId: string };
type LogEntry = { id: number; message: string; kind: "info" | "success" | "error" };
type TestOutcome = { name: string; status: "PASS" | "FAIL"; detail: string };

const STROOPS_PER_XLM = 10_000_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatDiagnostics(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, item: unknown) =>
      typeof item === "bigint" ? item.toString() : item,
    2
  );
}

export default function App() {
  const kitRef = useRef<SmartAccountKit | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [recipient, setRecipient] = useState(DEFAULT_TESTNET_RECIPIENT);
  const [mppEndpoint, setMppEndpoint] = useState(import.meta.env.VITE_MPP_RESOURCE_URL?.trim() || "");
  const [limitXlm, setLimitXlm] = useState("5");
  const [policyRuleId, setPolicyRuleId] = useState<number | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [outcomes, setOutcomes] = useState<TestOutcome[]>([]);

  const log = (message: string, kind: LogEntry["kind"] = "info") => {
    setLogs((current) => [
      { id: Date.now() + Math.random(), message, kind },
      ...current,
    ].slice(0, 30));
  };

  useEffect(() => {
    let active = true;
    const kit = new SmartAccountKit({
      rpcUrl: TESTNET.rpcUrl,
      networkPassphrase: TESTNET.networkPassphrase,
      accountWasmHash: TESTNET.accountWasmHash,
      webauthnVerifierAddress: TESTNET.webauthnVerifierAddress,
      ed25519VerifierAddress: TESTNET.ed25519VerifierAddress,
      storage: new IndexedDBStorage(),
      rpName: "OrbitRail Testnet Harness",
      relayerUrl: import.meta.env.VITE_RELAYER_URL?.trim() || TESTNET.relayerUrl,
    });
    kitRef.current = kit;

    void (async () => {
      try {
        log("Initializing Smart Account Kit for Stellar Testnet.");
        const restored = await kit.connectWallet();
        if (!active) return;
        if (restored) {
          setWallet({
            contractId: restored.contractId,
            credentialId: restored.credentialId,
          });
          log(`Restored smart account ${restored.contractId}`, "success");
          await discoverPolicyRule(kit);
        } else {
          log("No saved Testnet wallet found. Create one to continue.");
        }
      } catch (error) {
        if (active) log(`Wallet restore failed: ${errorMessage(error)}`, "error");
      } finally {
        if (active) setReady(true);
      }
    })();

    return () => {
      active = false;
    };
    // The kit is initialized once for this page session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function discoverPolicyRule(kit: SmartAccountKit) {
    const rules = await kit.rules.list();
    const rule = rules.find(
      (candidate) =>
        candidate.context_type.tag === "CallContract" &&
        String(candidate.context_type.values?.[0]) === TESTNET.nativeTokenContract &&
        candidate.policies.includes(TESTNET.spendingLimitPolicy)
    );
    setPolicyRuleId(rule?.id ?? null);
    if (rule) {
      log(`Found token-scoped spending policy on context rule ${rule.id}.`, "success");
    }
  }

  async function createWallet() {
    const kit = kitRef.current;
    if (!kit) return;
    setBusy("Creating passkey wallet…");
    try {
      const created = await kit.createWallet("OrbitRail Testnet Harness", "OrbitRail Tester", {
        autoSubmit: true,
      });
      if (!created.submitResult?.success) {
        throw new Error(
          created.submitResult?.error?.message ??
            "Wallet deployment did not complete. Check the relayer response and pending credential state."
        );
      }
      setWallet({
        contractId: created.contractId,
        credentialId: created.credentialId,
      });
      log(`Testnet smart account deployed: ${created.contractId}`, "success");
      log("Wallet created with a browser passkey. The passkey remains on this device/browser profile.");
    } catch (error) {
      log(`Wallet creation failed: ${errorMessage(error)}`, "error");
    } finally {
      setBusy(null);
    }
  }

  async function connectWallet() {
    const kit = kitRef.current;
    if (!kit) return;
    setBusy("Connecting passkey…");
    try {
      const connected = await kit.connectWallet({ prompt: true });
      if (!connected) throw new Error("No wallet was connected.");
      setWallet({
        contractId: connected.contractId,
        credentialId: connected.credentialId,
      });
      log(`Connected smart account: ${connected.contractId}`, "success");
      await discoverPolicyRule(kit);
    } catch (error) {
      log(`Wallet connection failed: ${errorMessage(error)}`, "error");
    } finally {
      setBusy(null);
    }
  }

  async function fundWallet() {
    const kit = kitRef.current;
    if (!kit || !wallet) return;
    setBusy("Requesting Testnet funding…");
    try {
      const result = await kit.fundWallet(TESTNET.nativeTokenContract);
      if (!result.success) throw new Error(result.error.message);
      log("Friendbot funding completed for the Testnet smart account.", "success");
      log("Funding is test-only and does not represent production liquidity.");
    } catch (error) {
      log(`Funding failed: ${errorMessage(error)}`, "error");
    } finally {
      setBusy(null);
    }
  }

  async function configureSpendingLimit() {
    const kit = kitRef.current;
    if (!kit || !wallet) return;
    const limit = Number(limitXlm);
    if (!Number.isFinite(limit) || limit <= 0 || limit > 1000) {
      log("Enter a positive spending limit up to 1,000 XLM.", "error");
      return;
    }

    setBusy("Configuring token-scoped policy…");
    try {
      const rules = await kit.rules.list();
      const existing = rules.find(
        (candidate) =>
          candidate.context_type.tag === "CallContract" &&
          String(candidate.context_type.values?.[0]) === TESTNET.nativeTokenContract
      );
      if (existing) {
        if (existing.policies.includes(TESTNET.spendingLimitPolicy)) {
          setPolicyRuleId(existing.id);
          log(`A spending-limit policy is already attached to token rule ${existing.id}; no duplicate was created.`, "success");
          return;
        }
        throw new Error(
          `A CallContract rule for this token already exists (rule ${existing.id}) without the OrbitRail spending policy. Use a fresh Testnet wallet for this isolated experiment.`
        );
      }

      const defaultRule = rules.find((candidate) => candidate.context_type.tag === "Default");
      if (!defaultRule) throw new Error("Could not find the wallet's Default context rule.");

      const limitStroops = BigInt(Math.round(limit * STROOPS_PER_XLM));
      const params = createSpendingLimitParams(limitStroops, LEDGERS_PER_DAY);
      const encodedParams = kit.convertPolicyParams("spending_limit", params);
      const policies = new Map<string, unknown>([
        [TESTNET.spendingLimitPolicy, encodedParams],
      ]);

      const tx = await kit.rules.add(
        createCallContractContext(TESTNET.nativeTokenContract),
        "OrbitRail XLM limit",
        defaultRule.signers,
        policies
      );
      const submitted = await kit.signAndSubmitAdmin(tx);
      if (!submitted.success) throw new Error(submitted.error.message);

      const updatedRules = await kit.rules.list();
      const createdRule = updatedRules.find(
        (candidate) =>
          candidate.context_type.tag === "CallContract" &&
          String(candidate.context_type.values?.[0]) === TESTNET.nativeTokenContract &&
          candidate.policies.includes(TESTNET.spendingLimitPolicy)
      );
      if (!createdRule) throw new Error("Transaction succeeded, but the policy rule was not discoverable after confirmation.");

      setPolicyRuleId(createdRule.id);
      log(`Spending limit configured: ${limit} XLM over ${LEDGERS_PER_DAY.toLocaleString()} ledgers (~24 hours), rule ${createdRule.id}.`, "success");
      log("The policy is scoped to the native XLM token contract and inherits the Default rule's signer set.");
    } catch (error) {
      log(`Policy configuration failed: ${errorMessage(error)}`, "error");
    } finally {
      setBusy(null);
    }
  }

  async function runTransfer(test: "within" | "over") {
    const kit = kitRef.current;
    if (!kit || !wallet) return;
    if (!policyRuleId) {
      log("Configure the token-scoped spending-limit policy before running payment tests.", "error");
      return;
    }
    if (!recipient.trim()) {
      log("Enter a Testnet G-address recipient before running a transfer.", "error");
      return;
    }

    const configuredLimit = Number(limitXlm);
    const amount = test === "within" ? 0.5 : configuredLimit + 0.5;
    setBusy(test === "within" ? "Testing allowed transfer…" : "Testing over-limit rejection…");
    try {
      log(`Submitting ${amount} XLM direct token transfer from ${wallet.contractId} to ${recipient.trim()}.`);
      const result = await kit.transfer(TESTNET.nativeTokenContract, recipient.trim(), amount);
      const detail = result.success
        ? `Transaction confirmed: ${result.hash}`
        : `Transaction rejected: ${result.error.message}`;
      const policyRejected =
        !result.success && /SpendingLimitExceeded/i.test(result.error.message);

      const passed =
        test === "within"
          ? result.success
          : policyRejected;

      const outcome: TestOutcome = {
        name: test === "within" ? "Within-limit transfer" : "Over-limit policy rejection",
        status: passed ? "PASS" : "FAIL",
        detail,
      };
      setOutcomes((current) => [outcome, ...current].slice(0, 10));
      log(
        `${outcome.name}: ${outcome.status}. ${detail}`,
        passed ? "success" : "error"
      );
    } catch (error) {
      const detail = errorMessage(error);
      const policyRejected = /SpendingLimitExceeded/i.test(detail);
      const passed = test === "over" && policyRejected;
      const outcome: TestOutcome = {
        name: test === "within" ? "Within-limit transfer" : "Over-limit policy rejection",
        status: passed ? "PASS" : "FAIL",
        detail,
      };
      setOutcomes((current) => [outcome, ...current].slice(0, 10));
      log(`${outcome.name}: ${outcome.status}. ${detail}`, passed ? "success" : "error");
    } finally {
      setBusy(null);
    }
  }

  async function diagnoseOverLimit() {
    const kit = kitRef.current;
    if (!kit || !wallet || policyRuleId === null) return;
    const amount = Number(limitXlm) + 0.5;
    setBusy("Inspecting signed authorization diagnostics…");
    try {
      const source = new Account(
        "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
        "0"
      );
      const token = Address.fromString(TESTNET.nativeTokenContract).toScAddress();
      const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
        new xdr.InvokeContractArgs({
          contractAddress: token,
          functionName: "transfer",
          args: [
            xdr.ScVal.scvAddress(Address.fromString(wallet.contractId).toScAddress()),
            xdr.ScVal.scvAddress(Address.fromString(recipient.trim()).toScAddress()),
            nativeToScVal(BigInt(Math.round(amount * STROOPS_PER_XLM)), { type: "i128" }),
          ],
        })
      );
      const unsigned = new TransactionBuilder(source, {
        fee: "100",
        networkPassphrase: TESTNET.networkPassphrase,
      })
        .addOperation(Operation.invokeHostFunction({ func, auth: [] }))
        .setTimeout(60)
        .build();

      log("Simulating the over-limit XLM transfer to obtain its Soroban authorization entry.");
      const initial = await kit.rpc.simulateTransaction(unsigned);
      if ("error" in initial) {
        const events = rpc.inspectDiagnosticEvents(initial);
        throw new Error(
          `Initial simulation failed: ${initial.error}. Diagnostics: ${formatDiagnostics(events)}`
        );
      }
      const entries = initial.result?.auth ?? [];
      if (entries.length === 0) {
        throw new Error("Initial simulation returned no authorization entries; cannot run signed diagnostic simulation.");
      }

      const signedEntries = await Promise.all(
        entries.map((entry) =>
          kit.signAuthEntry(entry, { contextRuleIds: [policyRuleId] })
        )
      );
      const signed = new TransactionBuilder(source, {
        fee: "100",
        networkPassphrase: TESTNET.networkPassphrase,
      })
        .addOperation(Operation.invokeHostFunction({ func, auth: signedEntries }))
        .setTimeout(60)
        .build();

      log("Re-simulating with the real passkey-signed authorization entry to expose policy diagnostic events.");
      const result = await kit.rpc.simulateTransaction(signed);
      const diagnostics = rpc.inspectDiagnosticEvents(result);
      const diagnosticText = formatDiagnostics(diagnostics);
      const hasSpendingLimitCode =
        /3221|SpendingLimitExceeded/i.test(diagnosticText);

      if ("error" in result && hasSpendingLimitCode) {
        log("Diagnostic confirmation: SpendingLimitExceeded (#3221) was emitted by the signed simulation.", "success");
        log(`Raw policy diagnostics: ${diagnosticText}`, "success");
      } else if ("error" in result) {
        log(`Signed simulation rejected with ${result.error}, but no SpendingLimitExceeded (#3221) was found in returned events. Diagnostics: ${diagnosticText || "none returned"}`, "error");
      } else {
        log("Signed simulation succeeded; the configured spending policy did not reject this over-limit transfer.", "error");
      }
    } catch (error) {
      log(`Over-limit diagnostic failed: ${errorMessage(error)}`, "error");
    } finally {
      setBusy(null);
    }
  }

  async function runMppCharge() {
    const kit = kitRef.current;
    if (!kit || !wallet || policyRuleId === null) return;
    const endpoint = mppEndpoint.trim();
    if (!endpoint) {
      log("Enter the deployed MPP resource URL before starting a charge.", "error");
      return;
    }

    let parsedEndpoint: URL;
    try {
      parsedEndpoint = new URL(endpoint);
    } catch {
      log("MPP resource URL is invalid.", "error");
      return;
    }
    if (parsedEndpoint.protocol !== "https:") {
      log("MPP payment requests must use an HTTPS endpoint.", "error");
      return;
    }

    setBusy("Starting sponsored MPP pull-mode charge…");
    try {
      log(`Requesting an MPP challenge from ${parsedEndpoint.origin}.`);
      const client = createSmartAccountMppxClient({
        kit,
        payerAddress: wallet.contractId,
        contextRuleId: policyRuleId,
        onProgress: (event) => {
          log(`MPP ${event.type}${event.detail ? `: ${event.detail}` : ""}.`);
        },
      });
      const response = await client.fetch(parsedEndpoint.toString());
      const body = await response.text();
      const receipt =
        response.headers.get("payment-receipt") ??
        response.headers.get("x-payment-receipt");
      const detail = `HTTP ${response.status}; receipt: ${receipt ?? "missing"}; body: ${body.slice(0, 240)}`;
      const passed = response.ok && Boolean(receipt);
      const outcome: TestOutcome = {
        name: "Sponsored MPP 0.5 XLM charge",
        status: passed ? "PASS" : "FAIL",
        detail,
      };
      setOutcomes((current) => [outcome, ...current].slice(0, 10));
      log(
        `Sponsored MPP charge: ${outcome.status}. ${detail}`,
        passed ? "success" : "error",
      );
    } catch (error) {
      const detail = errorMessage(error);
      const outcome: TestOutcome = {
        name: "Sponsored MPP 0.5 XLM charge",
        status: "FAIL",
        detail,
      };
      setOutcomes((current) => [outcome, ...current].slice(0, 10));
      log(`Sponsored MPP charge failed: ${detail}`, "error");
    } finally {
      setBusy(null);
    }
  }

  async function disconnectWallet() {
    const kit = kitRef.current;
    if (!kit) return;
    await kit.disconnect();
    setWallet(null);
    setPolicyRuleId(null);
    log("Disconnected the local session. The deployed Testnet wallet and passkey are not deleted.");
  }

  const disabled = !ready || busy !== null;

  return (
    <main className="shell">
      <header className="hero">
        <div className="eyebrow">DIG NODES · STELLAR TESTNET</div>
        <h1>OrbitRail <span>Policy Harness</span></h1>
        <p>
          Prove that a Stellar smart account can authorize a token transfer under
          an on-chain spending limit before connecting the flow to MPP.
        </p>
        <div className="status-line">
          <span className="status-dot" />
          Testnet only · XLM SAC · v0.8.0 smart-account build
        </div>
      </header>

      <section className="notice">
        <strong>Experimental software.</strong> Smart Account Kit and this harness
        are not independently audited as an integration. Use only disposable
        Testnet wallets and assets. Never enter a seed phrase or secret key here.
      </section>

      <section className="panel">
        <div className="section-heading">
          <div><span className="step">01</span><h2>Smart account</h2></div>
          <span className={wallet ? "pill good" : "pill"}>{wallet ? "Connected" : "Not connected"}</span>
        </div>
        {wallet ? (
          <>
            <label>Contract account</label>
            <code className="address">{wallet.contractId}</code>
            <div className="actions">
              <button disabled={disabled} onClick={fundWallet}>Fund from Friendbot</button>
              <button className="quiet" disabled={disabled} onClick={disconnectWallet}>Disconnect</button>
            </div>
          </>
        ) : (
          <div className="actions">
            <button disabled={disabled} onClick={createWallet}>Create Testnet wallet with passkey</button>
            <button className="quiet" disabled={disabled} onClick={connectWallet}>Connect existing passkey wallet</button>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="section-heading">
          <div><span className="step">02</span><h2>On-chain spending policy</h2></div>
          <span className={policyRuleId !== null ? "pill good" : "pill"}>{policyRuleId !== null ? `Rule #${policyRuleId}` : "Not configured"}</span>
        </div>
        <p className="muted">
          Creates a <code>CallContract(XLM SAC)</code> context rule using the
          wallet's existing Default-rule signers and the published v0.8.0
          spending-limit policy.
        </p>
        <label htmlFor="limit">Maximum XLM per ~24-hour period</label>
        <input id="limit" type="number" min="0.1" max="1000" step="0.1" value={limitXlm}
          onChange={(event) => setLimitXlm(event.target.value)} disabled={disabled || policyRuleId !== null} />
        <div className="actions">
          <button disabled={disabled || !wallet || policyRuleId !== null} onClick={configureSpendingLimit}>
            Configure token-scoped limit
          </button>
        </div>
        <p className="footnote">
          Policy contract: <code>{TESTNET.spendingLimitPolicy}</code>
        </p>
      </section>

      <section className="panel">
        <div className="section-heading">
          <div><span className="step">03</span><h2>Authorization tests</h2></div>
          <span className={policyRuleId !== null ? "pill good" : "pill"}>{policyRuleId !== null ? "Ready" : "Waiting for policy"}</span>
        </div>
        <label htmlFor="recipient">Recipient Testnet G-address</label>
        <input id="recipient" spellCheck={false} placeholder="G..." value={recipient}
          onChange={(event) => setRecipient(event.target.value)} disabled={disabled} />
        <div className="test-grid">
          <div className="test-card">
            <span className="test-label">Expected allow</span>
            <strong>0.5 XLM</strong>
            <p>Should settle while the spending limit has sufficient remaining allowance.</p>
            <button disabled={disabled || !wallet || !policyRuleId} onClick={() => runTransfer("within")}>Run allowed transfer</button>
          </div>
          <div className="test-card">
            <span className="test-label">Expected reject</span>
            <strong>{(Number(limitXlm) + 0.5).toFixed(2)} XLM</strong>
            <p>Exceeds the configured period limit even before accounting for prior test transfers.</p>
            <button className="danger" disabled={disabled || !wallet || !policyRuleId} onClick={() => runTransfer("over")}>Run over-limit test</button>
            <button className="quiet" disabled={disabled || !wallet || !policyRuleId} onClick={diagnoseOverLimit}>Inspect over-limit diagnostics</button>
          </div>
        </div>
        <p className="footnote">
          A rejection counts as a passing policy test only when the returned
          error identifies <code>SpendingLimitExceeded</code>. Other failures are
          not evidence of policy enforcement.
        </p>
      </section>

      <section className="panel">
        <div className="section-heading">
          <div><span className="step">04</span><h2>MPP sponsored pull-mode</h2></div>
          <span className={policyRuleId !== null ? "pill good" : "pill"}>
            {policyRuleId !== null ? "Client ready" : "Waiting for policy"}
          </span>
        </div>
        <p className="muted">
          Requests the server's 0.5 XLM challenge, signs the exact XLM SAC
          authorization entry with the connected passkey, and submits the
          sponsored pull-mode credential.
        </p>
        <label htmlFor="mpp-endpoint">MPP resource endpoint</label>
        <input
          id="mpp-endpoint"
          type="url"
          spellCheck={false}
          placeholder="https://your-mpp-server.vercel.app/api/charge"
          value={mppEndpoint}
          onChange={(event) => setMppEndpoint(event.target.value)}
          disabled={disabled}
        />
        <div className="actions">
          <button
            disabled={disabled || !wallet || policyRuleId === null || !mppEndpoint.trim()}
            onClick={runMppCharge}
          >
            Run sponsored 0.5 XLM MPP charge
          </button>
        </div>
        <p className="footnote">
          The endpoint must be the separate MPP resource server, not the
          Cloudflare relayer URL. A passing result requires both HTTP success
          and a payment receipt.
        </p>
      </section>

      <section className="panel">
        <div className="section-heading"><h2>Test results</h2></div>
        {outcomes.length === 0 ? <p className="muted">No tests run yet.</p> : (
          <div className="results">
            {outcomes.map((outcome, index) => (
              <article className="result" key={`${outcome.name}-${index}`}>
                <div><strong>{outcome.name}</strong><span className={outcome.status === "PASS" ? "result-pass" : "result-fail"}>{outcome.status}</span></div>
                <p>{outcome.detail}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="panel log-panel">
        <div className="section-heading"><h2>Activity log</h2><span className="muted">{busy ?? (ready ? "Idle" : "Initializing…")}</span></div>
        {logs.length === 0 ? <p className="muted">Waiting for activity.</p> : logs.map((entry) => (
          <p className={`log ${entry.kind}`} key={entry.id}>{entry.message}</p>
        ))}
      </section>

      <footer>
        <span>OrbitRail · Intelligence at the authorization boundary</span>
        <span><a href="https://github.com/DigiNodes/OrbitRail">Source</a> · <a href="https://github.com/stellar/smart-account-kit">Smart Account Kit</a></span>
      </footer>
    </main>
  );
}