import { describe, expect, it } from 'vitest';
import { certaintyLine, daysLeft, fmtBytes, fmtDays, fmtDimensions, fmtDuration, geotagLabel, gpsRejectionLabel, groupByDay, linkedEventIds, originalIsViewable, outcomeMessage, photoEventLinks, topPlaces, topPlacesBy, unlinkedPhotoIds } from './photoFormat';

describe('fmtBytes', () => {
  it('scales through the binary units', () => {
    expect(fmtBytes(512)).toBe('512 B');
    expect(fmtBytes(1024)).toBe('1 kB');
    expect(fmtBytes(1536)).toBe('1.5 kB');
    expect(fmtBytes(4.2 * 1024 * 1024)).toBe('4.2 MB');
    expect(fmtBytes(3 * 1024 ** 3)).toBe('3 GB');
  });

  it('drops the decimal once it is noise', () => {
    expect(fmtBytes(742 * 1024)).toBe('742 kB');
  });

  it('handles zero and rejects nonsense', () => {
    expect(fmtBytes(0)).toBe('0 B');
    expect(fmtBytes(-1)).toBe('—');
    expect(fmtBytes(Number.NaN)).toBe('—');
  });
});

describe('fmtDuration', () => {
  it('reads as a clock', () => {
    expect(fmtDuration(9)).toBe('0:09');
    expect(fmtDuration(83)).toBe('1:23');
    expect(fmtDuration(600)).toBe('10:00');
  });

  it('grows an hours field only when needed', () => {
    expect(fmtDuration(3723)).toBe('1:02:03');
    expect(fmtDuration(3599)).toBe('59:59');
  });

  it('rounds fractional seconds and rejects nonsense', () => {
    expect(fmtDuration(12.4)).toBe('0:12');
    expect(fmtDuration(-5)).toBe('—');
    expect(fmtDuration(Number.NaN)).toBe('—');
  });
});

describe('fmtDimensions', () => {
  it('formats a pair and nothing else', () => {
    expect(fmtDimensions(4032, 3024)).toBe('4032 × 3024');
    // An unprocessed asset has no dimensions yet — the caller renders nothing rather than "null × null".
    expect(fmtDimensions(null, 3024)).toBeNull();
    expect(fmtDimensions(undefined, undefined)).toBeNull();
  });
});

describe('groupByDay', () => {
  const at = (iso: string) => ({ takenAt: iso, id: iso });

  it('groups consecutive same-day items and preserves the incoming order', () => {
    const days = groupByDay(
      [at('2026-03-02T18:00:00'), at('2026-03-02T09:00:00'), at('2026-03-01T23:00:00')],
      () => 'label',
    );
    expect(days.map((d) => d.key)).toEqual(['2026-03-02', '2026-03-01']);
    expect(days[0].items.map((i) => i.id)).toEqual(['2026-03-02T18:00:00', '2026-03-02T09:00:00']);
  });

  // The server sorts, so grouping only watches for a change of date — a day that recurs later in
  // the list is a separate group rather than merging backwards.
  it('does not merge a day that reappears after another', () => {
    const days = groupByDay([at('2026-03-02T10:00:00'), at('2026-03-01T10:00:00'), at('2026-03-02T08:00:00')], () => 'l');
    expect(days.map((d) => d.key)).toEqual(['2026-03-02', '2026-03-01', '2026-03-02']);
  });

  it('takes its label from the caller', () => {
    const days = groupByDay([at('2026-03-02T10:00:00')], (d) => `day ${d.getDate()}`);
    expect(days[0].label).toBe('day 2');
  });
});

describe('photoEventLinks', () => {
  it('collects every calendar item linked to a photo', () => {
    const links = photoEventLinks([
      { toRef: 'p1', fromId: 'i1' },
      { toRef: 'p2', fromId: 'i2' },
      { toRef: 'p1', fromId: 'i3' },
    ]);
    expect(links.get('p1')).toEqual(['i1', 'i3']);
    expect(links.get('p2')).toEqual(['i2']);
    expect(links.has('p3')).toBe(false);
  });
});

describe('topPlaces', () => {
  it('ranks by photo count and keeps first-seen order on ties', () => {
    const items = [{ placeLabel: 'Visby' }, { placeLabel: 'Fårö' }, { placeLabel: 'Fårö' }, { placeLabel: null }, { placeLabel: 'Slite' }];
    expect(topPlaces(items, 2)).toEqual(['Fårö', 'Visby']);
    expect(topPlaces([], 2)).toEqual([]);
  });
});

describe('topPlacesBy', () => {
  it('ranks by the derived label and skips the unlabelled', () => {
    const items = [{ n: 'Visby' }, { n: 'Fårö' }, { n: 'Fårö' }, { n: null }, { n: undefined }, { n: '' }, { n: 'Slite' }];
    expect(topPlacesBy(items, (i) => i.n, 2)).toEqual(['Fårö', 'Visby']);
    expect(topPlacesBy([], () => 'x', 2)).toEqual([]);
  });

  it('can merge raw labels into friendlier names', () => {
    const items = [{ p: 'Storgatan 1' }, { p: 'Storgatan 1' }, { p: 'Kyrkvägen' }];
    expect(topPlacesBy(items, (i) => (i.p === 'Storgatan 1' ? 'Home' : i.p), 1)).toEqual(['Home']);
  });
});

