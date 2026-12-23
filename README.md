# OrbitRail

**The rails for the agentic economy.**

OrbitRail is an extensible transaction infrastructure platform for agentic applications. It is designed to connect agent identity, delegated authorization, policy enforcement, payment protocols, settlement, and auditable transaction records without binding the platform to a single payment rail.

## Current focus: OrbitRail Payments

The first implementation target is a Stellar smart-account payer integration for the [Machine Payments Protocol (MPP)](https://mpp.dev).

The goal is to let an agent pay an MPP charge using a Stellar contract-account smart account, with authorization and spending constraints enforced by the smart account—not merely checked by an application-side policy.

### Why this matters

The current `@stellar/mpp` charge client is built around a classic Ed25519 `Keypair` payer. Its server-side authorization verifier explicitly supports Stellar-account address credentials and rejects contract-account authorizers. OrbitRail will investigate and implement a narrow, auditable extension point for smart-account auth while preserving MPP's challenge/credential/settlement flow and the SDK's exact-transfer validation.

### Status

<badge>Research and feasibility implementation</badge>

- [x] Product name and repository split finalized.
- [x] Initial architecture and security boundaries documented.
- [ ] Prove a contract-account payer can complete an MPP charge on Stellar Testnet.
- [ ] Prove a spending-limit policy rejects an over-budget charge on-chain.
- [ ] Implement the smallest viable client/server adapter.
- [ ] Add replay, expiry, exact-transfer, and failure-path tests.
- [ ] Publish a reproducible Testnet demo.

No mainnet or production-security claim is made. Testnet validation and independent security review are required before production use.

## Platform direction

OrbitRail is the platform name; feature areas can grow independently:

- **Payments** — MPP and other payment/settlement integrations.
- **Guard** — authorization policies, limits, and approvals.
- **Identity** — agent identity, signer association, and delegation.
- **Connect** — protocol, wallet, and service adapters.
- **Ledger** — receipts, usage records, and transaction history.
- **Developer** — SDKs, APIs, and tooling.

These are roadmap areas, not claims that each module exists today.

## Repository map

- `docs/` — public architecture, setup, and implementation documentation.
- `packages/` — reusable OrbitRail packages (to be introduced after the feasibility spike).
- `examples/` — reproducible integration examples.

Private engineering research, threat models, competitor notes, and decision records are maintained in [OrbitRail-Lab](https://github.com/DigiNodes/OrbitRail-Lab).

## Technical foundations

- [Stellar MPP SDK](https://github.com/stellar/stellar-mpp-sdk)
- [Stellar Smart Account Kit](https://github.com/stellar/smart-account-kit)
- [MPP specification](https://mpp.dev)

See [the architecture and feasibility plan](docs/architecture.md) before treating the integration as supported.

## Development principles

1. **Enforce policy at the authorization boundary.** A UI or backend pre-check is not a spending control.
2. **Fail closed.** Unknown authorizer types, malformed auth entries, unexpected invocations, and unverifiable settlement must be rejected.
3. **Preserve protocol invariants.** Challenge binding, exact token/recipient/amount, expiry, replay protection, and settlement verification remain mandatory.
4. **Keep secrets out of the application server.** The payer controls its signing authority; server-side fee sponsorship must not become payer authority.
5. **Prove before abstracting.** Start with one Stellar MPP charge path; generalize only after a working, tested adapter exists.

## License

License selection is pending. Until a license is added, all rights are reserved by default.
