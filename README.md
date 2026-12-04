# CitationDesk for GenLayer

A versioned editorial citation registry. Authors commit a document and 1-3 exact
claim/quotation pairs with HTTPS sources and full source SHA-256 commitments.
GenLayer validators independently fetch complete bounded UTF-8 source bytes and
assess whether each cited passage, in context, supports the exact document claim.
The actual publication write requires the latest, matching, unexpired review to
support every submitted citation. It cannot be replaced by a local UI badge.

## Workflow

1. Register an immutable document version; each claim must be an exact document substring.
2. Assess that exact version. Each validator re-fetches sources, checks HTTP status,
   full-body hashes and exact quotation presence, then performs semantic inference.
   All exported fields, snapshots, quotes and decision fields must agree.
3. Publish with the exact latest review ID within 24 hours. Unsupported, changed,
   inaccessible, malformed, contradicted or inconclusive evidence blocks publication.
4. Revise by registering a new owner-bound version with the previous version ID.
   It needs a new review; approval never transfers to edited text.
5. Revoke a version without erasing historical reviews or publications. Registry
   discovery and the frontend reader show its current revocation status.

## Trust Boundaries

- This is citation support checking, not fact certification, legal advice, a legal
  ruling, a guarantee of correctness or authentication of a source publisher.
- Authors choose the citations. Uncited claims and omitted contradictory sources
  are not reviewed. A "published" state covers only the explicit citation manifest.
- Each source must be public HTTPS, plain UTF-8 text/Markdown or a textual JSON
  document, 12-16,000 bytes. HTML, oversize, failed or changed content is inconclusive.
  Complete admitted source snapshots and hashes are stored, never truncated prefixes.
- Hashes commit exact bytes, including line endings. The UI can hash a downloaded
  local source file without uploading it. Prefer content-addressed archived sources.
- The web host may follow redirects; redirect provenance is not exposed by this SDK.
  HTTPS retrieval therefore does not establish DNS ownership or source independence.
- Prompts treat source text as untrusted evidence. Independent model agreement and
  strict parsing reduce, but cannot eliminate, shared model error or prompt injection.
- Publication is a historical on-chain registry operation, not removal of off-chain
  copies or an actual restriction on publishing elsewhere. It does not transfer funds.
- Revocation does not erase history. Readers must check the document's current state.

## Architecture And Verification

- Full Python implementation: `contracts/citation_desk.py`, GenVM v0.4.
- Real GenLayerJS 2.0.0 read/write path: `docs/adapter.js`, `docs/client-core.js`.
- Fee estimation before every write, explicit fee approval, zero transferred user
  value, finalized successful execution, sender/destination/hash binding, ABI return
  decoding and exact returned-record readback. No ethers fallback or local verdicts.
- Pending transaction hash is retained in browser storage for finality recovery;
  another transaction is not automatically sent on timeout.
- Source limits, receipt hashes and nonce-bound version IDs are canonical SHA-256.
- `tests/test_direct.py` executes actual submitted contract methods with official
  GenLayer Direct Mode; HTTP/LLM are mocked. This is not a live consensus claim.
- `tests/client.test.mjs` executes production adapter and commitment functions with
  injected SDK fixtures; rejected, accepted-only and mismatched transactions fail.

```sh
pip install -r requirements-test.txt
GENVM_VERSION=v0.6.0-rc19 python -m pytest tests -q
npm test
npm run preview
```

Local preview: http://127.0.0.1:3024/ . GitHub Pages serves `docs/`.
Current v1.1 deployment: `0x0264BCdB99a85F8B97EE7Bb07b305F35b40186ef`,
Studionet 61999. Source commit `001c287d9297fb18dddef560da14bb25e0646fe6`.
Full Explorer source equals this pinned GitHub file after CRLF-to-LF and trimEnd
normalization (13707 vs 13706 characters). The original v1 test instance is
historical, not the current application deployment.

52 official Direct Mode cases and 16 production client cases pass locally. Public
CI and GitHub Pages publish through checked-in workflows. The real synthetic
register/assess/publish sequence is recorded in `deployments/workflow.json`.
`node scripts/verify-live.mjs` independently verifies finalized successful
transactions, sender/destination, exact ABI returns and all source/record hashes
using the official read-only SDK. It writes `deployments/live-proof.json` only
after successful verification. It never accepts signing credentials.
GenVM semantic lint and real-user adoption are not claimed.

Demonstration document:
`cdv_d06189b8b5f4eda599800dd84c8d0a7e1ea19ace4e1436be025056c443d67e9d`.
The website's Review & publish reader can inspect it without connecting a wallet.

The public example is explicitly synthetic and does not claim external adoption.
No private keys, CAPTCHA services, wallet secrets or user documents belong in this repository.
