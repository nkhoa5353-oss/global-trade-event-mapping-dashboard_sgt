'use strict';

function indexEventData(data) {
  if (data.format !== 'compact-v1') throw new Error('Định dạng dữ liệu sự kiện không hợp lệ.');
  const index = new Map();
  for (const row of data.events) {
    const placeId = data.places[row[1]].id;
    const type = data.types[row[2]];
    let place = index.get(placeId);
    if (!place) {
      place = { count: 0, types: new Map() };
      index.set(placeId, place);
    }
    let bucket = place.types.get(type);
    if (!bucket) {
      bucket = { rows: [], sorted: false };
      place.types.set(type, bucket);
    }
    bucket.rows.push(row);
    place.count++;
  }
  return index;
}

function sortedEventRows(bucket, dates) {
  if (!bucket) return [];
  if (!bucket.sorted) {
    bucket.rows.sort((a, b) => {
      const left = dates[a[4]], right = dates[b[4]];
      return left < right ? 1 : left > right ? -1 : 0;
    });
    bucket.sorted = true;
  }
  return bucket.rows;
}

function unpackEvent(row, data) {
  if (!row) return null;
  return {
    id: row[0], name: row[3], start: data.dates[row[4]], end: data.dates[row[5]], source: row[7],
    participants: row[6].map(person => ({
      companyId: data.companies[person[0]].id, role: data.roles[person[1]], location: data.locations[person[2]],
      from: data.dates[person[3]], to: data.dates[person[4]]
    }))
  };
}
