import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { getListPhotosQueryKey, listPhotos, lookupPhotos, useGetPhotoStats } from '@lupira/photos-api/query/photo';
import { groupByDay as groupDays, photoDayLabel, photoEventLinks, THUMB_SAFE_STALE_MS, type DayGroup } from '@lupira/photos-domain/photoFormat';
import { PHOTO_LINK } from '@danbro96/lupira-domain-photos/photoLinks';
import { filterPhotos } from '@lupira/photos-domain/photoFilter';
import { savedPlaceBbox } from '@lupira/photos-domain/savedPlaces';
import type { ListPhotosParams, PhotoListItemDto } from '@lupira/photos-api/models';
import { getListRelationEdgesQueryKey, listRelationEdges, useSearchItems } from '@lupira/photos-api/query/cal';
import { dayBounds } from '@danbro96/lupira-domain-core/temporal';
import { captureWindow, EVENT_CANDIDATE_LIMIT } from '@danbro96/lupira-domain-photos/photoWindow';
import { useSavedPlaces } from './useGeoPlaces';

/** The gallery's read model. Filters live in URL params so a view is linkable and survives a reload. */

export const PHOTO_PAGE_SIZE = 120;

export type PhotoFilters = {
  sort: 'TakenAtDesc' | 'TakenAtAsc';
  kind: string;
  located: string;
  place: string;
  /** A saved place's id: photos within its filter radius. */
  near: string;
  status: string;
  event: string;
  /** 'true' shows the trash instead of the library. */
  trashed: string;
  /** Local day bounds, 'yyyy-MM-dd' — the same vocabulary the map's range uses. */
  from: string;
  to: string;
};

export function usePhotoFilters(): PhotoFilters {
  const [params] = useSearchParams();
  const sort = params.get('sort') === 'TakenAtAsc' ? 'TakenAtAsc' : 'TakenAtDesc';
  return {
    sort,
    kind: params.get('kind') ?? '',
    located: params.get('located') ?? '',
    place: params.get('place') ?? '',
    near: params.get('near') ?? '',
    status: params.get('status') ?? '',
    event: params.get('event') ?? '',
    trashed: params.get('trashed') ?? '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
  };
}

export function usePhotoLibrary(filters: PhotoFilters) {
  const saved = useSavedPlaces();
  const nearPlace = filters.near ? saved.places.find((s) => s.id === filters.near) : undefined;
  const params: ListPhotosParams = {
    sort: filters.sort,
    kind: (filters.kind || undefined) as ListPhotosParams['kind'],
    status: (filters.status || undefined) as ListPhotosParams['status'],
    located: filters.located === '' ? undefined : filters.located === 'true',
    place: filters.place || undefined,
    bbox: (nearPlace && savedPlaceBbox(nearPlace)) || undefined,
    from: filters.from ? dayBounds(Temporal.PlainDate.from(filters.from)).start.toString() : undefined,
    to: filters.to ? dayBounds(Temporal.PlainDate.from(filters.to)).end.toString() : undefined,
    trashed: filters.trashed === 'true' || undefined,
    limit: PHOTO_PAGE_SIZE,
  };

  const query = useInfiniteQuery({
    queryKey: [...getListPhotosQueryKey(params), 'infinite'],
    queryFn: ({ pageParam, signal }) => listPhotos({ ...params, cursor: pageParam }, { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    staleTime: THUMB_SAFE_STALE_MS,
    enabled: !filters.event && !(filters.near && saved.isLoading),
  });

  // The photo API has no notion of events, so an event's set is the link map's ids, fetched whole.
  const event = useEventPhotoQuery(filters.event);
  const { kind, status, located, place, from, to } = params;
  const { sort } = filters;
  const eventItems = useMemo(
    () => filterPhotos(event.items, { sort, kind, status, located, place, fromIso: from, toIso: to }),
    [event.items, sort, kind, status, located, place, from, to],
  );
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  if (filters.event) {
    return {
      items: eventItems,
      isLoading: event.isLoading,
      isFetching: event.isFetching,
      error: event.error,
      hasNextPage: false,
      fetchNextPage: query.fetchNextPage,
      isFetchingNextPage: false,
    };
  }

  return {
    items,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    hasNextPage: query.hasNextPage,
    fetchNextPage: query.fetchNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
  };
}

/** Library totals — the month timeline and the failed chip, without paging the library to count. */
export function usePhotoStats() {
  return useGetPhotoStats({ query: { staleTime: 5 * 60_000 } });
}

/** photoId → the calendar items it's linked to, from one call. Powers the tile badge and the viewer's
 *  event list without a request per tile. */
export function usePhotoEventLinks() {
  const query = useQuery({
    queryKey: getListRelationEdgesQueryKey({ toKind: PHOTO_LINK.toKind }),
    queryFn: ({ signal }) => listRelationEdges({ toKind: PHOTO_LINK.toKind }, { signal }),
    staleTime: 5 * 60_000,
  });

  return photoEventLinks(query.data ?? []);
}

export type PhotoDay = DayGroup<PhotoListItemDto>;

export function groupByDay(items: PhotoListItemDto[]): PhotoDay[] {
  return groupDays(items, photoDayLabel);
}

function useEventPhotoQuery(itemId: string) {
  const edges = useQuery({
    queryKey: getListRelationEdgesQueryKey({ toKind: PHOTO_LINK.toKind }),
    queryFn: ({ signal }) => listRelationEdges({ toKind: PHOTO_LINK.toKind }, { signal }),
    staleTime: 5 * 60_000,
    enabled: !!itemId,
  });
  const ids = (edges.data ?? []).filter((e) => e.fromId === itemId).map((e) => e.toRef);

  const lookup = useQuery({
    queryKey: [...getListPhotosQueryKey(), 'lookup', ids],
    queryFn: ({ signal }) => lookupPhotos({ ids }, { signal }),
    enabled: ids.length > 0,
    staleTime: THUMB_SAFE_STALE_MS,
  });

  return {
    items: lookup.data?.items ?? EMPTY,
    isLoading: edges.isLoading || lookup.isLoading,
    isFetching: edges.isFetching || lookup.isFetching,
    error: edges.error ?? lookup.error,
  };
}

const EMPTY: PhotoListItemDto[] = [];

/** Events around the photos' capture times, offered as link targets. */
export function useLinkCandidates(takenAts: readonly string[], enabled: boolean) {
  const window = captureWindow(takenAts);
  return useSearchItems(
    { from: window?.fromIso, to: window?.toIso, take: EVENT_CANDIDATE_LIMIT },
    { query: { enabled: enabled && window !== null } },
  );
}
