import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import ts from 'typescript';

const rootDir = process.cwd();
const srcDir = path.join(rootDir, 'src');
const nodeRequire = createRequire(import.meta.url);

function resolveTsTarget(candidateBase) {
  const candidates = [
    candidateBase,
    `${candidateBase}.ts`,
    `${candidateBase}.tsx`,
    `${candidateBase}.js`,
    `${candidateBase}.mjs`,
    path.join(candidateBase, 'index.ts'),
    path.join(candidateBase, 'index.tsx'),
    path.join(candidateBase, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function registerTsLoader() {
  const compileTs = (moduleObj, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const transpiled = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        moduleResolution: ts.ModuleResolutionKind.Node10,
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
        jsx: ts.JsxEmit.ReactJSX,
        resolveJsonModule: true,
      },
    });
    moduleObj._compile(transpiled.outputText, filename);
  };

  Module._extensions['.ts'] = compileTs;
  Module._extensions['.tsx'] = compileTs;
  Module._extensions['.webp'] = (moduleObj) => {
    moduleObj.exports = {};
  };

  const originalResolveFilename = Module._resolveFilename;
  Module._resolveFilename = function resolveWithAlias(request, parent, isMain, options) {
    if (request.startsWith('@/')) {
      const target = resolveTsTarget(path.join(srcDir, request.slice(2)));
      if (target !== null) {
        return target;
      }
    }
    if ((request.startsWith('./') || request.startsWith('../')) && parent?.filename) {
      const target = resolveTsTarget(path.resolve(path.dirname(parent.filename), request));
      if (target !== null) {
        return target;
      }
    }
    return originalResolveFilename.call(this, request, parent, isMain, options);
  };
}

function roundMs(value) {
  return Math.round(value * 1000) / 1000;
}

function percentile(sortedAscending, ratio) {
  if (sortedAscending.length === 0) {
    return 0;
  }
  const index = Math.min(
    sortedAscending.length - 1,
    Math.max(0, Math.ceil(ratio * sortedAscending.length) - 1),
  );
  return sortedAscending[index] ?? 0;
}

function summarizeSamples(samplesMs, budgetP95Ms) {
  const sorted = [...samplesMs].sort((left, right) => left - right);
  const sum = sorted.reduce((acc, value) => acc + value, 0);
  const p95Ms = roundMs(percentile(sorted, 0.95));
  return {
    samples: sorted.length,
    minMs: roundMs(sorted[0] ?? 0),
    avgMs: roundMs(sorted.length > 0 ? sum / sorted.length : 0),
    p50Ms: roundMs(percentile(sorted, 0.5)),
    p75Ms: roundMs(percentile(sorted, 0.75)),
    p95Ms,
    maxMs: roundMs(sorted[sorted.length - 1] ?? 0),
    budgetP95Ms,
    passed: p95Ms <= budgetP95Ms,
  };
}

async function measureAsyncIterations(iterations, fn) {
  const samples = [];
  for (let i = 0; i < iterations; i += 1) {
    const start = performance.now();
    await fn(i);
    samples.push(performance.now() - start);
  }
  return samples;
}

function measureSyncIterations(iterations, fn) {
  const samples = [];
  for (let i = 0; i < iterations; i += 1) {
    const start = performance.now();
    fn(i);
    samples.push(performance.now() - start);
  }
  return samples;
}

