/** A tiny self-contained HTML page for the public unsubscribe and link pages. No scripts, no outside assets. */
import { siteName } from "@/lib/site"

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

export function publicPage(title: string, bodyHtml: string, status = 200): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f7f9;color:#1d2330;display:grid;place-items:center;min-height:100vh}
main{background:#fff;max-width:440px;margin:24px;padding:32px;border-radius:14px;box-shadow:0 1px 3px rgba(0,0,0,.08)}h1{font-size:20px;margin:0 0 8px}p{margin:0 0 16px;color:#4a5263}
button{font:inherit;background:#1d2330;color:#fff;border:0;border-radius:8px;padding:10px 18px;cursor:pointer}small{color:#8a91a0}</style></head>
<body><main><h1>${esc(title)}</h1>${bodyHtml}<small>${esc(siteName())}</small></main></body></html>`
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } })
}

export { esc as escapeHtml }
