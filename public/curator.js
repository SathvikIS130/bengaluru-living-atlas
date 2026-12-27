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
    copy.append(node('div', 'queue-name', item.name ? `Shared by ${item.name}` : 'Name not provided'));
    copy.append(node('p', '', item.details));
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
    const actions = node('div');
    actions.style.cssText = 'display:flex;gap:8px';
    actions.append(button, remove);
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
