// The Framing layer of the sky explorer (coelumui.js): the field of an eyepiece
// or a camera (framing.js) over the centre, and the saved equipment (equipment.js).
import { framingSettings, framingText, framingOutline, exitPupilText, framingExtent, framingField } from './framing.js';
import { storedEquipment, equipmentMarkup, withPiece, pieceNow, equipmentList, storeEquipment, nextPiece, switchable, suggestedName, inUse, typesFor } from './equipment.js';
import { horizonToJ2000, chartRadius, R } from './coelum.js';
import { skyRadius } from './coelumsky.js';

export function createFraming(ui) {
  const {
    $, layers, root,
  } = ui;
  // The field of an eyepiece or a camera (framing.js), over the centre
  let framing = framingSettings();
  try { framing = framingSettings(JSON.parse(localStorage.getItem('imks-coelum-framing') || '{}')); } catch { /* private mode */ }
  const frameSvg = $('.coelum-framing'), [frameShade, frameLine, frameTop] = frameSvg.querySelectorAll('path'), frameText = frameSvg.querySelector('text');
  // The user's telescopes, eyepieces and cameras (equipment.js), to switch
  // in the panel or, over the sky, with the bar's arrows
  let equipment = storedEquipment(), savingPiece = null, removingPieces = false, equipmentHTML = '';
  const equipmentBox = $('[data-equipment-list]'), framingBar = $('.coelum-framing-bar'), framingName = framingBar.querySelector('[data-equipment="open"] span');
  const showEquipment = () => {
    const html = equipmentMarkup(equipment, framing, { saving: savingPiece, removing: removingPieces });
    if (html === equipmentHTML) return;
    const old = equipmentBox.contains(document.activeElement) ? { ...document.activeElement.dataset } : null;
    equipmentBox.innerHTML = equipmentHTML = html;
    if (!old) return;
    const buttons = [...equipmentBox.querySelectorAll('button, input')];
    (buttons.find((b) => b.dataset.equipment === old.equipment && b.dataset.type === old.type && b.dataset.name === old.name) || buttons.find((b) => old.type && b.dataset.type === old.type) || buttons[0])?.focus({ preventScroll: true });
  };
  const usePiece = (p) => {
    chooseFraming(withPiece(p, framing)); ui.draw();
    // fields are compared at one scale, unless this one is lost in it
    const ratio = framingScale() / ui.currentView().scale;
    if (layers[ui.mode].framing && !ui.moons && (ratio > 4 || ratio < 0.6)) zoomToFrame();
  };
  const savePiece = () => {
    const p = savingPiece && pieceNow(framing, savingPiece.type, savingPiece.name);
    if (!p) { equipmentBox.querySelector('[data-equipment-name]')?.focus(); return; }
    equipment = equipmentList([...equipment, p]);
    if (!storeEquipment(equipment)) ui.say('The list could not be saved on this device.');
    savingPiece = null; showEquipment(); ui.draw();
  };
  const equipmentClick = (button) => {
    const action = button.dataset.equipment, chosen = equipment.find((p) => p.type === button.dataset.type && p.name === button.dataset.name);
    if (action === 'previous' || action === 'next') { const p = nextPiece(switchable(equipment, framing), framing, action === 'next' ? 1 : -1); if (p) usePiece(p); }
    else if (action === 'open') ui.openLayerTopic('framing', button);
    else if (action === 'use') { if (chosen) usePiece(chosen); }
    else if (action === 'add') {
      savingPiece = { type: button.dataset.type, name: suggestedName(framing, button.dataset.type, equipment) }; showEquipment();
      const input = equipmentBox.querySelector('[data-equipment-name]'); input.focus(); input.select();
    } else if (action === 'save') savePiece();
    else if (action === 'cancel') { savingPiece = null; showEquipment(); }
    else if (action === 'edit') { removingPieces = !removingPieces; savingPiece = null; showEquipment(); }
    else if (action === 'remove') {
      equipment = equipment.filter((p) => p !== chosen); storeEquipment(equipment);
      if (!equipment.length) removingPieces = false;
      showEquipment(); ui.draw();
    }
  };
  root.addEventListener('input', (ev) => { if (savingPiece && ev.target.matches('[data-equipment-name]')) savingPiece.name = ev.target.value; });
  root.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('[data-equipment-name]')) { ev.preventDefault(); savePiece(); } });
  const drawFraming = (rotation, scale) => {
    const on = layers[ui.mode].framing && !ui.moons, pieces = on ? switchable(equipment, framing) : [];
    frameSvg.toggleAttribute('hidden', !on);
    framingBar.hidden = !pieces.length;
    if (pieces.length) { const name = pieces.find((p) => inUse(p, framing))?.name || framingText(framing); if (framingName.textContent !== name) framingName.textContent = name; }
    if (!on) return;
    const pole = framing.up === 'zenith' ? [0, 0, 1] : horizonToJ2000(ui.frame).slice(6);
    const o = framingOutline(framing, rotation, pole, ui.mode === 'sky' ? skyRadius(ui.size, ui.height, scale) : chartRadius(ui.size, ui.height, scale), ui.mode === 'sky');
    const x = ui.size / 2, y = ui.height / 2, at = ([a, b]) => `${(x + a).toFixed(2)} ${(y + b).toFixed(2)}`;
    const line = o.round ? `M${x - o.r} ${y}a${o.r} ${o.r} 0 1 0 ${2 * o.r} 0a${o.r} ${o.r} 0 1 0 ${-2 * o.r} 0Z` : `M${o.points.map(at).join('L')}Z`;
    frameSvg.setAttribute('viewBox', `0 0 ${ui.size} ${ui.height}`);
    frameLine.setAttribute('d', line);
    // a tick at the middle of the top side
    frameTop.setAttribute('d', o.round ? '' : `M${at(o.top)}L${at(o.mark)}`);
    frameShade.setAttribute('d', `M0 0H${ui.size}V${ui.height}H0Z${line}`);
    const reach = o.round ? o.r : Math.max(...o.points.map((p) => p[1]));
    const text = framingText(framing), top = root.classList.contains('coelum-immersive') ? 150 : 24;
    const bottom = ui.height - (root.classList.contains('coelum-immersive') ? (parseFloat(root.style.getPropertyValue('--coelum-controls-height')) || 130) + 20 : 14);
    frameText.setAttribute('x', x); frameText.setAttribute('y', Math.max(top, Math.min(bottom, y + reach + 18)));
    if (frameText.textContent !== text) frameText.textContent = text;
    frameSvg.dataset.reach = reach.toFixed(2);
  };
  const framingControlsNow = () => {
    for (const el of root.querySelectorAll('[data-framing]')) if (el !== document.activeElement || el.tagName === 'SELECT') el.value = el.dataset.framing === 'aperture' && !framing.aperture ? '' : String(framing[el.dataset.framing]);
    for (const el of root.querySelectorAll('[data-framing-kind]')) el.hidden = el.dataset.framingKind !== framing.kind;
    $('[data-framing-custom]').hidden = framing.sensor !== 'custom';
    $('[data-framing-result]').textContent = framingText(framing);
    const pupil = exitPupilText(framing);
    $('[data-framing-pupil]').textContent = pupil; $('[data-framing-pupil]').hidden = !pupil;
    if (savingPiece && !typesFor(framing.kind).includes(savingPiece.type)) savingPiece = null;
    showEquipment();
  };
  const chooseFraming = (changes, base = framing) => {
    framing = framingSettings(changes, base);
    try { localStorage.setItem('imks-coelum-framing', JSON.stringify(framing)); } catch { /* private mode */ }
    framingControlsNow();
  };
  framingControlsNow();
  // The frame, with some sky around it, fills the view
  const framingScale = () => {
    const wide = Math.min(170, framingExtent(framingField(framing)) * 1.5), [lo, hi] = ui.scaleLimits(), span = Math.min(ui.size, ui.height);
    const scale = ui.mode === 'sky' ? span / (2 * skyRadius(ui.size, ui.height, 1) * Math.tan(wide * R / 4)) : span / (chartRadius(ui.size, ui.height, 1) * wide / 90);
    return Math.max(lo, Math.min(hi, scale));
  };
  const zoomToFrame = () => { ui.stopFlight(); ui.zoom(framingScale() / ui.currentView().scale); };
  root.addEventListener('input', (ev) => {
    const key = ev.target.dataset.framing;
    if (!key || ev.target.tagName !== 'INPUT' || !ev.target.validity.valid || (ev.target.value === '' && key !== 'aperture')) return;
    chooseFraming({ [key]: Number(ev.target.value) }); ui.draw();
  });
  return {
    equipmentClick, drawFraming, chooseFraming, framingScale, zoomToFrame,
    get framing() { return framing; },
    get equipment() { return equipment; },
  };
}
