const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const state = { stories: [], category: 'all', query: '', area: '', point: null, map: null, markers: [] };

function distanceKm(a, b) {
  const rad = x => x * Math.PI / 180;
  const dLat = rad(a.lat - b.lat);
  const dLng = rad(a.lng - b.lng);
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function visibleStories() {
  const query = state.query.trim().toLowerCase();
  return state.stories.filter(story => {
    const categoryMatch = state.category === 'all' || story.category === state.category;
    const areaMatch = !state.area || story.area === state.area || (state.point && distanceKm(story, state.point) <= 4);
    const text = `${story.title} ${story.area} ${story.place} ${story.summary} ${story.category} ${story.period}`.toLowerCase();
    return categoryMatch && areaMatch && (!query || text.includes(query));
  });
}

function renderStories() {
  const stories = visibleStories();
  $('#result-count').textContent = `${String(stories.length).padStart(2, '0')} ENTRIES`;
  $('#result-label').textContent = state.area ? state.area.toUpperCase() : 'THE COLLECTION';
  $('#map-caption-title').textContent = state.area || 'Bengaluru, mapped';
  $('#map-caption-copy').textContent = state.area ? `${stories.length} nearby atlas ${stories.length === 1 ? 'entry' : 'entries'}` : `${stories.length} stories · choose a marker to explore`;
  const grid = $('#story-grid');
  if (!stories.length) {
    grid.innerHTML = '<div class="empty-state"><b>No story found here yet.</b>Try another neighbourhood or suggest a place for the atlas.</div>';
  } else {
    grid.innerHTML = stories.map((story, index) => `<article class="story-card" tabindex="0" role="button" aria-label="Read ${escapeHtml(story.title)}" data-id="${escapeHtml(story.id)}" style="--card-index:${index}">
      <div class="story-image">${story.photo ? `<img src="${escapeHtml(story.photo)}" alt="${escapeHtml(story.photoAlt)}" loading="lazy">` : '<div class="archive-art" aria-hidden="true"><span>COMMUNITY ARCHIVE</span><b>ಕಥೆ</b></div>'}<span class="story-tag">${story.isArchive ? 'Community archive' : escapeHtml(story.category)}</span><span class="story-open" aria-hidden="true">↗</span></div>
      <div class="story-body"><div class="story-area">${escapeHtml(story.place)}</div><h3>${escapeHtml(story.title)}</h3><div class="story-period">${escapeHtml(story.period)}</div><p>${escapeHtml(story.summary)}</p></div>
    </article>`).join('');
    $$('.story-card', grid).forEach(card => {
      card.addEventListener('click', () => openStory(card.dataset.id));
      card.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openStory(card.dataset.id); } });
    });
    $$('img', grid).forEach(img => img.addEventListener('error', () => { img.style.visibility = 'hidden'; }, { once: true }));
  }
  renderMarkers(stories);
}

function openStory(id) {
  const story = state.stories.find(entry => entry.id === id);
  if (!story) return;
  $('#dialog-kicker').textContent = `${story.place} · ${story.category}`;
  $('#dialog-title').textContent = story.title;
  $('#dialog-period').textContent = story.period;
  $('#dialog-detail').textContent = story.detail;
  $('#dialog-visit').textContent = story.isArchive ? `NEIGHBOURHOOD  ·  ${story.place}` : `VISIT / FIELDWORK  ·  ${story.visit}`;
  const credit = $('#dialog-credit');
  credit.href = story.photoPage;
  credit.hidden = !story.photoPage;
  credit.textContent = story.photoPage ? `${story.photoCredit} · View image source ↗` : '';
  $('#dialog-image').innerHTML = story.photo ? `<img src="${escapeHtml(story.photo)}" alt="${escapeHtml(story.photoAlt)}">` : '<div class="archive-art archive-art-large" aria-hidden="true"><span>COMMUNITY ARCHIVE</span><b>ಕಥೆ</b></div>';
  $('#dialog-image img')?.addEventListener('error', event => { event.currentTarget.remove(); }, { once: true });
  const record = [story.contributor ? `Shared by ${story.contributor}` : '', story.storyDate || '', story.source ? `Source: ${story.source}` : '', story.permissionRecorded ? 'Permission recorded' : ''].filter(Boolean);
  $('#dialog-source').textContent = record.join(' · ');
  $('#story-dialog').showModal();
}

