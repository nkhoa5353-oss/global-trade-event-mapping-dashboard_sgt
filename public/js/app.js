'use strict';

const $ = id => document.getElementById(id);
const worldView = { lon: 92, lat: 21, zoom: 1 };
const minZoom = .75, maxZoom = 3;
const fields = ['place', 'type', 'event', 'company'];
const label = value => value.charAt(0).toUpperCase() + value.slice(1);
const state = { tabs: [], active: 0, next: 1, data: null, eventsByPlace: new Map() };
const current = () => state.tabs.find(tab => tab.id === state.active);
let drawGlobe;
let mapFrame = 0;
let cameraFrame = 0;

function addTab() {
  const id = state.next++;
  state.tabs.push({ id, view: { ...worldView }, place: '', type: '', event: '', company: '', reveal: false });
  state.active = id;
  render();
}

function renderTabs() {
  const container = $('tabs');
  container.replaceChildren();
  for (const tab of state.tabs) {
    const selected = tab.id === state.active;
    const item = document.createElement('div');
    item.className = 'tab-item';
    const button = document.createElement('button');
    button.id = `tab-${tab.id}`;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(selected));
    button.setAttribute('aria-controls', 'workspace');
    button.tabIndex = selected ? 0 : -1;
    button.textContent = `Theo dõi ${tab.id}`;
    button.onclick = () => { state.active = tab.id; render(); $(button.id).focus(); };
    button.onkeydown = event => {
      const index = state.tabs.indexOf(tab);
      const length = state.tabs.length;
      const target = { ArrowLeft: (index + length - 1) % length, ArrowRight: (index + 1) % length, Home: 0, End: length - 1 }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      $(`tab-${state.tabs[target].id}`).click();
    };
    item.append(button);
    if (state.tabs.length > 1) {
      const close = document.createElement('button');
      close.textContent = '×';
      close.setAttribute('aria-label', `Đóng Theo dõi ${tab.id}`);
      close.onclick = () => {
        const index = state.tabs.indexOf(tab);
        state.tabs.splice(index, 1);
        if (selected) state.active = state.tabs[Math.min(index, state.tabs.length - 1)].id;
        render();
        $(`tab-${state.active}`).focus();
      };
      item.append(close);
    }
    container.append(item);
  }
  $('workspace').setAttribute('aria-labelledby', `tab-${state.active}`);
}

function drawMapFrame() {
  const tab = current();
  if (!tab || !drawGlobe || !mapStage.clientWidth || !mapStage.clientHeight) return;
  const { clientWidth: width, clientHeight: height } = mapStage;
  const radius = Math.min(width, height) * .43 * tab.view.zoom;
  const matrix = globeRotation(tab.view);
  drawGlobe({ width, height, radius, dpi: Math.min(devicePixelRatio || 1, 2) }, matrix);

  for (const pin of $('markers').children) {
    const place = state.data.places.find(item => item.id === pin.dataset.place);
    const [x, y, depth] = globeProject(globePoint(place.lon, place.lat), matrix);
    const left = width / 2 + x * radius;
    const top = height / 2 - y * radius;
    pin.hidden = depth <= 0 || left < 0 || left > width || top < 0 || top > height;
    pin.style.left = `${left}px`;
    pin.style.top = `${top}px`;
  }
}

function scheduleMap() {
  if (mapFrame) return;
  mapFrame = requestAnimationFrame(() => {
    mapFrame = 0;
    drawMapFrame();
  });
}

function stopCamera() {
  if (cameraFrame) cancelAnimationFrame(cameraFrame);
  cameraFrame = 0;
}

function moveCamera(target) {
  stopCamera();
  const tab = current();
  const from = { ...tab.view };
  const deltaLon = ((target.lon - from.lon + 540) % 360) - 180;
  const deltaLat = target.lat - from.lat;
  const deltaZoom = target.zoom - from.zoom;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches ||
      (Math.abs(deltaLon) < .02 && Math.abs(deltaLat) < .02 && Math.abs(deltaZoom) < .002)) {
    tab.view = { ...target };
    updateZoomButtons();
    scheduleMap();
    return;
  }

  const duration = Math.min(3600, 1800 + Math.hypot(deltaLon, deltaLat) * 10);
  let start;
  function advance(now) {
    if (tab !== current()) {
      cameraFrame = 0;
      return;
    }
    start ??= now;
    const t = Math.min(1, (now - start) / duration);
    const ease = t * t * (3 - 2 * t);
    tab.view = t === 1 ? { ...target } : {
      lon: from.lon + deltaLon * ease,
      lat: from.lat + deltaLat * ease,
      zoom: from.zoom + deltaZoom * ease
    };
    updateZoomButtons();
    drawMapFrame();
    cameraFrame = t < 1 ? requestAnimationFrame(advance) : 0;
  }
  cameraFrame = requestAnimationFrame(advance);
}

