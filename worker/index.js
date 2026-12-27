// Tally recipe helper (Cloudflare Worker).
// GET /?url=<recipe page> -> {title, site, url, servings, yieldText, ingredients, nutrition}
// It only ever returns the recipe data a page publishes for search engines, never the page itself.

const ALLOWED_ORIGINS = ['https://the-games-guy.github.io'];
const MAX_BYTES = 5_000_000;
const TIMEOUT_MS = 12_000;

export default {
  async fetch(req) {
    const origin = req.headers.get('Origin');
    const cors = { 'Vary': 'Origin', 'X-Content-Type-Options': 'nosniff' };
    if (ALLOWED_ORIGINS.includes(origin)) cors['Access-Control-Allow-Origin'] = origin;
    const reply = (status, body) => Response.json(body, {
      status, headers: { ...cors, 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store' }
    });

    if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: 'forbidden' });
    if (req.method !== 'GET') return reply(405, { error: 'method' });
    const target = checkUrl(new URL(req.url).searchParams.get('url'));
    if (!target) return reply(400, { error: 'bad_url' });

    try {
      const res = await fetch(target, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TallyRecipeImport/1.0)', 'Accept': 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (!res.ok) return reply(502, { error: 'site_refused', status: res.status });
      if (!/html/i.test(res.headers.get('Content-Type') || '')) return reply(422, { error: 'no_recipe' });
      const recipe = extractRecipe(await readCapped(res), res.url || target);
      return recipe ? reply(200, recipe) : reply(422, { error: 'no_recipe' });
    } catch (e) {
      return reply(504, { error: e.name === 'TimeoutError' ? 'timeout' : 'unreachable' });
    }
  }
};

// Public http(s) web addresses only: no logins, ports or bare IP addresses.
export function checkUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return null;
  if (!/\.[a-z][a-z0-9-]*$/i.test(u.hostname)) return null;
  if (/\.(local|internal|localhost)$/i.test(u.hostname)) return null;
  return u.href;
}

async function readCapped(res) {
  const reader = res.body.getReader(), dec = new TextDecoder();
  let out = '', size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    out += dec.decode(value, { stream: true });
    if (size > MAX_BYTES) { await reader.cancel(); break; }
  }
  return out;
}

export function extractRecipe(html, url) {
  for (const [, block] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    // Some sites leave raw line breaks inside strings, which is invalid JSON.
    try { data = JSON.parse(block.replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; }
    const r = findRecipe(data, 0);
    if (r) return tidy(r, url);
  }
  return null;
}

function findRecipe(node, depth) {
  if (!node || typeof node !== 'object' || depth > 6) return null;
  if (!Array.isArray(node) && [].concat(node['@type'] || []).includes('Recipe')) return node;
  for (const v of Object.values(node)) { const r = findRecipe(v, depth + 1); if (r) return r; }
  return null;
}

function tidy(r, url) {
  const n = [].concat(r.nutrition || {})[0] || {};
  const yields = [].concat(r.recipeYield ?? []).map(String);
  const ingredients = [].concat(r.recipeIngredient || r.ingredients || []).map(text).map(tidyIngredient).filter(Boolean).slice(0, 80);
  return {
    title: text([].concat(r.name || 'Recipe')[0]).slice(0, 150),
    site: new URL(url).hostname.replace(/^www\./, ''),
    url,
    servings: yields.map(num).find(x => x > 0) ?? null,
    yieldText: text(yields[yields.length - 1] || ''),
    ingredients,
    nutrition: { kcal: energy(n.calories), p: num(n.proteinContent), c: num(n.carbohydrateContent), f: num(n.fatContent) }
  };
}

// Recipe plugins often produce "onion (, chopped)" and "((Note 1))".
function tidyIngredient(s) {
  return s.replace(/\(\s*,\s*/g, '(').replace(/\(\(([^()]*)\)\)/g, '($1)').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim();
}
function num(v) {
  if (v == null) return null;
  const m = String(v).replace(/(\d),(?=\d{3}\b)/g, '$1').replace(',', '.').match(/\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}
function energy(v) {
  const s = String(v ?? ''), kcal = s.match(/([\d.,]+)\s*k?cal/i);
  if (kcal) return num(kcal[1]);
  const n = num(s);
  return n != null && /kj|kilojoule/i.test(s) ? Math.round(n / 4.184) : n;
}
function text(s) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', deg: '°', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', eacute: 'é' };
  const dec = x => x.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
    if (e[0] !== '#') return named[e] ?? m;
    const cp = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
  });
  return dec(dec(String(s ?? ''))).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}
