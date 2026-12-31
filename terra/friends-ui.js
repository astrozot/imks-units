// The Friends panel: friends and groups who see each other's positions, their
// invitations, and everybody on the map. Two friends are a group of two inside
// (groups.js), shown simply as a friend. Links of the earlier kind, for one
// direction only (friends.js), still work until they end. Positions are sent
// and asked for only while Terra is in front: web apps cannot do it otherwise.
import { isOver, isDue, isId, relay, OLD } from './friends.js';
import { newGroup, newPerson, isOwner, others, isSharing, begin, people, groupRelay, readCode, showCode } from './groups.js';
import { joinLink, readLink, sendLink } from './share.js';
import { qrDrawing, scanner } from './qr.js';
import { getLocale, onLanguageChange, t } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const node = (tag, text, className) => { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; };
const COLOURS = ['#7a4fb0', '#c2571a', '#0f7a6c', '#b0306a', '#3c5fc4', '#6b7415'];
const colourOf = id => COLOURS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % COLOURS.length];
const MANY = 20, HOURS = [3, 6, 12, 24, 48, 0];
// Safari on an iPhone or iPad: Terra on the home screen is another one, that no link opens.
const inSafari = () => (/iPhone|iPad|iPod/.test(navigator.platform) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1)) && !navigator.standalone;

