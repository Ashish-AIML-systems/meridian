# Meridian: design and build contract

Meridian is an enterprise ML observability platform (vanilla JS, Apache ECharts via CDN, no framework). It is built from
modules in `src/`, bundled by `node build.js` into one HTML file. The UI must feel like a mature product (think Linear,
Datadog, Weights & Biases, Arize): dense but calm, precise typography, warm neutrals, restrained colour. It must NOT look like
a generic AI dashboard template.

## 1. Files you may and may not touch

Do NOT edit shared files: `src/core/*`, `src/data/seed.js`, `seed_ml.js`, `queries.js`, `src/adapters/api.js`,
`src/styles/tokens.css`, `src/styles/base.css`, `build.js`. If you need something that is missing, build a local helper inside
your own page file and mention it in your final report ("core change requests").

You write, for each page `<slug>`:
- `src/pages/<slug>.js` (required)
- `src/data/q_<slug>.js` (only if you need new queries; adds functions to `M.Q`, see section 4)
- `src/styles/p_<slug>.css` (only if you need CSS beyond the base classes; prefix every class with your page, e.g. `.perf-matrix`)

Bundle order is automatic (build.js picks up files by name pattern).

## 2. Colour system (all six colours must be visibly and meaningfully used, with the SAME meaning on every page)

| Colour | Hex | Meaning |
|---|---|---|
| Deep slate blue | `#2D4354` | primary series, current / production, navigation, primary buttons, selected tabs |
| Muted olive | `#73766A` | healthy, data quality, supporting / reference series |
| Warm peach | `#FED7A5` | selection (chips, segmented controls), highlighted cards, warning emphasis, key data points |
| Terracotta | `#9E6752` | drift, errors, anomalies, degradation, challenger / candidate series |
| Dark mauve | `#534145` | experiments, previous versions, secondary series, typographic accents |
| Midnight charcoal | `#20212B` | text, dark analytical panels (`tone:'ink'`), code and log viewers |

Rules
- Use CSS variables from `tokens.css` in HTML/CSS (`var(--slate)`, `var(--terra)`, ...). Charts need hex: use `M.Charts.C` (`C.slate`, `C.terra`, `C.olive`, `C.mauve`, `C.peachDeep`, `C.peach`, `C.ink`, `C.slate300`, `C.terra300`, `C.olive300`, `C.mauve300`, `C.series`, `C.ramps.{slate,terra,olive,peach,diverge,ink}`).
- Models keep a fixed colour everywhere: `DB.model(id).color`. Endpoints inherit their model's colour.
- Environments: dev = olive, staging = peach, prod = slate (`UI.envTag(env)`).
- Status: healthy/ok = olive, warning/degraded = peach, critical/failed/error = terracotta, info/running = slate, neutral/archived = mauve. Use `UI.health`, `UI.healthBadge`, `UI.sev`, `UI.stage`, `UI.status`, `UI.badge`.
- Never invent a new hue. Tints of the six are fine (see tokens). Red/green are not used.
- Vary panel treatments so pages do not look like a wall of identical white cards: `tone:'ink'` for dense data, code, logs and drift; `tone:'peach'` for ONE highlighted insight card per page; `tone:'slate'` for a hero metric. Do not overuse.
- Typography: Geist (already loaded). Page title = `UI.pageHeader`. Numbers in tables/KPIs are tabular (the classes handle it). Small chart labels are 11 to 12px.
- Radius: controls 7px, cards 11px, major containers 15px (classes handle it). Do not make things pill-shaped.
- Spacing: multiples of 4px (`--s1..--s12`). Do not add shadows beyond what the base provides.

## 3. Page contract (read `src/pages/dashboard.js` first: it is the reference)

