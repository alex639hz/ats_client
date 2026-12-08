// Export a report as ONE self-contained HTML file: data, JS and CSS inline, no external URLs.
// The markup is the same React views rendered to static HTML; a small inline script adds
// table sorting and a details dialog for any document row.

import type { ReportData } from '../../ev/types'
import ExportReport from './ExportReport'

// Table sorting (by the cells' data-v) and the document dialog. Plain JS, inlined.
const INLINE_SCRIPT = `
(function () {
  var data = JSON.parse(document.getElementById('ev-data').textContent);
  var byId = {};
  data.rows.forEach(function (r) { byId[r._id] = r; });
  document.querySelectorAll('th.ev-sortable').forEach(function (th) {
    th.style.cursor = 'pointer';
    th.addEventListener('click', function () {
      var table = th.closest('table'), body = table.tBodies[0];
      var idx = Array.prototype.indexOf.call(th.parentNode.children, th);
      var dir = th.getAttribute('data-dir') === 'asc' ? -1 : 1;
      th.parentNode.querySelectorAll('th').forEach(function (h) { h.removeAttribute('data-dir'); });
      th.setAttribute('data-dir', dir === 1 ? 'asc' : 'desc');
      var rows = Array.prototype.slice.call(body.rows);
      rows.sort(function (a, b) {
        var x = a.cells[idx].getAttribute('data-v') || '', y = b.cells[idx].getAttribute('data-v') || '';
        var nx = parseFloat(x), ny = parseFloat(y);
        var d = (!isNaN(nx) && !isNaN(ny) && String(nx) === x && String(ny) === y) ? nx - ny : x.localeCompare(y, 'en', { numeric: true });
        return d * dir;
      });
      rows.forEach(function (r) { body.appendChild(r); });
    });
  });
  var dlg = document.getElementById('ev-dialog');
  document.addEventListener('click', function (e) {
    var tr = e.target.closest && e.target.closest('tr[data-id]');
    if (!tr || !byId[tr.getAttribute('data-id')]) return;
    var r = byId[tr.getAttribute('data-id')];
    document.getElementById('ev-dialog-title').textContent = (r.spec_name || '') + ' · port ' + r.port + ' lane ' + r.lane + ' · ' + r.verification.verdict;
    document.getElementById('ev-dialog-body').textContent = JSON.stringify(r, null, 2);
    if (dlg.showModal) dlg.showModal();
  });
})();
`

function collectCss(): string {
  const parts: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      parts.push(Array.from(sheet.cssRules, (r) => r.cssText).join('\n'))
    } catch {
      // Cross-origin sheet: skip (the app has none).
    }
  }
  return parts.join('\n')
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)

export async function buildExportHtml(report: ReportData): Promise<string> {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const body = renderToStaticMarkup(<ExportReport report={report} />)
  // JSON inside <script>: escape "<" so the data can never close the tag.
  const json = JSON.stringify(report).replace(/</g, '\\u003c')
  const title = `EV report ${report.query.project} ${report.query.phase} ${report.generated_at.slice(0, 10)}`.trim()
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${collectCss()}
body { background: var(--bg); }
.ev-export { max-width: 1280px; margin: 0 auto; padding: 24px 16px 48px; }
</style>
</head>
<body>
${body}
<script type="application/json" id="ev-data">${json}</script>
<script>${INLINE_SCRIPT}</script>
</body>
</html>
`
}

export function exportFileName(report: ReportData): string {
  const slug = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-|-$/g, '')
  return ['ev-report', slug(report.query.project), slug(report.query.phase), report.generated_at.slice(0, 19).replace(/[:T]/g, '-')]
    .filter(Boolean)
    .join('_') + '.html'
}

export function downloadText(name: string, text: string, type = 'text/html') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
