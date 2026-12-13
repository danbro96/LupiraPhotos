import { defineConfig } from 'orval';
import { bffClients, resourceInvalidation } from '@danbro96/lupira-config-orval';

// One spec — the merged BFF surface — in two flavours, because the split is per call site, not per
// app. `query` is for anything read straight off the server; `fetch` is for callers that own their
// own caching: the mobile app's hand-written hooks (persisted to disk for offline viewing) and the
// photo backup queue. Both call `@danbro96/lupira-http`'s transport seam, which each app fills in;
// models are generated once and shared.
//
// A mutation refreshes its own service; photo-api writes also move the photo↔event edge map.
const service = resourceInvalidation();

export default defineConfig(
  bffClients('../../openapi/LupiraPhotosBff.json', {
    operations: {
      ListPhotos: { query: { useInfinite: true, useInfiniteQueryParam: 'cursor' } },
    },
    query: {
      mutationInvalidates: (context) => [
        ...service(context),
        {
          onMutations: context.mutations.filter((m) => m.path.startsWith('/photo-api/')).map((m) => m.operationName),
          invalidates: ['listRelationEdges'],
        },
      ],
    },
  }),
);