```js
M.page('model-performance', {
  paramLabel: p => ...,                  // optional: breadcrumb label for the route param
  async load(ctx){ return M.Api.xxx(ctx.f /* {env,range,ws} */, ...) },   // ALWAYS go through M.Api (async). Never read M.DB in view().
  view(data, ctx){ return '<html string>' },
  mount(root, data, ctx){ /* M.Charts.mount('#id', option, {onClick}), UI.table(...), UI.on(root,'click','[data-x]',fn) */ }
});
```
- `ctx.f` = global filters `{env:'dev'|'staging'|'prod', range:'24h'|'7d'|'30d'|'90d', ws:'all'|workspaceId}`. Changing them re-runs `load`. Every page must react to them correctly.
- `ctx.param` = route param (`#slug--param`). `ctx.state` = per-page state that survives re-render and navigation. `ctx.setState({k:v})` merges and re-renders from cached data (no refetch). `ctx.reload()` refetches. `M.nav(slug, param)` navigates.
- Route params may contain only letters, digits and hyphens. Use `M.param(id)` to make an id URL-safe (endpoint ids contain `:`) and `M.byParam(list, p, 'id')` to look it up again. Model, version, experiment, run, pipeline and deployment ids are already URL-safe.
- Selecting a model/experiment/etc. that belongs in the URL: call `M.nav(slug, id)` from your `<select>` change handler (so back/forward and sharing work). Default when no param: the first sensible item.
- Detail views: a list page can render a detail view when `ctx.param` is set (same slug). Provide a clear "Back to list" link.
- `M.hint` is a one-shot object another page may set before navigating (e.g. `M.hint={feature:'tenure_months'}`); read it in `view`/`mount` and clear it.
- Charts are created ONLY in `mount` with `M.Charts.mount('#id', option, opts)` (pass `opts.empty={title,text}` ONLY when there is nothing to draw: it replaces the chart with an empty state; a null option also shows one); they are disposed automatically on re-render/navigation. Put each chart in a container with an id (use `UI.chartPanel({id,...})`). To make chart panels in one grid row fill the row, use `UI.chartPanel` (it stretches) or a `class="chart fill"` div inside `UI.panel({bodyCls:'fill'})`.
- Tables: `UI.table(containerEl, {id, columns, rows, pageSize, search, exportName, onRowClick, selectable, initialSort})` gives sorting, filtering, pagination, CSV export, mobile card layout. Mount it in a div you created in `view`.
- Overlays: `UI.drawer({title, sub, body, foot, wide, onMount})`, `UI.confirm({title, body, confirmLabel, tone:'danger', onConfirm})`, `UI.toast(msg, kind)`.
- Exports: `UI.exportCsv(name, rows, [{label,value:r=>...}])`, `UI.exportJson(name, obj)`, `UI.copy(text)`.
- Dangerous operations (deploy, promote, rollback, delete) must NOT be fake working buttons. Show them disabled with `data-tip` explaining that they need backend integration and a role (for example `ml-deployer`), and offer a harmless alternative such as "Copy rollback command" (`UI.copy`). Alert acknowledge/resolve use `M.Alerts.ack/resolve/assign/reopen` (persisted locally in the browser, labelled as demo state) and resolve needs `UI.confirm`.
- Every page needs: a `UI.pageHeader` (eyebrow = nav group), a considered layout (grid classes `c1..c12` on a 12 column `.grid`; panels collapse on small screens), empty states (`UI.empty`) for no data / not applicable / environment without the entity, and a graceful path for an environment where the thing does not exist (dev has only 2 deployments, staging 5).
- Loading and error states are handled by the shell (skeleton while `load` runs; error state with Retry if it throws). Do not catch errors silently.
- Accessibility: real `<button>`/`<a>`, labels for inputs, keyboard-reachable clickable rows (`tabindex="0" role="link"`), do not rely on colour alone (status components include text).

## 4. Data layer (single source of truth; read the header comments of these files)

- `src/data/seed.js`: `M.DB` entities: models, versions, timeline (serving version by env and time), endpoints, hourly `series` per endpoint, deployments (with history/rollbacks), events (injected incidents), pipelines, executions, experiments, runs (+`DB.runCurves(run)`), alerts, `DB.logs(env)`.
- `src/data/seed_ml.js`: `DB.features`, `DB.perf(model, env).days[]` (daily live metrics), `DB.aggregate(model, days)`, `DB.offline(versionId)` (offline eval incl. ROC/PR curves for binary), `DB.drift(model, env)` (daily PSI, KL, JS, KS, p-values, chi-square), `DB.featureDist(model, feature, dayIndex, env)`, `DB.quality(model, env)` (missing %, out-of-range %, duplicates, freshness, score, schema changes), `DB.nullDist`, `DB.corr(model)`, `DB.pdp`, `DB.predictions(model, env)`, `DB.confHist`, `DB.predMix`, `DB.residualHist`, `DB.scatter`, `DB.rocCurve/prCurve`, `DB.multiMetrics`, `DB.psiSeverity`.
- `src/data/queries.js`: `M.Q` shared queries: `scope`, `window`, `traffic(f,{endpoints})` (bucketed series + totals + per-endpoint breakdown + previous period), `cost(f)`, `kpis(f)`, `modelHealth`, `modelsSummary`, `latencyDistribution`, `perfSeries`, `topDrift`, `deploymentActivity`, `dashboard`.
- Conventions: ML quality metrics (accuracy, precision, recall, f1, auc, r2...) are FRACTIONS 0..1. Rates reported as percentages (error rate, missing %, cpu %) are numbers 0..100. Timestamps are epoch ms in UTC. Day arrays have length `DB.DAYS` (180); day `j` ends at `DB.dayEnd(j)`; the last index is "today". Entries before an environment's first deployment are `NaN`/`null`.
- Binary classifiers: confusion counts, accuracy, precision, recall, F1, FPR, FNR, ROC and PR curves all derive from one model, so they agree. Regression and LLM models have their own metric families: show ONLY relevant metrics per `model.kind` (`binary`, `multiclass`, `regression`, `llm`, `preference`). Never show ROC/PR for regression, never show accuracy for an LLM.
- The model `preferencelab-reward` (`offlineOnly:true`, `measured:true`) has NO production telemetry. Show its measured offline results (from `DB.offline(versionId)` and its runs) with a "Measured" marker, and use explicit empty states for anything operational. Never invent production metrics for it. Everything else is generated demo data.
- Consistency: the same number must come out wherever it appears (KPI, chart, table). Always derive from `M.DB` through queries; never use `Math.random()` or per-component random values.
- To add a query: create `src/data/q_<slug>.js`:
  ```js
  (function(){ const M=window.M,U=M.U,DB=M.DB,Q=M.Q;
    Q.performanceModel=function(f,modelId){ ... return plainObject; };   // name it <area><Thing> so names never collide
  })();
  ```
  It becomes `M.Api.performanceModel(f, modelId)` automatically (async, simulated latency). Functions starting with `_` are private.
