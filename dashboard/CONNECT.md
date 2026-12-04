# Connecting Meridian to real data

State at hand-off (2026-12-04): the console runs entirely on a generated, deterministic demo dataset. Nothing is wired to a
backend. The published copy is https://claude.ai/artifact/7JWHCRszrpoSXyHaDdX6YR (private). Rebuild with `node build.js`
(output `dist/artifact.html`).

## The one seam

Pages never read data directly. They call `M.Api.<name>(params)`, which `src/adapters/api.js` builds from every function on
`M.Q` (the demo query layer in `src/data/queries.js` and the `q_<page>.js` files). To connect real data, the adapter must
return the same shapes from your service. You do not need to touch `src/pages/`.

Global filter object passed first to almost every method: `{ env: 'dev'|'staging'|'prod', range: '24h'|'7d'|'30d'|'90d', ws: 'all'|workspaceId }`.
Conventions: quality metrics are fractions 0..1; rates reported as percentages are 0..100; timestamps are epoch milliseconds (UTC).

Methods the pages call (all async through `M.Api`):

```
dashboard, kpis, traffic, cost, modelsSummary, modelHealth, perfSeries, topDrift, deploymentActivity, latencyDistribution,
healthOverview, registryList, registryDetail, versionsList, versionsDetail, deploymentsList, deploymentsDetail,
performanceModel, driftOverview, qualityOverview, featuresOverview, predictionsOverview,
experimentsList, experimentsDetail, trainingRunsBoard, trainingRunsDetail, modelComparisonCatalog, modelComparisonCompare,
inferenceOverview, inferenceEndpoints, inferenceEndpointDetail, pipelinesOverview, pipelinesDetail, pipelinesExecution,
pipelinesTraining, pipelinesResources, logsExplore, alertsOverview, alertsDetail, reportsOverview, settingsOverview, settingsImpact
```

For each one, the exact return shape is whatever the matching `Q.<name>` returns today. To capture it:
`node -e "global.window=global; ..."` as in `tools/qcheck.js`, or `JSON.stringify` the result of `M.Q.<name>(f)` in a browser console.

## Suggested order for connecting (smallest real step first)

1. **PreferenceLab reward model, measured results only (no server).** Everything the project actually has is offline: the Colab
   runs (`runs_v2/*/summary.json`-style outputs on Drive) and the README numbers. Export those into one JSON file
   (`dashboard/data/preferencelab.json`: runs with accuracy, loss, ECE, margin, steps, duration, hyperparameters, dataset commit) and make the
   adapter overlay it on `DB.runs`, `DB.offline('preferencelab-reward-*')` and `DB.versions`. The curves stay marked
   "illustrative" until per-step logs are exported.
2. **Scoring service.** `RewardScorer` (`src/inference/predict.py`) is implemented but not yet run on `main_10k`. Wrap it in a small FastAPI
   app (`/score`, `/compare`) with CORS enabled, then give the dashboard a live "Try it" panel on the model detail page.
   (`app/streamlit_app.py` is still an empty stub.)
3. **Telemetry.** If/when the model is served, log request count, latency, errors and reward-margin per request, and implement the
   `inferenceOverview`, `kpis`, `traffic` methods against that store. Until then the console correctly shows "no production telemetry".

## What stays demo even after step 1

Models other than `preferencelab-reward`, all traffic/latency/cost, drift, data quality, alerts, pipelines and logs are generated.
Remove them from `src/data/seed.js` when the real sources exist, or filter the workspace to `ws-research` only.

## Things to remember

- Colab results reach this project only when you paste or copy them (Drive connector lacks scope). Copy `summary.json`/metrics from `runs_v2`.
- Never show a number as measured unless it came from real output (the UI marks measured items with a "Measured" badge via `measured:true`).
- Deploy/promote/rollback actions are intentionally disabled in the UI. Wire them only to a service that enforces permissions.
- Local state (alert acknowledgements, thresholds) lives in browser localStorage; reset in Settings > Data source.
