const form = document.querySelector('#admin-form');
const keyInput = document.querySelector('#admin-key');
const status = document.querySelector('#admin-status');
const list = document.querySelector('#queue-list');
const count = document.querySelector('#queue-count');
let curatorKey = '';

const node = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

function makePublishPanel(item) {
  const panel = node('form', 'publish-panel');
  panel.innerHTML = `<p>Enter a point in Bengaluru to add this approved story to the map.</p>
    <div class="publish-coordinates">
      <label>Latitude <input name="lat" type="number" min="12.7" max="13.25" step="0.000001" required placeholder="12.9716"></label>
      <label>Longitude <input name="lng" type="number" min="77.2" max="77.95" step="0.000001" required placeholder="77.5946"></label>
    </div>
    <div class="publish-actions"><button type="submit">Approve and publish</button><button type="button" data-cancel>Cancel</button></div>`;
  panel.querySelector('[data-cancel]').addEventListener('click', () => panel.remove());
  panel.addEventListener('submit', async event => {
    event.preventDefault();
    const publishButton = panel.querySelector('[type="submit"]');
    publishButton.disabled = true;
    try {
      const result = await fetch(`/api/contributions/${item.id}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Atlas-Admin-Key': curatorKey },
        body: JSON.stringify({ lat: Number(panel.elements.lat.value), lng: Number(panel.elements.lng.value) })
      });
      const data = await result.json();
      if (!result.ok) throw new Error(data.error || 'Could not publish this story.');
      status.textContent = 'Approved and published to the atlas.';
      await loadQueue();
    } catch (error) {
      status.textContent = error.message;
      publishButton.disabled = false;
    }
  });
  return panel;
}

async function loadQueue() {
  const response = await fetch('/api/contributions', { headers: { 'X-Atlas-Admin-Key': curatorKey } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not load review queue.');
  list.replaceChildren();
  count.textContent = `${data.length} ${data.length === 1 ? 'suggestion' : 'suggestions'}`;
  if (!data.length) {
    list.append(node('div', 'queue-empty', 'The review queue is clear. New community suggestions will appear here.'));
    return;
  }
  data.forEach(item => {
    const card = node('article', 'queue-card');
    const copy = node('div');
    copy.append(node('div', 'queue-meta', `${item.category} · ${item.place || 'Place not specified'} · ${item.status}`));
    copy.append(node('h3', '', item.title));
    copy.append(node('div', 'queue-name', item.name ? `Contributor credit: ${item.name}` : 'Contributor credit: Anonymous'));
    copy.append(node('div', 'queue-name', `${item.storyDate || 'Date not provided'} · ${item.consent ? 'Permission recorded' : 'Permission missing'}`));
    if (item.source) copy.append(node('div', 'queue-name', `Source: ${item.source}`));
    copy.append(node('p', '', item.details));
    const actions = node('div', 'queue-actions');
    if (item.status === 'published') {
      const published = node('button', '', 'Published to atlas');
      published.type = 'button';
      published.disabled = true;
      actions.append(published);
    } else {
      const button = node('button', '', item.status === 'reviewed' ? 'Return to pending' : 'Mark reviewed');
      button.type = 'button';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          const nextStatus = item.status === 'reviewed' ? 'pending' : 'reviewed';
          const result = await fetch(`/api/contributions/${item.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'X-Atlas-Admin-Key': curatorKey },
            body: JSON.stringify({ status: nextStatus })
          });
          if (!result.ok) throw new Error('Could not update this suggestion.');
          await loadQueue();
        } catch (error) {
          status.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      });
      const publish = node('button', '', 'Approve & publish');
      publish.type = 'button';
      publish.disabled = !item.consent || !item.place || !item.storyDate;
      publish.title = publish.disabled ? 'Permission, neighbourhood and date are required before publication.' : 'Add map coordinates and publish this story.';
      publish.addEventListener('click', () => {
        const existing = card.querySelector('.publish-panel');
        if (existing) existing.remove();
        else card.append(makePublishPanel(item));
      });
      actions.append(button, publish);
    }
    const remove = node('button', '', 'Delete');
    remove.type = 'button';
    remove.addEventListener('click', async () => {
      if (!window.confirm(`Delete "${item.title}" permanently?`)) return;
      remove.disabled = true;
      try {
        const result = await fetch(`/api/contributions/${item.id}`, { method: 'DELETE', headers: { 'X-Atlas-Admin-Key': curatorKey } });
        if (!result.ok) throw new Error('Could not delete this suggestion.');
        await loadQueue();
      } catch (error) {
        status.textContent = error.message;
        remove.disabled = false;
      }
    });
    actions.append(remove);
    card.append(copy, actions);
    list.append(card);
  });
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  curatorKey = keyInput.value;
  status.textContent = 'Checking access…';
  try {
    await loadQueue();
    status.textContent = 'Review queue loaded.';
  } catch (error) {
    status.textContent = error.message;
    count.textContent = 'Access unavailable';
    list.replaceChildren(node('div', 'queue-empty', 'Check the curator key and server settings, then try again.'));
  }
});