function renderMap() {
  const tab = current();
  $('markers').replaceChildren();
  for (const place of state.data.places) {
    const count = state.eventsByPlace.get(place.id)?.count || 0;
    if (!count) continue;
    const pin = document.createElement('button');
    pin.className = 'pin';
    pin.dataset.place = place.id;
    pin.hidden = true;
    pin.title = `${place.city}, ${place.country} · ${count} sự kiện`;
    pin.setAttribute('aria-label', pin.title);
    pin.setAttribute('aria-pressed', String(place.id === tab.place));
    pin.textContent = count;
    pin.onclick = () => { setField('place', place.id); $('type').focus(); };
    $('markers').append(pin);
  }
  const selected = state.data.places.find(place => place.id === tab.place);
  $('map-status').textContent = selected
    ? `${selected.venue} · ${selected.lat.toFixed(4)}°, ${selected.lon.toFixed(4)}°`
    : `${state.data.events.length} sự kiện · ${state.eventsByPlace.size} địa điểm`;
  updateZoomButtons();
  scheduleMap();
}

function options(id, choices, text, value) {
  const select = $(id);
  select.replaceChildren(new Option(text, ''));
  choices.forEach(([key, name]) => select.add(new Option(name, key)));
  select.value = value;
  select.disabled = choices.length === 0;
}

function dates(from, to) {
  const display = iso => iso.split('-').reverse().join('/');
  return from === to ? display(from) : `${display(from)} – ${display(to)}`;
}

function renderDetails(event, participant) {
  const panel = $('details');
  panel.replaceChildren();
  panel.scrollTop = 0;
  if (!participant) {
    panel.textContent = event
      ? `${event.name} · ${dates(event.start, event.end)}. Chọn doanh nghiệp để xem lịch tham gia.`
      : 'Chọn địa điểm, loại sự kiện, sự kiện và doanh nghiệp để xem chi tiết.';
  } else {
    const company = state.data.companies.find(item => item.id === participant.companyId);
    const title = document.createElement('strong');
    title.textContent = company.name;
    const list = document.createElement('dl');
    for (const [key, value] of Object.entries({
      'Sự kiện': event.name, 'Quốc gia': company.country, 'Ngành': company.sector,
      'Sản phẩm': company.products, 'Vai trò': participant.role, 'Vị trí': participant.location,
      'Ngày tham gia': dates(participant.from, participant.to)
    })) {
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = key;
      detail.textContent = value;
      list.append(term, detail);
    }
    panel.append(title, list);
  }
  if (event) {
    const note = document.createElement('p');
    note.textContent = event.source ? 'Sự kiện có nguồn. Hồ sơ tham gia là dữ liệu mô phỏng.' : 'Lịch sự kiện và hồ sơ tham gia là dữ liệu mô phỏng.';
    panel.append(note);
    if (event.source && /^https:\/\//i.test(event.source)) {
      const link = document.createElement('a');
      link.href = event.source;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Nguồn lịch sự kiện';
      panel.append(link);
    }
  }
}

function renderFilters() {
  const tab = current();
  const data = state.data;
  const { places, companies } = data;
  const local = state.eventsByPlace.get(tab.place)?.types;
  const types = local ? [...local.keys()] : [];
  const matching = sortedEventRows(local?.get(tab.type), data.dates);
  const event = unpackEvent(matching.find(row => row[0] === tab.event), data);
  const participants = event?.participants || [];
  options('place', places.filter(place => state.eventsByPlace.has(place.id))
    .map(place => [place.id, `${place.country} · ${place.city} · ${place.venue.split(',')[0]}`]), 'Chọn quốc gia và địa điểm', tab.place);
  options('type', types.map(type => [type, label(type)]), 'Chọn loại sự kiện', tab.type);
  options('event', matching.map(row => [row[0], `${row[3]} · ${dates(data.dates[row[4]], data.dates[row[5]])}`]), 'Chọn sự kiện', tab.event);
  options('company', participants.map(item => [item.companyId, companies.find(company => company.id === item.companyId).name]), 'Chọn doanh nghiệp', tab.company);
  const optionsPanel = $('type-options');
  optionsPanel.hidden = !tab.reveal || types.length === 0;
  optionsPanel.replaceChildren();
  if (!optionsPanel.hidden) {
    for (const type of types) {
      const button = document.createElement('button');
      button.textContent = `${label(type)} · ${local.get(type).rows.length}`;
      button.onclick = () => { setField('type', type); $('event').focus(); };
      optionsPanel.append(button);
    }
  }
  renderDetails(event, participants.find(item => item.companyId === tab.company));
}