async function runLibraryBenchmarks(SqliteLibraryRepository, MemorySqliteDriver) {
  const entryCount = 1500;
  const unitProgressCount = 5000;
  const scopeId = 'guest';
  const baseMs = Date.parse('2026-06-01T00:00:00.000Z');
  let tick = 0;
  const clock = () => {
    tick += 1;
    return new Date(baseMs + tick * 1000).toISOString();
  };

  const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: clock });
  await repo.initialize();

  const entries = [];
  const unitProgress = [];
  for (let index = 0; index < entryCount; index += 1) {
    const isChapter = index % 3 === 0;
    const mediaId = `bench-media-${String(index).padStart(4, '0')}`;
    const updatedAt = clock();
    entries.push({
      id: `um-${index}`,
      scopeId,
      mediaId,
      mediaKind: isChapter ? 'manga' : 'anime',
      trackingFormat: isChapter ? 'chapter' : 'episode',
      status: index % 4 === 0 ? 'completed' : index % 2 === 0 ? 'inProgress' : 'planned',
      score: index % 5 === 0 ? 85 : null,
      isFavorite: index % 10 === 0,
      privateNote: null,
      showInShowcase: index % 20 === 0,
      activeRunId: 'run-1',
      runCount: 1,
      chapterProgress: isChapter
        ? { mode: 'units', completedUnitIds: ['ch-1'], volumeCount: 1 }
        : { mode: 'units', completedUnitIds: [], volumeCount: 0 },
      episodeProgress: null,
      revision: 1,
      updatedAt,
      lastProgressAt: index % 2 === 0 ? updatedAt : null,
      syncState: 'local',
      isManual: false,
      snapshotTitle: `Benchmark Work ${index}`,
      snapshotPosterUrl: null,
      snapshotTotalUnits: 24,
      snapshotReleaseStatus: 'completed',
      snapshotRuntimeMinutes: isChapter ? null : 24,
    });
  }

  for (let u = 0; u < unitProgressCount; u += 1) {
    const entryIndex = u % entryCount;
    const unitOrdinal = Math.floor(u / entryCount) + 1;
    const isChapter = entryIndex % 3 === 0;
    const mediaId = `bench-media-${String(entryIndex).padStart(4, '0')}`;
    unitProgress.push({
      id: `up-${u}`,
      scopeId,
      mediaId,
      unitId: `${isChapter ? 'ch' : 'ep'}-${unitOrdinal}`,
      runId: 'run-1',
      unitType: isChapter ? 'chapter' : 'episode',
      runtimeMinutes: isChapter ? null : 24,
      runtimeIsEstimate: false,
      completedAt: clock(),
      undoneAt: null,
      actionId: `act-seed-${u}`,
    });
  }

  const seedStart = performance.now();
  await repo.applyRemoteSnapshot(scopeId, entries, unitProgress, [], {
    reconcileRemoteDeletions: false,
  });
  const seedDurationMs = roundMs(performance.now() - seedStart);

  const listAllSamples = await measureAsyncIterations(15, async () => {
    const listed = await repo.listEntries(scopeId);
    if (listed.length !== entryCount) {
      throw new Error(`Expected ${entryCount} entries, got ${listed.length}`);
    }
  });

  const listFilteredSamples = await measureAsyncIterations(15, async () => {
    await repo.listEntries(scopeId, { status: 'inProgress', sort: 'updatedAt' });
  });

  const continueSamples = await measureAsyncIterations(15, async () => {
    await repo.listContinueEntries(scopeId, 20);
  });

  const offlineSearchSamples = await measureAsyncIterations(15, async () => {
    await repo.listOfflineSearchCandidates(scopeId, undefined, 50, 0);
  });

  const unitReadSamples = await measureAsyncIterations(15, async () => {
    const rows = await repo.listUnitProgress(scopeId);
    if (rows.length !== unitProgressCount) {
      throw new Error(`Expected ${unitProgressCount} unit progress rows, got ${rows.length}`);
    }
  });

  return {
    dataset: { entries: entryCount, unitProgressRows: unitProgressCount, seedDurationMs },
    metrics: {
      sqliteListEntries1500: summarizeSamples(listAllSamples, 400),
      sqliteListFilteredSorted: summarizeSamples(listFilteredSamples, 400),
      sqliteListContinue20: summarizeSamples(continueSamples, 400),
      sqliteOfflineSearchCandidates: summarizeSamples(offlineSearchSamples, 400),
      sqliteListUnitProgress5000: summarizeSamples(unitReadSamples, 400),
    },
  };
}

async function runCatalogSearchBenchmarks(createPrototypeCatalogRepository) {
  const catalog = createPrototypeCatalogRepository();
  const queries = [
    { query: 'galata', category: 'all' },
    { query: 'istanbul', category: 'all' },
    { query: 'kizil', category: 'all' },
    { query: 'gal', category: 'series' },
    { query: 'a', category: 'anime' },
    { query: 'sifre', category: 'all' },
  ];

  const samples = await measureAsyncIterations(30, async (iteration) => {
    const spec = queries[iteration % queries.length];
    await catalog.search({
      query: spec.query,
      category: spec.category,
      contentLanguage: 'en',
      region: 'US',
      cursor: null,
      pageSize: 20,
    });
  });

  return {
    hotLocalSearch: summarizeSamples(samples, 400),
  };
}

