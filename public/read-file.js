// Browser-only document intake. Both PDF.js modules ship with this site.
(function (root) {
  'use strict';

  const base = root.document?.currentScript?.src || root.location?.href;
  const maxPages = 10;
  const maxChars = 100000;
  const maxBytes = 5000000;

  class InputError extends Error {}

  function validateText(text) {
    const value = text
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .trim();
    if (!value)
      throw new InputError(
        'This file contains no readable text. Paste the text or choose a text-based PDF or TXT file.',
      );
    if (value.length > maxChars) throw new InputError('Use a shorter file with at most 100,000 characters.');
    if (/[\x00-\x08\x0b\x0e-\x1f]/.test(value))
      throw new InputError('The file contains unsupported characters. Try a UTF-8 TXT file.');
    return value;
  }

  // PDF producers often emit entire columns before moving on to the next
  // column. Reassemble rows top to bottom, then sort fragments left to right.
  function readRows(page, items) {
    const view = page.getViewport({ scale: 1 });
    const fragments = [];
    for (const item of items) {
      if (!item.str || !item.str.trim()) continue;
      const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5]);
      fragments.push({ x, y, width: item.width, height: item.height || 10, str: item.str });
    }
    fragments.sort((a, b) => a.y - b.y || a.x - b.x);
    const rows = [];
    for (const frag of fragments) {
      const row = rows[rows.length - 1];
      const tolerance = Math.min(3, Math.max(1, frag.height * 0.24));
      if (!row || frag.y - row.y > tolerance) {
        rows.push({ y: frag.y, items: [frag] });
      } else {
        row.items.push(frag);
      }
    }
    return rows
      .map((row) => {
        let text = '';
        let edge = -Infinity;
        for (const frag of row.items.sort((a, b) => a.x - b.x)) {
          if (text && frag.x - edge > Math.max(0.5, frag.height * 0.09)) text += ' ';
          text += frag.str;
          edge = frag.x + frag.width;
        }
        return text.replace(/\s+/g, ' ').trim();
      })
      .join('\n');
  }

  async function readPDF(bytes) {
    let pdfjs;
    try {
      pdfjs = await import('./vendor/pdf.min.mjs');
    } catch {
      throw new InputError(
        'The PDF reader could not load. Try a current browser, paste text or use a TXT file.',
      );
    }
    pdfjs.GlobalWorkerOptions.workerSrc = base
      ? new URL('./vendor/pdf.worker.min.mjs', base).href
      : './pdf.worker.min.mjs';
    let task;
    try {
      task = pdfjs.getDocument({
        data: bytes,
        useWorkerFetch: false,
        useWasm: false,
        enableXfa: false,
        useSystemFonts: true,
        disableFontFace: true,
        verbosity: 0,
      });
      const pdf = await task.promise;
      if (pdf.numPages > maxPages) throw new InputError('Choose a PDF with 10 pages or fewer.');
      const pages = [];
      let count = 0;
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const { items } = await page.getTextContent();
        count += items.reduce((sum, item) => sum + (item.str?.length || 0), 0);
        if (count > maxChars || items.length > maxChars)
          throw new InputError('Use a shorter PDF with at most 100,000 characters.');
        const text = readRows(page, items);
        if (!text)
          throw new InputError(
            'Page ' +
              i +
              ' has no selectable text. Scanned and blank pages cannot be read. Paste text or use a text-based PDF.',
          );
        pages.push(text);
        page.cleanup();
      }
      return validateText(pages.join('\n\n'));
    } catch (error) {
      if (error instanceof InputError) throw error;
      if (error?.name === 'PasswordException')
        throw new InputError('Choose an unprotected PDF or paste the text.');
      throw new InputError('Could not read this PDF. Check the file or paste its text.');
    } finally {
      if (task) await task.destroy().catch(() => {});
    }
  }

  async function read(file) {
    if (!file || !/\.(pdf|txt)$/i.test(file.name))
      throw new InputError('Choose a text-based PDF or a TXT file.');
    if (!file.size) throw new InputError('This file is empty. Choose another file.');
    if (file.size > maxBytes) throw new InputError('Choose a file no larger than 5 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (/\.pdf$/i.test(file.name)) return readPDF(bytes);
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new InputError('Choose a UTF-8 TXT file, or paste the text.');
    }
    return validateText(text);
  }

  root.ShortfallFiles = Object.freeze({ read });
})(globalThis);