function renderArchive(items) {
  const grid = $('#archive-grid');
  const count = $('#archive-count');
  count.textContent = `${items.length} ${items.length === 1 ? 'published community story' : 'published community stories'}`;
  if (!items.length) {
    grid.innerHTML = '<div class="archive-empty">No community stories have been published yet. Share a real oral history or neighbourhood memory to begin the archive.</div>';
    return;
  }
  grid.innerHTML = items.map(item => `<article class="archive-card">
    <div class="archive-card-meta">${escapeHtml(item.storyDate)} · ${escapeHtml(item.place)}</div>
    <h3>${escapeHtml(item.title)}</h3>
    <p>${escapeHtml(item.details)}</p>
    <div class="archive-card-credit">Shared by ${escapeHtml(item.contributor)}</div>
    ${item.source ? `<div class="archive-card-source">Source: ${escapeHtml(item.source)}</div>` : ''}
    <div class="archive-card-proof">${item.permissionRecorded ? 'Permission recorded' : 'Permission not recorded'}</div>
    <button class="archive-open" type="button" data-story="community-${escapeHtml(item.id)}">Open in atlas ↗</button>
  </article>`).join('');
  $$('.archive-open', grid).forEach(button => button.addEventListener('click', () => openStory(button.dataset.story)));
}

function renderMarkers(stories = state.stories) {
  if (!state.map || !window.maplibregl) return;
  state.markers.forEach(marker => marker.remove());
  state.markers = stories.map(story => {
    const popup = new maplibregl.Popup({ offset: 23, closeButton: true }).setHTML(`<div class="map-popup"><strong>${escapeHtml(story.title)}</strong><span>${escapeHtml(story.area)} · ${escapeHtml(story.category)}</span><a href="#story" data-story="${escapeHtml(story.id)}">Open the story ↗</a></div>`);
    popup.on('open', () => popup.getElement()?.querySelector('[data-story]')?.addEventListener('click', event => { event.preventDefault(); openStory(event.currentTarget.dataset.story); }));
    return new maplibregl.Marker({ color: '#b45038', scale: 1.05 }).setLngLat([story.lng, story.lat]).setPopup(popup).addTo(state.map);
  });
}

function selectArea(label, point) {
  state.area = label;
  state.point = point ? { lat: point.lat ?? point[1], lng: point.lng ?? point[0] } : null;
  renderStories();
  $('#map-caption-copy').textContent = `${visibleStories().length} nearby atlas entries · area histories are growing`;
  $('#reset-map').classList.add('is-visible');
  $('#explore').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function clearArea() {
  state.area = '';
  state.point = null;
  $('#area-search').value = '';
  $('#reset-map').classList.remove('is-visible');
  renderStories();
}

function initializeMap() {
  if (!window.maplibregl) {
    $('#heritage-map').innerHTML = '<div class="map-fallback">The map needs an internet connection. You can still search and open the neighbourhood stories.</div>';
    return;
  }
  const map = new maplibregl.Map({
    container: 'heritage-map',
    style: 'https://tiles.openfreemap.org/styles/positron',
    center: [77.5946, 12.9716],
    zoom: 11.7,
    minZoom: 10,
    maxZoom: 17,
    scrollZoom: false,
    attributionControl: false
  });
  state.map = map;
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new maplibregl.AttributionControl({ customAttribution: '© OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors' }));
  map.on('click', event => {
    // Pin clicks also reach the map; leave them to the marker's popup.
    if (event.originalEvent.target.closest('.maplibregl-marker')) return;
    const point = { lat: event.lngLat.lat, lng: event.lngLat.lng };
    let closest = null;
    let best = Infinity;
    for (const story of state.stories) {
      const distance = distanceKm(story, point);
      if (distance < best) { best = distance; closest = story; }
    }
    if (best < 4 && closest) selectArea(closest.area, point);
  });
  map.on('error', () => {
    if ($('#map-caption-copy')) $('#map-caption-copy').textContent = 'Map connection interrupted · stories remain available below';
  });
  map.on('load', () => renderMarkers());
}

async function findArea() {
  const input = $('#area-search');
  const button = $('#area-search-button');
  const query = input.value.trim();
  if (!query) return;
  const wanted = query.toLowerCase();
  // The city name alone means "show everything", not one neighbourhood.
  if (wanted === 'bengaluru' || wanted === 'bangalore') {
    clearArea();
    state.map?.easeTo({ center: [77.5946, 12.9716], zoom: 11.7, duration: 900 });
    return;
  }
  const local = state.stories.find(story => story.area.toLowerCase().includes(wanted) || story.place.split('·')[0].toLowerCase().includes(wanted));
  if (local) {
    selectArea(local.area, { lat: local.lat, lng: local.lng });
    state.map?.easeTo({ center: [local.lng, local.lat], zoom: 14, duration: 900 });
    return;
  }
  const previousText = button.textContent;
  button.textContent = '…';
  button.disabled = true;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&viewbox=77.35,13.20,77.85,12.75&bounded=1&q=${encodeURIComponent(`${query} Bengaluru`)}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error('Search service unavailable');
    const [result] = await response.json();
    if (!result) throw new Error('Neighbourhood not found');
    const point = { lat: Number(result.lat), lng: Number(result.lon) };
    if (point.lat < 12.7 || point.lat > 13.25 || point.lng < 77.2 || point.lng > 77.95) throw new Error('Outside Bengaluru');
    selectArea(query, point);
    state.map?.easeTo({ center: [point.lng, point.lat], zoom: 14, duration: 900 });
  } catch {
    $('#map-caption-copy').textContent = 'Could not find that area · try a Bengaluru neighbourhood name';
  } finally {
    button.textContent = previousText;
    button.disabled = false;
  }
}

