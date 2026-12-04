# Meridian: ML observability console

A multi-page analytics and observability interface for machine-learning operations. It is a self-contained front end
(vanilla JavaScript, [Apache ECharts](https://echarts.apache.org) 5 from a CDN, no framework, no build toolchain beyond a
small Node script) that lives beside the PreferenceLab Python project and does not touch it.

**The data is generated demo data.** One deterministic dataset (seeded, 180 days of hourly traffic, drift, quality, alerts,
experiments) feeds every KPI, chart and table, so numbers agree across pages. The only measured values are the
PreferenceLab reward model's results from the project README (66.2% pairwise accuracy, loss 0.598, the failed v1 runs); the
model has no production telemetry and the console says so.

## Run it

```
cd dashboard
node build.js                 # writes dist/index.html (standalone) and dist/artifact.html
start dist/index.html         # open in a browser (needs internet for the font and ECharts CDN)
```

Checks and tools:

```
node tools/pagecheck.js [slug ...] [--param=id]   # headless logic check of every page for env x range (no browser)
node tools/shot.js <hash> 1440 1600               # screenshot with headless Edge  (add --phone for a 400px render)
node tools/datacheck.js                           # sanity numbers from the data layer
```

## Layout

```
src/styles/tokens.css   design tokens: the six palette colours, neutrals, type, spacing, radius
src/styles/base.css     shell, layout grid and components
src/core/               util, icons, ui (components), charts (ECharts builders), app (router, shell, search, alert state)
src/data/seed*.js       the demo dataset (entities, traffic, incidents, ML metrics, drift, quality, predictions)
src/data/queries.js     shared query layer (pure functions over the dataset) + q_<page>.js per-page queries
src/adapters/api.js     THE data adapter: every query becomes an async M.Api method
src/pages/<slug>.js     one file per route
DESIGN.md               colour semantics, page contract, quality bar
```

## Connecting a real backend

Pages only call `M.Api.<name>(params)`; they never read the dataset directly. To connect real data, replace
`src/adapters/api.js` (and drop `seed*.js`/`queries.js`) so that each method calls your service and returns the same shape the
matching `M.Q.<name>` function returns today. Global filters are `{env, range, ws}`. Deployment actions (promote, roll back)
are intentionally not implemented as working buttons; the UI marks them as needing a backend and a role.

## Routes

`#dashboard`, `#system-health`, `#model-registry[--modelId]`, `#model-versions[--versionId]`, `#deployments[--deploymentId]`,
`#model-performance[--modelId]`, `#data-drift[--modelId]`, `#data-quality[--modelId]`, `#feature-analytics[--modelId]`,
`#prediction-analytics[--modelId]`, `#experiments[--experimentId]`, `#training-runs[--runId]`, `#model-comparison`,
`#inference-monitoring`, `#api-endpoints[--endpoint]`, `#pipelines[--pipelineId]`, `#logs[--service]`,
`#alerts-incidents[--alertId]`, `#reports`, `#workspace-settings[--about]`.
