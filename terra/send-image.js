// A picture (a File) handed over: with the phone's share sheet, which can also
// save it, else as a download. To be called in a tap. Resolves to 'shared',
// 'downloaded' or 'cancelled'.
export async function sendImage(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; } catch (error) { if (error?.name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a'), href = URL.createObjectURL(file);
  a.href = href; a.download = file.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
  return 'downloaded';
}