async function submitContribution(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const status = $('#form-status');
  const button = $('.submit-button', form);
  const data = new FormData(form);
  status.className = '';
  status.textContent = 'Sending your note…';
  button.disabled = true;
  try {
    const response = await fetch('/api/contributions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: data.get('name'),
        category: data.get('category'),
        title: data.get('title'),
        place: data.get('place'),
        details: data.get('details'),
        storyDate: data.get('storyDate'),
        source: data.get('source'),
        consent: data.get('consent') === 'on'
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not save this suggestion.');
    status.className = 'success';
    status.textContent = 'Your suggestion is in the review queue. Thank you for adding to the atlas.';
    form.reset();
  } catch (error) {
    status.className = 'error';
    status.textContent = error.message || 'Connection issue. Please try again.';
  } finally {
    button.disabled = false;
  }
}

function setupInteractions() {
  $('#story-search').addEventListener('input', event => { state.query = event.target.value; renderStories(); });
  $$('.filter-chip').forEach(chip => chip.addEventListener('click', () => {
    state.category = chip.dataset.category;
    $$('.filter-chip').forEach(item => { const active = item === chip; item.classList.toggle('active', active); item.setAttribute('aria-pressed', String(active)); });
    renderStories();
  }));
  $('#area-search-button').addEventListener('click', findArea);
  $('#area-search').addEventListener('keydown', event => { if (event.key === 'Enter') findArea(); });
  $('#reset-map').addEventListener('click', clearArea);
  $('#view-toggle').addEventListener('click', event => {
    const button = event.currentTarget;
    const active = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(active));
    button.innerHTML = active ? '<span>▦</span> Story view' : '<span>◉</span> Map view';
    $('.atlas-layout').classList.toggle('map-focused', active);
    state.map?.resize();
  });
  $('#show-traditions').addEventListener('click', () => {
    state.category = 'Traditions';
    $$('.filter-chip').forEach(item => { const active = item.dataset.category === 'Traditions'; item.classList.toggle('active', active); item.setAttribute('aria-pressed', String(active)); });
    renderStories();
    $('#explore').scrollIntoView({ behavior: 'smooth' });
  });
  $('#contribution-form').addEventListener('submit', submitContribution);
  $('#dialog-close').addEventListener('click', () => $('#story-dialog').close());
  $('#story-dialog').addEventListener('click', event => { if (event.target === $('#story-dialog')) $('#story-dialog').close(); });
  $('#menu-toggle').addEventListener('click', event => {
    const open = event.currentTarget.getAttribute('aria-expanded') !== 'true';
    event.currentTarget.setAttribute('aria-expanded', String(open));
    $('.main-nav').classList.toggle('open', open);
  });
  $$('.main-nav a').forEach(link => link.addEventListener('click', () => { $('.main-nav').classList.remove('open'); $('#menu-toggle').setAttribute('aria-expanded', 'false'); }));
}

async function start() {
  setupInteractions();
  initializeMap();
  try {
    const response = await fetch('/api/stories');
    if (!response.ok) throw new Error('Could not load the atlas');
    state.stories = await response.json();
    $('#place-count').textContent = String(state.stories.length).padStart(2, '0');
    $('#all-count').textContent = String(state.stories.length).padStart(2, '0');
    $('#hero-total').textContent = String(state.stories.length).padStart(2, '0');
    renderStories();
    try {
      const archiveResponse = await fetch('/api/archive');
      if (!archiveResponse.ok) throw new Error('Could not load the community archive.');
      renderArchive(await archiveResponse.json());
    } catch {
      $('#archive-count').textContent = 'Archive unavailable';
      $('#archive-grid').innerHTML = '<div class="archive-empty">The community archive could not load. Refresh the page to try again.</div>';
    }
  } catch {
    $('#story-grid').innerHTML = '<div class="empty-state"><b>The atlas could not connect.</b>Start the local server and refresh this page.</div>';
  }
}

start();
