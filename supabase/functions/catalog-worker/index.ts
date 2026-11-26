import {
  catalogWorkerJobSchema,
  runCatalogWorkerJob,
  type CatalogWorkerDeps,
  type CatalogWorkerStore,
} from './worker';

const noopWorkerStore: CatalogWorkerStore = {
  async getCheckpoint() {
    return null;
  },
  async getExistingContentHashes() {
    return {};
  },
  async commitDiscoverBatchWithCheckpoint({ items }) {
    return { upsertedCount: items.length };
  },
  async commitDetailBatchWithCheckpoint({ details }) {
    return { upsertedCount: details.length };
  },
  async enqueueDeadLetter() {
    return;
  },
  async purgeProviderContent(provider, minPolicyVersion) {
    return {
      provider,
      minPolicyVersion,
      tombstonedMediaCount: 0,
      removedShelfCount: 0,
      removedSearchCount: 0,
      removedHighlightCount: 0,
    };
  },
};

const defaultDeps: CatalogWorkerDeps = {
  providers: {},
  store: noopWorkerStore,
};

export function createCatalogWorkerFetchHandler(deps: CatalogWorkerDeps = defaultDeps) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }), {
        status: 405,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: 'INVALID_JSON_BODY' }), {
        status: 400,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    const parsed = catalogWorkerJobSchema.safeParse(rawBody);
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: 'INVALID_WORKER_JOB' }), {
        status: 400,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    const result = await runCatalogWorkerJob(parsed.data, deps);
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  };
}

export default {
  fetch: createCatalogWorkerFetchHandler(defaultDeps),
};