- Settings: `M.settings` holds thresholds (`psiWarn` 0.10, `psiCrit` 0.25, `perfWarnPct`, `perfCritPct`). Severity must be computed at query/render time from these so the Settings page changes the whole app: `DB.psiSeverity(psi, M.settings.psiWarn, M.settings.psiCrit)`.
- Metric appropriateness: do not imply every drift metric suits every feature. PSI works on binned numeric and categorical features; KS is for continuous features only; chi-square is for categorical; KL is asymmetric and unstable with empty bins; JS is bounded (0..1) and symmetric. Say so in the UI where metrics are offered.

## 5. UI kit cheat sheet (see `src/core/ui.js` and `charts.js` for full signatures)

`UI.panel({title,sub,tip,actions,body,foot,cls:'c6',tone:'ink|peach|slate|well',flush,bodyCls})`, `UI.chartPanel({id,title,sub,tip,actions,h,cls,tone,legend})`,
`UI.kpi({label,value,unit,delta,meta,spark,sparkColor,tone,tip,lg,cls,extra,corner})`, `UI.delta({cur,prev,mode:'pct|pp|abs',good:'up|down|null'})`,
`UI.tabs(items,active,attr)`, `UI.seg(items,value,attr)`, `UI.chips(items,active,attr)`, `UI.select({id,label,options,value,attr})`, `UI.input`, `UI.filterBar(html)`,
`UI.badge/status/health/sev/stage/envTag/alertStatus/person/avatar/modelName`, `UI.ring`, `UI.spark`, `UI.mbar`, `UI.meter`, `UI.kv`, `UI.code(text,isJson)`, `UI.empty`, `UI.errorState`, `UI.sectionTitle`, `UI.tip`, `UI.btn`.
Charts: `Ch.line/area/stackedArea/bar/stackedBar/groupedBar/hbar/donut/pie/histogram/heatmap/confusion/curve/scatter/box/violin/funnel/gantt/radar`, all return an ECharts option; `Ch.mount(sel, option, {onClick, empty:{title,text}})`. Pass `{dark:true}` inside ink panels. Use `Ch.merge(Ch.base(), {...})` or plain ECharts options for anything custom. Chart options accept `zoom:true` (inside + slider dataZoom), `markLines`, `markAreas`, `yFmt`, `tooltipFmt`. Legends toggle series by default.
Grid: `<div class="grid">` with `c1..c12` (collapse automatically). Layout helpers: `.row`, `.col`, `.gap8/12/16`, `.mt8/12/16/24`, `.muted`, `.mono`, `.right`, `.truncate`, `.stat-row`, `.hlist`, `.alert-li`, `.kv`, `.timeline/.tl-item`, `.code`, `.callout`, `.tag`.

## 6. Testing (run after every meaningful change; fix everything it reports)

```
cd dashboard
node build.js                              # bundles + syntax-checks
node tools/pagecheck.js <slug> [--param=<id>]   # runs load/view/mount for env x range (12 combos) with a stub DOM; builds every chart option
node tools/shot.js <hash> 1440 1600        # headless Edge screenshot -> dist/shots/<hash>.png ; then LOOK at it with the Read tool
node tools/shot.js --phone <hash> 400 2600 # 400px-wide phone render -> dist/shots/<hash>-phone.png
```
Hash is `slug` or `slug--param`. The console lines printed by shot.js are page errors; "Tracking Prevention" lines are harmless.
Look at your screenshots critically at desktop and phone width: overlapping labels, clipped text, empty panels, unreadable chart labels, charts without titles, inconsistent colours. Fix what you see. Check at least prod/7d, and one other env or range that changes the layout (staging, dev, 24h, 90d).
The final screenshot check is not optional.

## 7. Quality bar per page

- Distinct composition per page: different arrangement and panel sizes, not four identical cards in a row. Use at most one `peach` highlight card and a few `ink` panels where the content is dense.
- Every chart: title, subtitle or axis name with unit, legend if more than one series, hover tooltip with units, correct formatting (`U.pct`, `U.ms`, `U.compact`, `U.usd`), sensible empty state.
- Global filters visibly affect the page. Page-level controls (model, metric, feature, endpoint) update the relevant panels (cross-filtering where meaningful, for example clicking a bar filters a table).
- Tables are usable: sortable, filterable, paginated, export, row click to details.
- Copy is plain and specific. No lorem ipsum, no emoji, no fake "AI" sparkle language. Say "demo data" where it matters.
- Do not hard-code numbers in views that should come from the data layer.