export function friendsUI({ relayURL, notice, remember, remembered, openSheet, showPoint, reveal, revealAll, distanceTo }) {
  const server = relay(relayURL), rooms = groupRelay(relayURL), base = new URL('./', location.href).href;
  const valid = list => (Array.isArray(list) ? list : []).filter(s => isId(s?.id) && isId(s?.key));
  let groups = valid(remembered('groups', [])).filter(g => g.token && Array.isArray(g.members));
  // Left without a connection: the relay is still to be told.
  let leaving = valid(remembered('groups-leaving', [])).filter(g => g.token);
  let hidden = remembered('friends-hidden', []); if (!Array.isArray(hidden)) hidden = [];
  let me = remembered('friends-me', null); if (typeof me !== 'string') { me = newPerson(); remember('friends-me', me); }
  // The earlier links: yours, still sent until they end or you stop; friends'.
  let shares = valid(remembered('shares', [])).filter(s => s.token), friends = valid(remembered('friends', []));
  let ending = valid(remembered('shares-ending', [])).filter(s => s.token);
  let map = null, watch = null, ticker = null, fix = null, problem = '', busy = false;
  const sent = new Map(), failed = new Map(), asked = new Map(), markers = new Map(), working = new Set();
  const isOpen = () => !$('friends-sheet').hidden;
  const keepShares = () => { remember('shares', shares); remember('shares-ending', ending); };
  const keepFriends = () => remember('friends', friends);
  const keepGroups = () => { remember('groups', groups); remember('groups-leaving', leaving); };
  const myName = () => $('share-name').value.trim(), person = () => ({ name: myName(), who: me });
  const nameOf = friend => friend.name || 'Friend';
  // Shared with somebody, right now.
  const active = (now = Date.now()) => groups.filter(g => isSharing(g, now));

  // --- Your position ----------------------------------------------------------
  function located(position) {
    // (An old position is where you were.)
    if (navigator.geolocation?.stale) return;
    const { coords, timestamp } = position, now = Date.now();
    fix = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, time: Math.min(timestamp || now, now) };
    if (/location|position/.test(problem)) problem = '';
    send(); syncAll();
  }
  function follow() {
    const wanted = (shares.length > 0 || active().length > 0) && !document.hidden && !!navigator.geolocation;
    if (wanted && watch === null) {
      watch = navigator.geolocation.watchPosition(located, error => {
        if (error.code === 1) { problem = 'Sharing needs location access: allow it for Terra in your browser settings.'; stopWatch(); }
        else problem = 'Your position is unavailable right now.';
        draw();
      }, { enableHighAccuracy: true, maximumAge: 5000 });
    } else if (!wanted) stopWatch();
    const ticking = !document.hidden && (shares.length || friends.length || ending.length || groups.length || leaving.length);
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
  // Asked while your tap is fresh, not when the first friend arrives.
  const locate = () => navigator.geolocation?.getCurrentPosition(located, () => {}, { enableHighAccuracy: true, maximumAge: 60000, timeout: 20000 });

  // --- Groups -----------------------------------------------------------------
  // What a group needs now: one request sends it all and brings back the rest.
  function needs(group, all = false) {
    const now = Date.now(), sharing = isSharing(group, now), need = {};
    if (group.gone || now - (failed.get(group.id) ?? 0) < 15000) return null;
    if (sharing && fix && isDue(fix, sent.get(group.id), now)) need.fix = fix;
    else if (!sharing && group.posted) need.fix = null;
    if (group.named !== myName() && myName()) need.person = person();
    // Quicker while somebody is expected.
    const expected = !others(group).length && group.invite && isOpen(), recent = others(group).some(m => m.last && now - m.last.time < 10 * 60e3);
    const wait = expected ? 10e3 : isOpen() || recent ? 30e3 : 120e3;
    return all || Object.keys(need).length || now - (asked.get(group.id) ?? 0) >= wait - 2000 ? need : null;
  }
  async function sync(group, all = false) {
    if (working.has(group.id) || !navigator.onLine) return;
    const need = needs(group, all);
    if (!need) return;
    const now = Date.now(), before = new Set(others(group).map(m => m.id));
    working.add(group.id); asked.set(group.id, now);
    // (Before it goes: stopped meanwhile, it is taken back below.)
    if (need.fix) { group.posted = true; keepGroups(); }
    try {
      await rooms.sync(group, need, now);
      failed.delete(group.id);
      if (need.fix) sent.set(group.id, { ...need.fix, at: now }); else if (need.fix === null) { group.posted = false; sent.delete(group.id); }
      if (need.person) group.named = need.person.name;
      const come = others(group).filter(m => !before.has(m.id));
      if (come.length) {
        group.met = true; begin(group); follow();
        if (groups.includes(group)) notice(t(group.pair ? '{1} has accepted.' : '{1} has joined.').replace('{1}', () => come.map(nameOf).join(', ')));
      }
    } catch (error) {
      // Removed from it, or it is long unused.
      if (error.status === 403 || error.status === 404) { group.gone = true; group.posted = false; for (const m of group.members) m.last = null; follow(); }
      else failed.set(group.id, Date.now());
    }
    working.delete(group.id);
    if (!groups.includes(group)) return;
    keepGroups(); drawMarkers(); draw();
    const more = needs(group); if (more && 'fix' in more) sync(group);
  }
  function syncAll(all = false) { if (!document.hidden) for (const group of groups) sync(group, all); }
  async function finishLeaving() {
    if (!navigator.onLine) return;
    await Promise.all(leaving.map(async group => {
      try { await rooms.leave(group); } catch (error) { if (error.status !== 403 && error.status !== 404) return; }
      leaving = leaving.filter(g => g !== group);
    }));
    keepGroups();
  }
  function leave(group) {
    groups = groups.filter(g => g !== group); if (!group.gone) leaving = [...leaving, group];
    keepGroups(); follow(); drawMarkers(); draw(); finishLeaving();
    if (!navigator.onLine && group.posted) notice('Sharing stopped. Friends see your last position until there is a connection.');
  }
  async function dismiss(group, member) {
    try { await rooms.leave(group, member.id); } catch { notice(TROUBLE); return; }
    group.members = group.members.filter(m => m.id !== member.id); group.invite = null;
    keepGroups(); drawMarkers(); draw(); sync(group, true);
  }
  // `hours`: how long, 0 until stopped, or null not to share.
  function setSharing(group, hours) {
    group.sharing = hours !== null; delete group.until;
    if (group.sharing) { group.hours = hours; remember('share-hours', hours); sent.delete(group.id); begin(group); locate(); }
    keepGroups(); follow(); draw(); sync(group, true);
    if (!group.sharing && !navigator.onLine && group.posted) notice('Sharing stopped. Friends see your last position until there is a connection.');
  }
  const TROUBLE = 'Terra could not reach its relay. Try again with a connection.';
  async function invite(group) {
    if (group.invite?.until > Date.now() + 10 * 60e3) { opened = group.id; draw(); return; }
    try { group.invite = await rooms.invite(group, person()); opened = group.id; asked.delete(group.id); keepGroups(); }
    catch { notice(TROUBLE); }
    draw();
  }
  async function pass(group) {
    const code = showCode(group.invite.code), text = t(group.pair ? 'Let us see each other’s position in Terra. Code: {1}' : 'Join our group in Terra to see each other’s position. Code: {1}').replace('{1}', code);
    const done = await sendLink(joinLink(base, group.invite.code), 'Terra', text);
    if (done === 'copied') notice('Invitation copied: paste it in a message.'); else if (done === 'failed') notice('The link could not be copied.');
  }

  // --- A new friend or group, or an invitation ----------------------------------
  let setup = null, opened = null; // opened: the group whose invitation shows.
  function ask(kind, invitation = null, code = '') {
    setup = { kind, invitation };
    const title = $('setup-title'), named = kind === 'join' && invitation.from;
    title.textContent = kind === 'friend' ? 'Add a friend' : kind === 'group' ? 'New group'
      : t(invitation.pair ? '{1} invites you to see each other’s position' : '{1} invites you to the group “{2}”').replace('{1}', () => named || t('A friend')).replace('{2}', () => invitation.title);
    title.translate = kind !== 'join';
    $('setup-group-label').hidden = kind !== 'group'; $('setup-group').value = '';
    $('setup-app').hidden = kind !== 'join' || !inSafari(); $('setup-code').textContent = code && showCode(code);
    $('setup-name').value = myName(); $('setup-hours').value = String(remembered('share-hours', 3));
    $('setup-go').textContent = kind === 'join' ? 'Accept' : 'Create the invitation';
    $('friends-setup').hidden = false; $('friends-main').hidden = true;
    $('friends-sheet').querySelector('.sheet-body').scrollTop = 0;
  }
  function endSetup() { setup = null; $('friends-setup').hidden = true; $('friends-main').hidden = false; draw(); }
  $('friend-new').onclick = () => ask('friend'); $('group-new').onclick = () => ask('group'); $('setup-cancel').onclick = endSetup;
  $('friends-setup').onsubmit = async event => {
    event.preventDefault();
    const { kind, invitation } = setup, name = $('setup-name').value.trim(), title = $('setup-group').value.trim(), button = $('setup-go');
    if (kind === 'group' && !title) { notice('Give the group a name.'); $('setup-group').focus(); return; }
    if (!name) { notice('Write your name first, so friends know who it is.'); $('setup-name').focus(); return; }
    if (groups.length >= MANY) { notice('Too many friends and groups: remove one first.'); return; }
    if (!navigator.onLine) { notice('An invitation needs a connection.'); return; }
    const choice = $('setup-hours').value, hours = choice === 'no' ? null : Number(choice);
    if (hours !== null) { remember('share-hours', hours); locate(); }
    $('share-name').value = name; remember('my-name', name);
    button.disabled = true; notice('');
    try {
      let group;
      if (kind === 'join') group = await rooms.join(invitation, person());
      else { group = await newGroup({ pair: kind === 'friend', title }); await rooms.create(group, person()); }
      Object.assign(group, { sharing: hours !== null, hours: hours ?? remembered('share-hours', 3), named: name, met: others(group).length > 0 });
      begin(group); asked.set(group.id, Date.now());
      groups = [...groups.filter(g => g.id !== group.id), group]; keepGroups();
      if (kind !== 'join') await invite(group);
      if (setup) endSetup();
      follow(); drawMarkers(); draw(); sync(group);
      document.querySelector(`[data-group="${group.id}"]`)?.scrollIntoView({ block: 'nearest' });
    } catch (error) { notice(kind === 'join' && (error.status === 403 || error.status === 404 || error.status === 409) ? USELESS : TROUBLE); }
    finally { button.disabled = false; }
  };
  const USELESS = 'This invitation is no longer good: ask for a new one.';
  async function invited(code) {
    if (scan) endScan();
    if (!isOpen()) openSheet('friends-sheet');
    if (groups.some(g => g.invite?.code === code)) { notice('This is your own invitation: send it to your friends.'); return; }
    if (!navigator.onLine) { notice('An invitation needs a connection.'); return; }
    notice('Opening the invitation…');
    let invitation; try { invitation = await rooms.look(code); } catch { notice(TROUBLE); return; }
    if (!invitation) { notice(USELESS); return; }
    notice('');
    if (groups.some(g => g.id === invitation.group && !g.gone)) { showCodeForm(false); notice('You are already in: nothing more to do.'); return; }
    showCodeForm(false); ask('join', invitation, code);
  }
  // The camera runs only while the panel shows it.
  let scan = null;
  function endScan() { scan?.stop(); scan = null; $('friends-scan').hidden = true; $('friends-main').hidden = !!setup; }
  $('scan-open').hidden = !navigator.mediaDevices?.getUserMedia;
  $('scan-open').onclick = async () => {
    showCodeForm(false); notice('');
    let wrong = false;
    $('friends-scan').hidden = false; $('friends-main').hidden = true;
    const mine = scan = scanner($('scan-video'), text => {
      const code = readCode(text);
      if (code) { endScan(); draw(); invited(code); return true; }
      if (!wrong) { wrong = true; notice('This QR code is not an invitation from Terra.'); }
      return false;
    });
    try { await mine.started; } catch (error) {
      if (scan !== mine) return;
      endScan(); notice(error.name === 'NotAllowedError' ? 'Camera access was not allowed. You can enable it in the browser’s site settings.' : 'The camera is unavailable.');
    }
  };
  $('scan-cancel').onclick = () => { endScan(); draw(); };
  new MutationObserver(() => { if (scan && !isOpen()) endScan(); }).observe($('friends-sheet'), { attributes: true, attributeFilter: ['hidden'] });
  function showCodeForm(on) { $('code-form').hidden = !on; $('code-open').setAttribute('aria-expanded', on); $('code-text').value = ''; if (on) $('code-text').focus(); }
  $('code-open').onclick = () => showCodeForm($('code-form').hidden);
  const isOld = text => /#friend=/.test(text);
  function readTyped() {
    const text = $('code-text').value, old = isOld(text) && readLink(text);
    if (old?.kind === 'friend') { showCodeForm(false); add(old); return; }
    const code = readCode(text);
    if (code) invited(code); else notice('This is not an invitation: it is eight letters and digits, or a link.');
  }
  $('code-form').onsubmit = event => { event.preventDefault(); readTyped(); };
  $('code-paste').hidden = !navigator.clipboard?.readText;
  $('code-paste').onclick = async () => {
    try { $('code-text').value = await navigator.clipboard.readText(); } catch { $('code-text').focus(); return; }
    readTyped();
  };
  $('share-name').value = remembered('my-name', '');
  $('share-name').onchange = () => { remember('my-name', myName()); syncAll(); };
  $('friends-me').onsubmit = event => { event.preventDefault(); $('share-name').blur(); };

  // --- Friends by an earlier link -----------------------------------------------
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
    if (shares.some(s => s.id === id)) { openSheet('friends-sheet'); notice('This is your own link.'); return; }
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
  function show(friend) {
    const { lat, lon, accuracy, time } = friend.last, name = nameOf(friend);
    reveal([lat, lon]);
    // (The name as the kind too: it is nobody else's place, so it is looked up nowhere.)
    showPoint({ lat, lon, title: name, kind: name, rows: [['Seen', [ago(time), accuracy ? `± ${Math.max(1, accuracy)} m` : null].filter(Boolean).join(' · ')]] });
  }
  // Everybody to be drawn, once each.
  const visible = () => [...people(groups, hidden), ...friends.filter(f => f.last && !hidden.includes(f.id)).map(f => ({ who: f.id, name: f.name, last: f.last }))];
  function drawMarkers() {
    if (!map) return;
    const all = visible();
    for (const [who, marker] of markers) if (!all.some(p => p.who === who)) { marker.remove(); markers.delete(who); }
    for (const { who, name: given, last } of all) {
      let marker = markers.get(who);
      if (!marker) {
        const el = node('button', undefined, 'friend'), dot = node('span', undefined, 'friend-dot'), label = node('span', undefined, 'friend-name');
        el.type = 'button'; el.translate = false; el.style.setProperty('--c', colourOf(who)); el.append(dot, label);
        el.onclick = event => { event.stopPropagation(); const p = visible().find(p => p.who === who); if (p) show(p); };
        marker = new maplibregl.Marker({ element: el, opacityWhenCovered: '0.6' }).setLngLat([last.lon, last.lat]).addTo(map);
        markers.set(who, marker);
      }
      const el = marker.getElement(), name = nameOf({ name: given });
      el.querySelector('.friend-dot').textContent = [...name][0].toLocaleUpperCase(); el.querySelector('.friend-name').textContent = name; el.setAttribute('aria-label', name);
      el.classList.toggle('old', Date.now() - last.time > OLD);
      marker.setLngLat([last.lon, last.lat]);
    }
  }
  $('friends-all').onclick = () => {
    hidden = []; for (const g of groups) g.off = false;
    remember('friends-hidden', hidden); keepGroups(); drawMarkers();
    const all = visible(); if (all.length) revealAll(all.map(p => [p.last.lat, p.last.lon]));
  };

  // --- The panel --------------------------------------------------------------
  const clock = ms => new Date(ms).toLocaleString(getLocale(), { ...(new Date(ms).toDateString() === new Date().toDateString() ? {} : { weekday: 'short' }), hour: '2-digit', minute: '2-digit' });
  const button = (text, run, className) => { const b = node('button', text, className); b.type = 'button'; b.onclick = run; return b; };
  // What cannot be undone takes two taps. (Kept through a redraw.)
  let armed = '';
  function twice(text, key, run) {
    const b = button(armed === key ? 'Tap again' : text, () => {
      if (armed === key) { armed = ''; run(); return; }
      armed = key; draw(); setTimeout(() => { if (armed === key) { armed = ''; draw(); } }, 4000);
    }, 'friends-out');
    b.dataset.key = key; if (armed === key) b.dataset.armed = '1';
    return b;
  }
  function eye(key, on, name, change) {
    const b = button(undefined, () => { change(); drawMarkers(); draw(); }, 'friends-eye');
    b.innerHTML = `<svg aria-hidden="true"><use href="#i-eye${on ? '' : '-off'}"/></svg>`;
    b.dataset.key = `eye-${key}`; b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', 'Show on the map'); b.title = name;
    return b;
  }
  const latest = who => people(groups.map(g => ({ ...g, off: false }))).find(p => p.who === who) ?? friends.find(f => f.id === who && f.last);
  const flip = who => { hidden = hidden.includes(who) ? hidden.filter(w => w !== who) : [...hidden, who]; remember('friends-hidden', hidden); };
  function row({ who, name, last }, nothing, ...more) {
    const el = node('div', undefined, 'friends-row'), b = button(undefined, () => { const now = latest(who); if (now) show(now); }, 'friends-who'), title = node('b', nameOf({ name }));
    if (name) title.translate = false;
    b.disabled = !last; b.dataset.key = `who-${who}`; b.style.setProperty('--c', colourOf(who));
    b.append(title, node('small', last ? [ago(last.time), distanceTo([last.lat, last.lon], fix && [fix.lat, fix.lon])].filter(Boolean).join(' · ') : nothing));
    el.append(b, ...more, eye(who, !hidden.includes(who), nameOf({ name }), () => flip(who)));
    return el;
  }
  function shareRow(group) {
    const el = node('div', undefined, 'friends-row friends-share'), label = node('label'), box = node('input', undefined, 'switch');
    box.type = 'checkbox'; box.checked = !!group.sharing; box.dataset.key = `share-${group.id}`;
    box.onchange = () => setSharing(group, box.checked ? group.hours ?? 3 : null);
    label.append(node('span', 'Share my position'), box); el.append(label);
    if (!group.sharing || group.until === undefined) return el;
    const select = node('select'), option = (value, text) => { const o = node('option', text); o.value = value; select.append(o); };
    select.setAttribute('aria-label', 'For how long'); select.dataset.key = `hours-${group.id}`;
    option('', group.until === null ? 'Until I stop' : `Until ${clock(group.until)}`);
    for (const h of HOURS) if (h || group.until !== null) option(h, h ? `For ${h} hours` : 'Until I stop');
    select.onchange = () => { const hours = Number(select.value); select.blur(); setSharing(group, hours); };
    el.append(select);
    return el;
  }
  function invitation(group) {
    const el = node('div', undefined, 'friends-invite'), code = node('b', showCode(group.invite.code)), send = node('div', undefined, 'actions'), b = button(undefined, () => pass(group), 'primary');
    code.translate = false; b.dataset.key = `send-${group.id}`;
    b.innerHTML = `<svg aria-hidden="true"><use href="${document.querySelector('#point-share use').getAttribute('href')}"/></svg>`; b.append('Send the invitation'); send.append(b);
    el.innerHTML = qrDrawing(joinLink(base, group.invite.code));
    el.firstChild.setAttribute('role', 'img'); el.firstChild.removeAttribute('aria-hidden'); el.firstChild.setAttribute('aria-label', 'QR code of the invitation');
    el.append(code, node('small', 'Together: scan it in Terra with Friends › Scan a code. Apart: send it, or read out the code.'), node('small', `Good until ${clock(group.invite.until)}`), send);
    return el;
  }
  function card(group) {
    const li = node('li', undefined, 'friends-card'), foot = node('div', undefined, 'friends-foot'), rest = others(group), live = group.invite?.until > Date.now();
    li.dataset.group = group.id;
    const quit = text => twice(text, `leave-${group.id}`, () => leave(group));
    if (group.pair) {
      const [friend] = rest;
      if (friend && !group.gone) { li.append(row(friend, 'Not sharing now'), shareRow(group)); foot.append(quit('Remove')); }
      else if (group.met || group.gone) {
        const name = group.friend || 'Friend', el = node('div', undefined, 'friends-row'), who = node('div', undefined, 'friends-who'), b = node('b', name);
        if (group.friend) b.translate = false;
        who.append(b, node('small', 'No longer connected')); el.append(who); li.append(el); foot.append(button('Remove', () => leave(group), 'friends-out'));
      } else {
        const el = node('div', undefined, 'friends-row'); el.append(node('h3', 'Waiting for your friend')); li.append(el);
        if (live) li.append(invitation(group)); else foot.append(button('New invitation', () => invite(group)));
        if (group.sharing) li.append(node('small', 'You share your position once they accept.'));
        foot.append(button('Cancel', () => leave(group), 'friends-out'));
      }
    } else {
      const head = node('div', undefined, 'friends-row'), title = node('h3', group.title); title.translate = false;
      head.append(title); li.append(head);
      if (group.gone) { li.append(node('small', 'You are no longer in this group.')); foot.append(button('Remove', () => leave(group), 'friends-out')); }
      else {
        if (rest.length) head.append(eye(group.id, !group.off, group.title, () => { group.off = !group.off; keepGroups(); }));
        else li.append(node('small', 'Nobody else yet'));
        for (const m of rest) li.append(row(m, 'Not sharing now', ...(isOwner(group) && opened === group.id ? [twice('Remove', `out-${m.id}`, () => dismiss(group, m))] : [])));
        if (opened === group.id && live) li.append(invitation(group));
        li.append(shareRow(group));
        if (group.sharing && group.until === undefined) li.append(node('small', 'You share your position once somebody joins.'));
        foot.append(opened === group.id && live ? button('Done', () => { opened = null; draw(); }) : button(isOwner(group) ? 'Invite or remove' : 'Invite', () => invite(group)), quit('Leave'));
      }
    }
    li.append(foot);
    return li;
  }
  // The earlier links, until they end.
  function oldCards() {
    const cards = shares.map(share => {
      const li = node('li', undefined, 'friends-card'), el = node('div', undefined, 'friends-row'), text = node('div', undefined, 'friends-who'), title = node('b', share.label || 'Link');
      if (share.label) title.translate = false;
      text.append(title, node('small', share.until === null ? 'Until you stop' : `Until ${clock(share.until)}`)); el.append(text, button('Stop', () => stop(share), 'friends-out')); li.append(el);
      return li;
    });
    return [...cards, ...friends.map(friend => {
      const li = node('li', undefined, 'friends-card'), foot = node('div', undefined, 'friends-foot');
      foot.append(twice('Remove', `old-${friend.id}`, () => { friends = friends.filter(f => f !== friend); keepFriends(); drawMarkers(); follow(); draw(); }));
      li.append(row({ who: friend.id, name: friend.name, last: friend.last }, friend.none ? 'No longer sharing' : 'Not found yet'), foot);
      return li;
    })];
  }
  let drawn = '';
  function draw() {
    // (Remembered by name, for when they are gone.)
    for (const g of groups) if (g.pair && others(g)[0]) g.friend = others(g)[0].name;
    const n = shares.length + active().length, lost = n && !navigator.onLine;
    $('share-chip').hidden = !n;
    $('share-chip').dataset.state = lost || problem ? 'paused' : 'on';
    $('share-chip-text').textContent = lost ? 'Position not shared: offline' : problem ? 'Position not shared' : 'Sharing your position';
    if (!isOpen() || setup) return;
    const state = !n ? '' : lost ? 'No connection: your position is sent when it is back.' : problem || ([...shares, ...active()].some(s => failed.has(s.id)) ? 'Your position could not be sent: Terra tries again.' : '');
    $('friends-state').hidden = !state; $('friends-state').textContent = state;
    $('friends-all').hidden = !groups.some(g => others(g).some(m => m.last)) && !friends.some(f => f.last);
    $('friends-me').hidden = !groups.length;
    // Rebuilt only when something shows differently, and never under a finger
    // choosing from a menu.
    const list = $('friends-cards'), focused = list.contains(document.activeElement) ? document.activeElement : null;
    if (focused?.tagName === 'SELECT') return;
    const cards = [...groups.map(card), ...oldCards()], looks = getLocale() + cards.map(c => c.outerHTML + [...c.querySelectorAll('input')].map(i => i.checked)).join();
    if (looks === drawn) return;
    drawn = looks; list.replaceChildren(...cards);
    if (focused?.dataset.key) list.querySelector(`[data-key="${focused.dataset.key}"]`)?.focus({ preventScroll: true });
  }
  function tick() {
    const over = shares.filter(s => isOver(s)), ended = groups.filter(g => g.sharing && g.until && g.until <= Date.now());
    if (over.length || ended.length) {
      // (The relay has deleted them by itself.)
      shares = shares.filter(s => !over.includes(s)); keepShares();
      for (const g of ended) { g.sharing = g.posted = false; delete g.until; sent.delete(g.id); }
      keepGroups(); follow();
      notice('Sharing is over: friends no longer see your position.');
    }
    ending = ending.filter(s => !isOver(s));
    send(); if (ending.length) finish(); if (leaving.length) finishLeaving();
    refresh(); syncAll(); drawMarkers(); draw();
  }
  function wake() { if (scan && document.hidden) { endScan(); draw(); } follow(); if (!document.hidden) { tick(); refresh(true); syncAll(true); } }
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake); addEventListener('offline', draw);
  for (const id of ['share-chip', 'open-friends', 'here-live']) $(id).onclick = () => openSheet('friends-sheet');
  onLanguageChange(draw);

  return { add, invited, opened() { if (scan) endScan(); if (setup) endSetup(); opened = null; draw(); refresh(true); syncAll(true); }, attach(m) { map = m; drawMarkers(); }, start() { wake(); draw(); } };
}
