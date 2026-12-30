// A picture (a File) handed over: with the phone's share sheet, which can also
// save it, else as a download. To be called in a tap; if the phone finds that the
// tap was too long ago, again() waits for another (false: given up). Resolves to
// 'shared', 'downloaded' or 'cancelled', or never: iOS may not tell that its
// sheet was closed, so nothing should be blocked meanwhile.
export async function sendImage(file, { again = null } = {}) {
  if (navigator.canShare?.({ files: [file] })) {
    for (let ask = again; ; ask = null) {
      try { await navigator.share({ files: [file] }); return 'shared'; } catch (error) {
        if (error?.name === 'AbortError') return 'cancelled';
        if (error?.name !== 'NotAllowedError' || !ask) break;
        if (!await ask()) return 'cancelled';
      }
    }
  }
  const a = document.createElement('a'), href = URL.createObjectURL(file);
  a.href = href; a.download = file.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
  return 'downloaded';
}