function setField(field, value) {
  const tab = current();
  tab[field] = value;
  if (field === 'company') {
    const bucket = state.eventsByPlace.get(tab.place)?.types.get(tab.type);
    const event = unpackEvent(bucket?.rows.find(row => row[0] === tab.event), state.data);
    renderDetails(event, event?.participants.find(item => item.companyId === value));
    return;
  }
  for (const dependent of fields.slice(fields.indexOf(field) + 1)) tab[dependent] = '';
  if (field === 'place') {
    const place = state.data.places.find(item => item.id === value);
    tab.reveal = Boolean(place);
    renderMap();
    moveCamera(place ? { lon: place.lon, lat: place.lat, zoom: 1.35 } : worldView);
  }
  if (field === 'type') tab.reveal = !value && Boolean(tab.place);
  renderFilters();
}

function render() { stopCamera(); renderTabs(); renderMap(); renderFilters(); }
for (const field of fields) $(field).onchange = event => setField(field, event.target.value);
$('add-tab').onclick = () => { addTab(); $(`tab-${state.active}`).focus(); };
$('world-view').onclick = () => moveCamera(worldView);
function updateZoomButtons() {
  const { zoom } = current().view;
  $('zoom-in').disabled = zoom >= maxZoom;
  $('zoom-out').disabled = zoom <= minZoom;
}

function zoomMap(factor) {
  stopCamera();
  const { view } = current();
  view.zoom = Math.max(minZoom, Math.min(maxZoom, view.zoom * factor));
  updateZoomButtons();
  scheduleMap();
}

for (const [id, factor] of [['zoom-in', 1.25], ['zoom-out', .8]]) {
  $(id).onclick = () => zoomMap(factor);
}

const mapStage = $('map-stage');
let drag = null;
new ResizeObserver(scheduleMap).observe(mapStage);

function rotateMap(view, lon, lat) {
  stopCamera();
  view.lon = ((view.lon + lon + 540) % 360) - 180;
  view.lat = Math.max(-89, Math.min(89, view.lat + lat));
  scheduleMap();
}

mapStage.addEventListener('wheel', event => {
  if (event.ctrlKey || event.deltaY === 0) return;
  event.preventDefault();
  const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 160 : 1);
  zoomMap(Math.exp(Math.max(-.3, Math.min(.3, -pixels * .0025))));
}, { passive: false });

mapStage.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
  stopCamera();
  drag = { id: event.pointerId, tab: current(), x: event.clientX, y: event.clientY };
  mapStage.setPointerCapture(event.pointerId);
  mapStage.classList.add('is-dragging');
};

mapStage.onpointermove = event => {
  if (!drag || drag.id !== event.pointerId || drag.tab !== current()) return;
  const { view } = drag.tab;
  const radius = Math.min(mapStage.clientWidth, mapStage.clientHeight) * .43 * view.zoom;
  rotateMap(view, (drag.x - event.clientX) * 70 / radius, (event.clientY - drag.y) * 70 / radius);
  drag.x = event.clientX;
  drag.y = event.clientY;
};

mapStage.onlostpointercapture = () => {
  drag = null;
  mapStage.classList.remove('is-dragging');
};

mapStage.onkeydown = event => {
  if (event.target !== mapStage) return;
  const directions = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] };
  if (!directions[event.key]) return;
  event.preventDefault();
  rotateMap(current().view, ...directions[event.key]);
};

async function loadEventData(session) {
  const cached = await readEventCache(session).catch(() => null);
  if (cached) return { data: cached };
  const response = await fetch('/api/events?format=compact');
  return { data: await readApiResponse(response), version: response.headers.get('X-Data-Version') };
}

async function enter(user) {
  const [{ data, version }, globe] = await Promise.all([
    loadEventData(user), createGlobe($('earth'), $('map-lines'))
  ]);
  drawGlobe = globe;
  state.data = data;
  state.eventsByPlace = indexEventData(data);
  state.tabs = [];
  state.next = 1;
  addTab();
  $('account-name').textContent = user.name;
  $('account').hidden = false;
  $('dashboard').hidden = false;
  $('dashboard-status').hidden = true;
  setTimeout(() => {
    pruneEventCache().catch(() => {});
    if (version) saveEventCache(user, version, data).catch(() => {});
  }, 0);
}

$('logout').onclick = async () => {
  const button = $('logout');
  button.disabled = true;
  try {
    await api('/api/logout', {});
    await clearEventCache().catch(() => {});
    location.replace('/login');
  } catch {
    button.disabled = false;
    $('map-status').textContent = 'Đăng xuất chưa hoàn tất. Vui lòng thử lại.';
  }
};

(async () => {
  try {
    await enter(await api('/api/session'));
  } catch (error) {
    if (error.status === 401) {
      await clearEventCache().catch(() => {});
      location.replace('/login');
    } else $('dashboard-status').textContent = error.message || 'Không mở được dashboard. Vui lòng tải lại trang.';
  }
})();

window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});
