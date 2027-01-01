import { useEffect, useRef, useState } from "react";
import { Activity, AlertCircle, CheckCircle2, CircleDollarSign, ExternalLink, FileText, Gauge, House, Info, LoaderCircle, Orbit, ShieldCheck, Wallet, Workflow, X } from "lucide-react";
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
type ToastMessage = { id: number; title: string; message: string; kind: "success" | "error" | "info" };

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
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [activeSection, setActiveSection] = useState("overview");

  const log = (message: string, kind: LogEntry["kind"] = "info") => {
    const id = Date.now() + Math.random();
    setLogs((current) => [
      { id, message, kind },
      ...current,
    ].slice(0, 30));
    const isActionNotice = kind !== "info" || /MPP (challenge|signed|signing)|Requesting an MPP challenge/i.test(message);
    if (isActionNotice) {
      const toastKind = kind === "success" ? "success" : kind === "error" ? "error" : "info";
      setToast({ id, title: toastKind === "success" ? "Action completed" : toastKind === "error" ? "Action needs attention" : "Payment update", message, kind: toastKind });
    }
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



  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 5200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    const ids = ["overview", "how-it-works", "policy", "activity"];
    const elements = ids.map((id) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    if (!elements.length) return;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((x, y) => y.intersectionRatio - x.intersectionRatio)[0];
      if (visible) setActiveSection(visible.target.id);
    }, { rootMargin: "-22% 0px -62% 0px", threshold: [0, 0.15, 0.35, 0.6] });
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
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
    setBusy("Disconnecting wallet…");
    try {
      await kit.disconnect();
      setWallet(null);
      setPolicyRuleId(null);
      log("Disconnected the local session. The deployed Testnet wallet and passkey are not deleted.", "success");
    } catch (error) {
      log(`Wallet disconnect failed: ${errorMessage(error)}`, "error");
    } finally {
      setBusy(null);
    }
  }

  const disabled = !ready || busy !== null;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" aria-label="OrbitRail home">
          <span className="brand-mark"><Orbit size={25} strokeWidth={1.8} /></span>
          <span className="brand-name">Orbit<span>Rail</span></span>
        </a>
        <div className="sidebar-caption">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          <a className={`nav-link ${activeSection === "overview" ? "active" : ""}`} href="#overview"><House size={16} /> Overview</a>
          <a className={`nav-link ${activeSection === "how-it-works" ? "active" : ""}`} href="#how-it-works"><Workflow size={16} /> How it works</a>
          <a className={`nav-link ${activeSection === "policy" ? "active" : ""}`} href="#policy"><ShieldCheck size={16} /> Policy</a>
          <a className={`nav-link ${activeSection === "activity" ? "active" : ""}`} href="#activity"><Activity size={16} /> Activity</a>
        </nav>
        <div className="sidebar-bottom">
          <span className="network-indicator"><i /> STELLAR TESTNET</span>
          <p>Programmable Payments.<br/>Protected by Policy.</p>
          <a href="https://github.com/DigiNodes/OrbitRail" target="_blank" rel="noopener noreferrer">View source <ExternalLink size={12}/></a>
        </div>
      </aside>

      <main className="workspace" id="overview">
        <header className="topbar">
          <div><span className="eyebrow">DigiNodes / Stellar</span><h1>Payment workspace</h1></div>
          <div className="topbar-status"><i /> Testnet environment</div>
        </header>

        <section className="welcome-row">
          <div>
            <p className="eyebrow">SMART ACCOUNT PAYMENT CONTROL</p>
            <h2>Authorize with confidence.</h2>
            <p>Passkey-authorized XLM payments governed by an on-chain spending policy.</p>
          </div>
          <div className="welcome-chip"><Orbit size={14} /> OrbitRail <b>v0.8.0</b></div>
        </section>

        <div className="dashboard-grid">
          <div className="primary-column">
            <section className="stats-grid" aria-label="Account summary">
              <article className="stat-card">
                <span className="stat-label">SMART ACCOUNT</span>
                <strong>{wallet ? "Connected" : "Not connected"}</strong>
                <small>{wallet ? "Passkey session restored" : "Connect or create a wallet"}</small>
                <Wallet className={wallet ? "stat-icon positive" : "stat-icon"} size={19} />
              </article>
              <article className="stat-card">
                <span className="stat-label">SPENDING POLICY</span>
                <strong>{limitXlm} XLM</strong>
                <small>Per ~24-hour policy window</small>
                <Gauge className="stat-icon policy-stat-icon" size={21} strokeWidth={2.4} aria-hidden="true" />
              </article>
              <article className="stat-card">
                <span className="stat-label">POLICY STATUS</span>
                <strong>{policyRuleId !== null ? "Enforced" : "Not configured"}</strong>
                <small>{policyRuleId !== null ? `Token rule #${policyRuleId}` : "Waiting for policy setup"}</small>
                <ShieldCheck className={policyRuleId !== null ? "stat-icon positive" : "stat-icon"} size={19} />
              </article>
            </section>

            <section className="panel" id="account">
              <div className="section-heading">
                <div><span className="step">01</span><div><h2>Smart account</h2><p className="panel-subtitle">Your passkey-controlled Stellar identity</p></div></div>
                <span className={wallet ? "pill good" : "pill"}>{wallet ? "Connected" : "Not connected"}</span>
              </div>
              {wallet ? <>
                <label>Contract account</label>
                <code className="address">{wallet.contractId}</code>
                <div className="actions">
                  <button disabled={disabled} onClick={fundWallet}>{busy === "Requesting Testnet funding…" && <LoaderCircle className="spinner" size={14} />} Fund from Friendbot</button>
                  <button className="quiet" disabled={disabled} onClick={disconnectWallet}>{busy === "Disconnecting wallet…" && <LoaderCircle className="spinner" size={14} />} Disconnect</button>
                </div>
              </> : <div className="actions">
                <button disabled={disabled} onClick={createWallet}>{busy === "Creating passkey wallet…" && <LoaderCircle className="spinner" size={14} />} Create Testnet wallet</button>
                <button className="quiet" disabled={disabled} onClick={connectWallet}>{busy === "Connecting passkey…" && <LoaderCircle className="spinner" size={14} />} Connect existing passkey</button>
              </div>}
            </section>

            <section className="panel" id="policy">
              <div className="section-heading">
                <div><span className="step">02</span><div><h2>On-chain spending policy</h2><p className="panel-subtitle">Limit authorization at the Soroban policy layer</p></div></div>
                <span className={policyRuleId !== null ? "pill good" : "pill"}>{policyRuleId !== null ? `Rule #${policyRuleId}` : "Not configured"}</span>
              </div>
              <p className="muted">Creates a <code>CallContract(XLM SAC)</code> context rule using the wallet's existing Default-rule signers and the published v0.8.0 spending-limit policy.</p>
              <label htmlFor="limit">Maximum XLM per ~24-hour period</label>
              <input id="limit" type="number" min="0.1" max="1000" step="0.1" value={limitXlm} onChange={(event) => setLimitXlm(event.target.value)} disabled={disabled || policyRuleId !== null} />
              <div className="actions"><button disabled={disabled || !wallet || policyRuleId !== null} onClick={configureSpendingLimit}>{busy === "Configuring token-scoped policy…" && <LoaderCircle className="spinner" size={14} />} Configure token-scoped limit</button></div>
              <p className="footnote">Policy contract: <code>{TESTNET.spendingLimitPolicy}</code></p>
            </section>

            <section className="panel" id="payment">
              <div className="section-heading">
                <div><span className="step">03</span><div><h2>Payment authorization</h2><p className="panel-subtitle">Run policy checks or request an MPP pull payment</p></div></div>
                <span className={policyRuleId !== null ? "pill good" : "pill"}>{policyRuleId !== null ? "Policy linked" : "Setup required"}</span>
              </div>
              <label htmlFor="recipient">Recipient Testnet G-address</label>
              <input id="recipient" spellCheck={false} placeholder="G..." value={recipient} onChange={(event) => setRecipient(event.target.value)} disabled={disabled} />
              <div className="test-grid">
                <div className="test-card">
                  <span className="test-label">EXPECTED ALLOW</span><strong>0.5 XLM</strong>
                  <p>Direct transfer should pass when sufficient policy allowance remains.</p>
                  <button disabled={disabled || !wallet || !policyRuleId} onClick={() => runTransfer("within")}>{busy === "Testing allowed transfer…" && <LoaderCircle className="spinner" size={14} />} Run allowed transfer</button>
                </div>
                <div className="test-card">
                  <span className="test-label">EXPECTED REJECT</span><strong>{(Number(limitXlm) + 0.5).toFixed(2)} XLM</strong>
                  <p>Exceeds the configured period limit.</p>
                  <button className="danger" disabled={disabled || !wallet || !policyRuleId} onClick={() => runTransfer("over")}>{busy === "Testing over-limit rejection…" && <LoaderCircle className="spinner" size={14} />} Run over-limit test</button>
                  <button className="quiet" disabled={disabled || !wallet || !policyRuleId} onClick={diagnoseOverLimit}>{busy === "Inspecting signed authorization diagnostics…" && <LoaderCircle className="spinner" size={14} />} Inspect diagnostics</button>
                </div>
              </div>
              <p className="footnote">A rejection counts as a passing policy test only when the returned error identifies <code>SpendingLimitExceeded</code>.</p>
              <div className="subsection-divider" />
              <h3>MPP sponsored pull-mode</h3>
              <p className="muted">Request the resource challenge and authorize its XLM SAC authorization entry with the connected passkey.</p>
              <label htmlFor="mpp-endpoint">MPP resource endpoint</label>
              <input id="mpp-endpoint" type="url" spellCheck={false} placeholder="https://your-mpp-server.example/api/charge" value={mppEndpoint} onChange={(event) => setMppEndpoint(event.target.value)} disabled={disabled} />
              <div className="actions"><button disabled={disabled || !wallet || policyRuleId === null || !mppEndpoint.trim()} onClick={runMppCharge}>{busy === "Starting sponsored MPP pull-mode charge…" && <LoaderCircle className="spinner" size={14} />} Run sponsored 0.5 XLM MPP charge</button></div>
              <p className="footnote">A passing result requires HTTP success and a payment receipt. Signed XDR alone is not proof of settlement.</p>
            </section>

            <section className="panel how-panel" id="how-it-works">
              <div className="section-heading"><div><span className="step">04</span><div><h2>How OrbitRail works</h2><p className="panel-subtitle">From passkey authorization to policy-aware payment</p></div></div></div>
              <div className="flow-grid">
                <article><span className="flow-number">01</span><div className="flow-icon"><Wallet size={18}/></div><h3>Connect account</h3><p>Restore or create a Stellar smart account protected by a browser passkey.</p><span className="flow-state done">IMPLEMENTED</span></article>
                <article><span className="flow-number">02</span><div className="flow-icon"><ShieldCheck size={18}/></div><h3>Set spending policy</h3><p>Attach a token-scoped Soroban policy with an explicit XLM limit and time window.</p><span className="flow-state done">TESTNET DEMONSTRATED</span></article>
                <article><span className="flow-number">03</span><div className="flow-icon"><FileText size={18}/></div><h3>Authorize payment</h3><p>Receive an MPP challenge and sign the requested authorization with the passkey.</p><span className="flow-state progress">CLIENT FLOW IMPLEMENTED</span></article>
                <article><span className="flow-number">04</span><div className="flow-icon"><CircleDollarSign size={18}/></div><h3>Verify and settle</h3><p>The resource verifies authorization and settles the payment with sponsored fees.</p><span className="flow-state pending">FINAL VALIDATION PENDING</span></article>
              </div>
            </section>

            <section className="notice">
              <strong>Experimental Testnet software.</strong> This integration is not independently audited. Use disposable Testnet wallets and assets only. Never enter a seed phrase or secret key here.
            </section>
          </div>

          <aside className="activity-column">
            <section className="panel results-panel">
              <div className="section-heading"><div><h2>Test results</h2><p className="panel-subtitle">Latest verification outcomes</p></div><span className="pill">{outcomes.length} runs</span></div>
              {outcomes.length === 0 ? <p className="muted empty-state">No tests run yet. Results will appear here.</p> : <div className="results">{outcomes.map((outcome, index) => <article className="result" key={`${outcome.name}-${index}`}><div><strong>{outcome.name}</strong><span className={outcome.status === "PASS" ? "result-pass" : "result-fail"}>{outcome.status}</span></div><p>{outcome.detail}</p></article>)}</div>}
            </section>

            <section className="panel log-panel" id="activity">
              <div className="section-heading"><div><h2>Activity log</h2><p className="panel-subtitle">Live session events</p></div><span className="live-indicator"><i /> LIVE</span></div>
              <div className="log-stream" aria-live="polite">
                {logs.length === 0 ? <p className="muted empty-state">Waiting for activity…</p> : logs.map((entry) => <div className={`log-entry ${entry.kind}`} key={entry.id}><span className="log-marker" /><div><time>{new Date(entry.id).toLocaleTimeString()}</time><p>{entry.message}</p></div></div>)}
              </div>
              <div className="log-footer">{busy ?? (ready ? "Idle · listening for actions" : "Initializing session…")}</div>
            </section>
          </aside>
        </div>

        {toast && <div className={`toast toast-${toast.kind}`} role="status" aria-live="polite" key={toast.id}><span className="toast-icon">{toast.kind === "success" ? <CheckCircle2 size={19}/> : toast.kind === "error" ? <AlertCircle size={19}/> : <Info size={19}/>}</span><span><strong>{toast.title}</strong><small>{toast.message}</small></span><button className="toast-close" aria-label="Dismiss notification" onClick={() => setToast(null)}><X size={16}/></button></div>}
        <footer className="workspace-footer"><span>OrbitRail · Programmable Payments. Protected by Policy.</span><span><a href="https://github.com/DigiNodes/OrbitRail" target="_blank" rel="noopener noreferrer">Source</a> · <a href="https://github.com/stellar/smart-account-kit" target="_blank" rel="noopener noreferrer">Smart Account Kit</a></span></footer>
      </main>
    </div>
  );
}