function runTierListBenchmarks(commands, types) {
  const maxTiers = types.TIER_BOARD_MAX_TIERS ?? 20;
  const maxItems = types.TIER_BOARD_MAX_ITEMS ?? 150;

  const tiers = Array.from({ length: maxTiers }, (_, index) => ({
    id: `tier-${index}`,
    label: `T${index + 1}`,
    colorKey: types.TIER_COLOR_KEYS[index % types.TIER_COLOR_KEYS.length],
  }));

  let doc = commands.createBoard({
    id: 'bench-tier-board',
    kind: 'list',
    title: 'Benchmark 150x20 Board',
    tiers,
    items: [],
  });

  const mediaIds = Array.from(
    { length: maxItems },
    (_, index) => `bench-tier-media-${String(index).padStart(3, '0')}`,
  );
  const added = commands.addItems(doc, mediaIds);
  doc = added.document;

  if (doc.tiers.length !== maxTiers || doc.items.length !== maxItems) {
    throw new Error(
      `Expected ${maxTiers} tiers and ${maxItems} items, got ${doc.tiers.length} tiers and ${doc.items.length} items`,
    );
  }

  const moveItemSamples = measureSyncIterations(30, (iteration) => {
    const item = doc.items[iteration % doc.items.length];
    const targetTier = doc.tiers[(iteration + 3) % doc.tiers.length];
    doc = commands.moveItem(doc, item.id, targetTier.id, null);
  });

  const moveTierSamples = measureSyncIterations(30, (iteration) => {
    const sourceTier = doc.tiers[iteration % doc.tiers.length];
    const targetTier = doc.tiers[(iteration + 5) % doc.tiers.length];
    if (sourceTier.id !== targetTier.id) {
      doc = commands.moveTier(doc, sourceTier.id, targetTier.id);
    }
  });

  const renameTierSamples = measureSyncIterations(30, (iteration) => {
    const targetTier = doc.tiers[iteration % doc.tiers.length];
    doc = commands.renameTier(doc, targetTier.id, `Rank ${iteration}`);
  });

  const canonicalMap = new Map(
    mediaIds.map((id, index) => [id, index % 5 === 0 ? `canonical-${index}` : id]),
  );
  const canonicalMergeSamples = measureSyncIterations(15, () => {
    const result = commands.applyCanonicalMerge(doc, canonicalMap);
    doc = result.document;
  });

  return {
    boardScale: { tiers: maxTiers, items: maxItems },
    metrics: {
      tierMoveItem150x20: summarizeSamples(moveItemSamples, 100),
      tierMoveTier150x20: summarizeSamples(moveTierSamples, 100),
      tierRenameTier150x20: summarizeSamples(renameTierSamples, 100),
      tierCanonicalMerge150x20: summarizeSamples(canonicalMergeSamples, 100),
    },
  };
}

async function main() {
  registerTsLoader();

  const { SqliteLibraryRepository } = nodeRequire('@/features/library/sqlite-library-repository');
  const { MemorySqliteDriver } = nodeRequire('@/lib/storage/memory-sqlite');
  const { createPrototypeCatalogRepository } = nodeRequire(
    '@/features/catalog/prototype-catalog-repository',
  );
  const tierCommands = nodeRequire('@/features/tier-lists/commands');
  const tierTypes = nodeRequire('@/features/tier-lists/types');

  const libraryResult = await runLibraryBenchmarks(SqliteLibraryRepository, MemorySqliteDriver);
  const catalogResult = await runCatalogSearchBenchmarks(createPrototypeCatalogRepository);
  const tierResult = runTierListBenchmarks(tierCommands, tierTypes);

  const allMetricEntries = [
    ...Object.entries(libraryResult.metrics),
    ...Object.entries(catalogResult),
    ...Object.entries(tierResult.metrics),
  ];
  const failedBudgets = allMetricEntries
    .filter(([, summary]) => !summary.passed)
    .map(([name]) => name);

  const report = {
    timestamp: new Date().toISOString(),
    nodeVersion: process.version,
    protocolReference: 'docs/measurement-protocol.md',
    passed: failedBudgets.length === 0,
    failedBudgets,
    benchmarks: {
      librarySqlite: libraryResult,
      catalogSearch: catalogResult,
      tierLists: tierResult,
    },
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

  if (!report.passed) {
    process.stderr.write(`Benchmark budget violation(s): ${failedBudgets.join(', ')}\n`);
    process.exit(1);
  }
}

await main();
