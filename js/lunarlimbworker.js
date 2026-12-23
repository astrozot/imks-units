// The limb-corrected contacts away from the page (requestLimbContacts in
// lunarlimbtiles.js), which reads the tiles.
import { limbContacts } from './lunarlimbtiles.js';

const waiting = new Map();
const read = (id) => new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); self.postMessage({ read: id }); });
self.onmessage = async ({ data }) => {
  if (data.tile) {
    const p = waiting.get(data.tile);
    waiting.delete(data.tile);
    if (data.bytes) p?.resolve(data.bytes); else p?.reject(new Error(data.error));
    return;
  }
  await limbContacts(data.job, (report) => self.postMessage({ report }), { read });
  self.postMessage({ done: true });
};