describe('geotagLabel', () => {
  it('describes every source', () => {
    expect(geotagLabel('ExifGps')).toBe("From the photo's GPS");
    expect(geotagLabel('LocationHistory')).toBe('Matched from your location history');
    expect(geotagLabel('NearbyPhotos')).toBe('Estimated from nearby photos');
    expect(geotagLabel('Manual')).toBe('Set by you');
    expect(geotagLabel('Folder')).toBe('From the import folder');
    expect(geotagLabel('None')).toBe('No location');
  });

  it('falls back neutrally for an unknown or missing source', () => {
    expect(geotagLabel('Satellite')).toBe('Unknown location source');
    expect(geotagLabel('toString')).toBe('Unknown location source');
    expect(geotagLabel(null)).toBe('Unknown location source');
    expect(geotagLabel(undefined)).toBe('Unknown location source');
  });
});

describe('certaintyLine', () => {
  const at = (geotagSource: string, locationCertainty: string | null, locationUncertaintyM: number | null = null, locationEvidenceOffsetS: number | null = null) =>
    certaintyLine({ geotagSource, locationCertainty, locationUncertaintyM, locationEvidenceOffsetS });

  it('says nothing for an exact or missing position', () => {
    expect(at('ExifGps', 'Exact')).toBeNull();
    expect(at('Manual', 'Exact')).toBeNull();
    expect(at('None', null)).toBeNull();
    expect(certaintyLine({ geotagSource: 'None' })).toBeNull();
  });

  it('names the certainty, the radius and how far away the evidence was', () => {
    expect(at('NearbyPhotos', 'Approximate', 6200, 3 * 3600)).toBe('Approximate · within ~6 km · from a photo 3 h away');
    expect(at('LocationHistory', 'Likely', 150, 0)).toBe('Likely · within ~150 m');
    expect(at('LocationHistory', 'Likely', 100, 25 * 60)).toBe('Likely · within ~100 m · from location data 25 min away');
    expect(at('NearbyPhotos', 'Approximate', null, 10 * 3600)).toBe('Approximate · from a photo 10 h away');
    expect(at('Folder', 'Approximate')).toBe('Approximate');
    expect(at('Manual', 'Approximate', 2000)).toBe('Approximate · within ~2 km');
  });

  it('rounds metres under a kilometre and whole kilometres above', () => {
    expect(at('Manual', 'Approximate', 147)).toBe('Approximate · within ~150 m');
    expect(at('Manual', 'Approximate', 3)).toBe('Approximate · within ~10 m');
    expect(at('Manual', 'Approximate', 996)).toBe('Approximate · within ~1 km');
    expect(at('Manual', 'Approximate', 24_600)).toBe('Approximate · within ~25 km');
  });

  it('words the offset in minutes, hours or days', () => {
    expect(at('NearbyPhotos', 'Likely', null, 20)).toBe('Likely');
    expect(at('NearbyPhotos', 'Likely', null, 90)).toBe('Likely · from a photo 2 min away');
    expect(at('NearbyPhotos', 'Approximate', null, 59 * 60 + 50)).toBe('Approximate · from a photo 1 h away');
    expect(at('NearbyPhotos', 'Approximate', null, -2 * 3600)).toBe('Approximate · from a photo 2 h away');
    expect(at('LocationHistory', 'Approximate', null, 30 * 3600)).toBe('Approximate · from location data 1 day away');
    expect(at('LocationHistory', 'Approximate', null, 3 * 86_400)).toBe('Approximate · from location data 3 days away');
  });
});

describe('gpsRejectionLabel', () => {
  it('describes every reason', () => {
    expect(gpsRejectionLabel('Spike')).toBe('GPS fix rejected as a speed spike');
    expect(gpsRejectionLabel('Repeat')).toBe('GPS fix rejected as repeated across days');
  });

  it('falls back for an unknown reason', () => {
    expect(gpsRejectionLabel('Drift')).toBe('GPS fix rejected');
    expect(gpsRejectionLabel(null)).toBe('GPS fix rejected');
  });
});

describe('linkedEventIds', () => {
  it('collects distinct events across the photos', () => {
    const links = new Map([['p1', ['e1']], ['p2', ['e1', 'e2']]]);
    expect(linkedEventIds(['p1', 'p2', 'p3'], links)).toEqual(['e1', 'e2']);
  });
});

describe('daysLeft', () => {
  const now = new Date('2026-09-28T12:00:00Z');
  it('rounds a partial day up and floors at zero', () => {
    expect(daysLeft('2026-09-30T13:00:00Z', now)).toBe(3);
    expect(daysLeft('2026-09-28T12:00:01Z', now)).toBe(1);
    expect(daysLeft('2026-09-27T00:00:00Z', now)).toBe(0);
  });
});

describe('photo wording', () => {
  it('reports a bulk action, and its failures', () => {
    expect(outcomeMessage('Trashed', { done: 1, failed: 0 })).toBe('Trashed 1 photo');
    expect(outcomeMessage('Trashed', { done: 2, failed: 1 })).toBe('Trashed 2, 1 failed');
  });

  it('says one day, not one days', () => {
    expect(fmtDays(1)).toBe('1 day');
    expect(fmtDays(12)).toBe('12 days');
  });
});

describe('photo rules', () => {
  it('shows HEIC by its thumbnail', () => {
    expect(originalIsViewable('image/heic')).toBe(false);
    expect(originalIsViewable('image/jpeg')).toBe(true);
  });

  it('links only the photos not yet on the event', () => {
    const links = new Map([['a', ['e1']], ['b', ['e2']]]);
    expect(unlinkedPhotoIds(['a', 'b', 'c'], links, 'e1')).toEqual(['b', 'c']);
  });
});
