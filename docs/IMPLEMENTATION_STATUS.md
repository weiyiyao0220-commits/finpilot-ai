# Implementation status

Verified locally on December 11, 2026, China Standard Time.

| Phase | Completed work |
|---|---|
| 1. Foundation | React, TypeScript, Vite, Tailwind, FastAPI and SQLite. Welcome page, dashboard, collapsible navigation, English / Simplified Chinese and both color themes. |
| 2. Financial engine | Yahoo downloader and validated real-data archives, weighted risk scores, constrained allocation, annualized estimates, goal check, diversification and 5,000-path projections. |
| 3. Advisor and analysis | Full questionnaire, recommendation, manual adjustment and activation reset, risk summaries, heatmap, and goal and projection recalculation. |
| 4. Sandbox | As-of training, next-eligible-close buy-and-hold, replay controls, benchmark, snapshot preservation, holdings and contributions, completed review, and Pro comparison. |
| 4b. Out-of-sample validation | Full 2/3/5-year training windows, 3/6/12-month rebalancing, test dates bounded by the shared data cutoff, entry and rebalance costs, fee-free VOO and rebalanced 60/40 benchmarks, and disclosed training dates and sample counts. |
| 5. Assistant and commercial | Configurable LLM, labeled rules, sample challenge, points ledger and redemptions, local Pro time, mock purchase and brokerage walkthrough. |
| 6. Persistence | Salted password hashes, local sessions, profile persistence, four partial resets, and transactional reset of all user data. |
| 7. Delivery | TypeScript and Vite build, financial and API tests, Chromium workflows, visual checks, bootstrap and startup scripts, and documentation. |

## Verification records

- Backend suite passed 41 tests, including full walk-forward windows, missing holding prices, the US-equity cap including sector ETFs, first-entry costs, annual return reconciliation and existing portfolio, replay and API checks.
- Playwright passed three Chromium tests covering the guest-to-review path, manual allocation, assistant history and Markdown, commercial prototypes, account registration after reset, a second reset, language and theme persistence, and navigation at 390, 1280 and 1440 pixels.
- `./setup.sh --skip-market` and `npm --prefix frontend run build` passed. The application served locally via `./start.sh`. Welcome, dashboard and sandbox screenshots were inspected.
- FastAPI’s test client reported a dependency deprecation warning for HTTPX. The API tests passed.

## Constraints and remaining work

- The cache contains 30 ETFs, with 29 in the automatic recommendation pool and VTI available for manual allocations. The added funds cover commodity futures (DBC, DBA, CPER, USO), silver (SLV), international and credit bonds (BNDX, EMB, HYG, MBB) and defensive sectors (XLP, XLU, XLV). BND and the new archive series end August 20, 2026 and set the shared cutoff. Other archive series end December 9, 2026. The VXUS and SGOV Yahoo Finance snapshots end December 10, 2026. SGOV begins June 1, 2020.
- The live LLM endpoint was not tested with credentials. The configurable request contract and timeout fallback were exercised with mocked transport, and the offline mode was exercised in Chromium.
- The competition is an interactive prototype with example participants, a scores table and a sample reward. It has no competition trading or settlement engine. Mock checkout and brokerage do not perform payments, account openings, or orders.
- Live observation, holdings-based overlap percentages, sector look-through, advanced stress testing and periodic analysis are future features.
