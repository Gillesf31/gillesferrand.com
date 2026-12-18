'use strict';

// Share the very same font bytes, even when the HTML is opened locally.
const fontsReady = Promise.all(resumeFonts.map(async ({ family, weight, data }) => {
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  const face = new FontFace(family, bytes, { weight });
  document.fonts.add(face);
  await face.load();
}));

function registerFonts(pdf) {
  for (const { family, weight, data } of resumeFonts) {
    const name = family + '-' + weight;
    pdf.addFileToVFS(name + '.ttf', data);
    pdf.addFont(name + '.ttf', name, 'normal');
  }
}

// DOM ranges preserve the browser's line breaks without turning text into a screenshot.
function* lines(node) {
  const range = document.createRange();
  let start, end, top;
  for (const character of node.data.matchAll(/\S/gu)) {
    range.setStart(node, character.index);
    range.setEnd(node, character.index + character[0].length);
    const y = range.getBoundingClientRect().top;
    if (start !== undefined && y !== top) {
      range.setStart(node, start);
      range.setEnd(node, end);
      yield [node.data.slice(start, end), range.getBoundingClientRect()];
      start = undefined;
    }
    start ??= character.index;
    end = character.index + character[0].length;
    top = y;
  }
  if (start !== undefined) {
    range.setStart(node, start);
    range.setEnd(node, end);
    yield [node.data.slice(start, end), range.getBoundingClientRect()];
  }
}

const margin = 32;

function drawPage(pdf, blocks, scale) {
  const first = blocks[0].getBoundingClientRect();
  const x = left => (612 - first.width * scale) / 2 + (left - first.left) * scale;
  const y = top => margin + (top - first.top) * scale;

  function drawText(node) {
    const el = node.parentElement;
    const style = getComputedStyle(el);
    const link = el.closest('a');
    const size = parseFloat(style.fontSize);
    const family = style.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    const color = link || el.closest('h2') || style.color.startsWith('oklch')
      ? '#873f30' : style.color === 'rgb(107, 99, 96)' ? '#6b6360' : '#2a2523';
    pdf.setFont(family + '-' + style.fontWeight, 'normal');
    pdf.setFontSize(size * scale);
    pdf.setTextColor(color);
    for (const [raw, box] of lines(node)) {
      if (!box.width) continue;
      const text = (style.textTransform === 'uppercase' ? raw.toUpperCase() : raw).replace(/\s+/gu, ' ');
      const left = x(box.left);
      const baseline = y(box.top + box.height / 2 + size * 0.34);
      const width = box.width * scale;
      const spacing = (parseFloat(style.letterSpacing) || 0) * scale;
      const natural = pdf.getTextWidth(text) + spacing * (text.length - 1);
      pdf.text(text, left, baseline, { charSpace: spacing, horizontalScale: width / natural });
      if (link) {
        pdf.setDrawColor(color).setLineWidth(0.55).line(left, baseline + 1.6, left + width, baseline + 1.6);
        pdf.link(left, y(box.top), width, box.height * scale, { url: link.href });
      }
    }
  }

  for (const block of blocks) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) drawText(walker.currentNode);
    for (const item of block.querySelectorAll('li')) {
      const rect = item.getBoundingClientRect();
      pdf.setFillColor('#2a2523').circle(x(rect.left - 10), y(rect.top + parseFloat(getComputedStyle(item).lineHeight) / 2), 1.2, 'F');
    }
    if (block.matches('header,h2')) {
      const box = block.getBoundingClientRect();
      const header = block.matches('header');
      pdf.setDrawColor(header ? '#2a2523' : '#ddd6d2').setLineWidth(header ? 1.4 : 0.7);
      pdf.line(x(box.left), y(box.bottom), x(box.right), y(box.bottom));
    }
  }
}

function downloadResume(button) {
  const layout = document.querySelector('main.resume').cloneNode(true);
  layout.querySelector('.actions').remove();
  layout.classList.add('pdf-layout');
  layout.setAttribute('aria-hidden', 'true');
  document.body.append(layout);
  try {
    const pdf = new window.jspdf.jsPDF({ unit: 'pt', format: 'letter', compress: true, putOnlyUsedFonts: true });
    registerFonts(pdf);
    pdf.setProperties({ title: document.title, author: 'Gilles Ferrand' });
    const pages = [[]];
    for (const block of layout.children) {
      if (block.classList.contains('page-start')) pages.push([]);
      pages.at(-1).push(block);
    }
    // Use one scale for the entire document, based on the tallest page.
    const height = Math.max(...pages.map(blocks =>
      blocks.at(-1).getBoundingClientRect().bottom - blocks[0].getBoundingClientRect().top
    ));
    const scale = Math.min((612 - 2 * margin) / layout.offsetWidth, (792 - 2 * margin) / height);
    pages.forEach((blocks, i) => {
      if (i) pdf.addPage();
      drawPage(pdf, blocks, scale);
    });
    pdf.save(button.dataset.filename);
  } finally {
    layout.remove();
  }
}

const download = document.querySelector('.download');
download.addEventListener('click', async () => {
  download.disabled = true;
  try {
    await fontsReady;
    downloadResume(download);
  } catch (error) {
    console.error(error);
    window.print();
  } finally {
    download.disabled = false;
  }
});
