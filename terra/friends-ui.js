// The Friends panel: links that let friends follow your position for a while,
// and the friends whose links you opened, on the map. Positions are sent and
// asked for only while Terra is in front: web apps cannot do it otherwise.
import { newShare, isOver, isDue, isId, pause, relay, OLD } from './friends.js';
import { friendLink, sendLink } from './share.js';
import { getLocale, onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const node = (tag, text, className) => { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; };
const COLOURS = ['#7a4fb0', '#c2571a', '#0f7a6c', '#b0306a', '#3c5fc4', '#6b7415'];
const colourOf = id => COLOURS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % COLOURS.length];
const MANY = 20;

export function friendsUI({ relayURL, notice, remember, remembered, openSheet, showPoint, reveal, distanceTo }) {
  const server = relay(relayURL), base = new URL('./', location.href).href;
  const valid = list => (Array.isArray(list) ? list : []).filter(s => isId(s?.id) && isId(s?.key));
  let shares = valid(remembered('shares', [])).filter(s => s.token), friends = valid(remembered('friends', []));
  // Stopped without a connection: still to be deleted at the relay.
  let ending = valid(remembered('shares-ending', [])).filter(s => s.token);
  let map = null, watch = null, ticker = null, fix = null, problem = '', busy = false;
  const sent = new Map(), failed = new Map(), asked = new Map(), markers = new Map();
  const isOpen = () => !$('friends-sheet').hidden;
  const keepShares = () => { remember('shares', shares); remember('shares-ending', ending); };
  const keepFriends = () => remember('friends', friends);

  // --- Your position ----------------------------------------------------------
  function located(position) {
    // (An old position is where you were.)
    if (navigator.geolocation?.stale) return;
    const { coords, timestamp } = position, now = Date.now();
    fix = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, time: Math.min(timestamp || now, now) };
    if (/location|position/.test(problem)) problem = '';
    send();
  }
  function follow() {
    const wanted = shares.length > 0 && !document.hidden && !!navigator.geolocation;
    if (wanted && watch === null) {
      watch = navigator.geolocation.watchPosition(located, error => {
        if (error.code === 1) { problem = 'Sharing needs location access: allow it for Terra in your browser settings.'; stopWatch(); }
        else problem = 'Your position is unavailable right now.';
        draw();
      }, { enableHighAccuracy: true, maximumAge: 5000 });
    } else if (!wanted) stopWatch();
    const ticking = !document.hidden && (shares.length || friends.length || ending.length);
    if (ticking && !ticker) ticker = setInterval(tick, 10000); else if (!ticking) { clearInterval(ticker); ticker = null; }
  }
  function stopWatch() { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; }
  async function send() {
    if (busy || !fix || !navigator.onLine) return;
    const now = Date.now(), due = shares.filter(s => !isOver(s, now) && isDue(fix, sent.get(s.id), now) && now - (failed.get(s.id) ?? 0) > 15000);
    if (!due.length) return;
    busy = true;
    const what = fix;
    await Promise.all(due.map(async share => {
      try {
        await server.send(share, what, now);
        // (Stopped while it was on its way: it must not stay there.)
        if (!shares.includes(share)) { ending = [...ending.filter(s => s.id !== share.id), share]; keepShares(); }
        sent.set(share.id, { ...what, at: now }); failed.delete(share.id);
      } catch { failed.set(share.id, Date.now()); }
    }));
    busy = false; draw();
    if (ending.length) finish();
  }
  async function finish() {
    if (!navigator.onLine) return;
    await Promise.all(ending.map(async share => {
      try { await server.stop(share); ending = ending.filter(s => s !== share); } catch { /* tried again later */ }
    }));
    keepShares();
  }
  function stop(share) {
    shares = shares.filter(s => s !== share); ending = [...ending, share];
    keepShares(); follow(); draw(); finish();
    notice(navigator.onLine ? 'Friends no longer see your position with that link.' : 'Sharing stopped. Friends see your last position until there is a connection.');
  }
  const linkOf = share => friendLink(base, { ...share, name: $('share-name').value });
  async function pass(share) {
    const done = await sendLink(linkOf(share), 'Terra');
    if (done === 'copied') notice('Link copied: paste it in a message to your friends.'); else if (done === 'failed') notice('The link could not be copied.');
    return done === 'shared' || done === 'copied';
  }
  $('share-name').value = remembered('my-name', '');
  $('share-name').onchange = () => remember('my-name', $('share-name').value.trim());
  $('share-hours').value = String(remembered('share-hours', 3));
  $('share-form').onsubmit = async event => {
    event.preventDefault();
    if (!navigator.geolocation) { notice('This browser cannot give your position.'); return; }
    if (!$('share-name').value.trim()) { notice('Write your name first, so friends know who it is.'); $('share-name').focus(); return; }
    if (shares.length >= MANY) { notice('Too many links: stop one first.'); return; }
    const hours = Number($('share-hours').value), button = $('share-start');
    remember('my-name', $('share-name').value.trim()); remember('share-hours', hours);
    button.disabled = true; notice('');
    try {
      const share = await newShare(hours, $('share-label').value.trim());
      // Nothing is shared unless the link has gone out.
      if (!await pass(share)) return;
      shares = [...shares, share]; keepShares(); $('share-label').value = '';
      follow(); draw(); send();
      // (The new link, and how to stop it, in sight.)
      $('shares-list').lastElementChild?.scrollIntoView({ block: 'nearest' });
    } finally { button.disabled = false; }
  };

  // --- Friends' positions -----------------------------------------------------
  async function refresh(all = false) {
    if (!navigator.onLine || document.hidden) return;
    const now = Date.now(), due = friends.filter(f => all || now - (asked.get(f.id) ?? 0) >= pause(f, now) - 2000);
    if (!due.length) return;
    await Promise.all(due.map(async friend => {
      asked.set(friend.id, now);
      try {
        const last = await server.read(friend);
        // Ended or stopped: the last position is forgotten here too.
        friend.last = last; friend.none = !last; if (last) friend.until = last.until;
      } catch { /* the last one stays, with its age */ }
    }));
    keepFriends(); drawMarkers(); draw();
  }
  async function add({ id, key, name }) {
    if (shares.some(s => s.id === id)) { openSheet('friends-sheet'); notice('This is your own link: send it to your friends.'); return; }
    let friend = friends.find(f => f.id === id);
    if (friend) { friend.key = key; if (name) friend.name = name; }
    else {
      if (friends.length >= MANY) { notice('Too many friends: remove one first.'); return; }
      friend = { id, key, name: name || '' }; friends = [...friends, friend];
    }
    keepFriends(); openSheet('friends-sheet'); follow(); draw();
    await refresh(true);
    if (friend.last) reveal([friend.last.lat, friend.last.lon]);
    else notice(navigator.onLine ? 'No position from this friend yet. It will appear here.' : 'You are offline: your friend appears once there is a connection.');
  }
  const ago = time => { const m = Math.max(0, Math.floor((Date.now() - time) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} days ago`; };
  const nameOf = friend => friend.name || 'Friend';
  function show(friend) {
    const { lat, lon, accuracy, time } = friend.last, name = nameOf(friend);
    reveal([lat, lon]);
    // (The name as the kind too: it is nobody else's place, so it is looked up nowhere.)
    showPoint({ lat, lon, title: name, kind: name, rows: [['Seen', [ago(time), accuracy ? `± ${Math.max(1, accuracy)} m` : null].filter(Boolean).join(' · ')]] });
  }
  function drawMarkers() {
    if (!map) return;
    for (const [id, marker] of markers) if (!friends.some(f => f.id === id && f.last)) { marker.remove(); markers.delete(id); }
    for (const friend of friends) {
      if (!friend.last) continue;
      let marker = markers.get(friend.id);
      if (!marker) {
        const el = node('button', undefined, 'friend'), dot = node('span', undefined, 'friend-dot'), label = node('span', undefined, 'friend-name');
        el.type = 'button'; el.translate = false; el.style.setProperty('--c', colourOf(friend.id)); el.append(dot, label);
        el.onclick = event => { event.stopPropagation(); const f = friends.find(f => f.id === friend.id); if (f?.last) show(f); };
        marker = new maplibregl.Marker({ element: el, opacityWhenCovered: '0.6' }).setLngLat([friend.last.lon, friend.last.lat]).addTo(map);
        markers.set(friend.id, marker);
      }
      const el = marker.getElement(), name = nameOf(friend);
      el.querySelector('.friend-dot').textContent = [...name][0].toLocaleUpperCase(); el.querySelector('.friend-name').textContent = name; el.setAttribute('aria-label', name);
      el.classList.toggle('old', Date.now() - friend.last.time > OLD);
      marker.setLngLat([friend.last.lon, friend.last.lat]);
    }
  }

  // --- The panel --------------------------------------------------------------
  const clock = ms => new Date(ms).toLocaleString(getLocale(), { ...(new Date(ms).toDateString() === new Date().toDateString() ? {} : { weekday: 'short' }), hour: '2-digit', minute: '2-digit' });
  const button = (text, run, className) => { const b = node('button', text, className); b.type = 'button'; b.onclick = run; return b; };
  function draw() {
    const n = shares.length;
    $('share-chip').hidden = !n;
    const lost = n && !navigator.onLine;
    $('share-chip').dataset.state = lost || problem ? 'paused' : 'on';
    $('share-chip-text').textContent = lost ? 'Position not shared: offline' : problem ? 'Position not shared' : 'Sharing your position';
    if (!isOpen()) return;
    $('shares-list').replaceChildren(...shares.map(share => {
      const li = node('li'), text = node('div', undefined, 'log-trip'), last = sent.get(share.id), title = node('b', share.label || 'Link');
      if (share.label) title.translate = false;
      text.append(title, node('small', share.until === null ? 'Until you stop' : `Until ${clock(share.until)}`), node('small', last ? `Sent ${ago(last.at)}` : 'Not sent yet'));
      li.append(text, button('Link', () => pass(share), 'log-join'), button('Stop', () => stop(share), 'log-remove'));
      return li;
    }));
    const state = !n ? '' : lost ? 'No connection: your position is sent when it is back.' : problem || (shares.some(s => failed.has(s.id)) ? 'Your position could not be sent: Terra tries again.' : '');
    $('shares-state').hidden = !state; $('shares-state').textContent = state;
    $('friends-seen').hidden = !friends.length;
    $('friends-list').replaceChildren(...friends.map(friend => {
      const li = node('li'), b = button(undefined, () => show(friend), 'log-trip'), name = node('b', nameOf(friend)), { last } = friend;
      if (friend.name) name.translate = false;
      b.disabled = !last; b.style.setProperty('--c', colourOf(friend.id));
      const away = last && distanceTo([last.lat, last.lon]);
      b.append(name);
      if (last) { b.append(node('small', [ago(last.time), away].filter(Boolean).join(' · '))); b.append(node('small', last.until ? `Until ${clock(last.until)}` : 'Until they stop')); }
      else b.append(node('small', !friend.none ? 'Not found yet' : friend.until !== undefined ? 'No longer sharing' : 'No position yet'));
      li.append(b, button('Remove', () => {
        const before = friends; friends = friends.filter(f => f !== friend); keepFriends(); drawMarkers(); follow(); draw();
        notice('Friend removed.', { label: 'Undo', run: () => { friends = before; keepFriends(); drawMarkers(); follow(); draw(); notice(''); } });
      }, 'log-remove'));
      return li;
    }));
  }
  function tick() {
    const over = shares.filter(s => isOver(s));
    if (over.length) {
      // (The relay has deleted them by itself.)
      shares = shares.filter(s => !over.includes(s)); keepShares(); follow();
      notice('Sharing is over: friends no longer see your position.');
    }
    ending = ending.filter(s => !isOver(s));
    send(); if (ending.length) finish(); refresh(); drawMarkers(); draw();
  }
  function wake() { follow(); if (!document.hidden) { tick(); refresh(true); } }
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake); addEventListener('offline', draw);
  for (const id of ['share-chip', 'open-friends', 'here-live']) $(id).onclick = () => openSheet('friends-sheet');
  onLanguageChange(draw);

  return { add, opened() { draw(); refresh(true); }, attach(m) { map = m; drawMarkers(); }, start() { wake(); draw(); } };
}
