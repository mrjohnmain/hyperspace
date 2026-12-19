/**
 * Deterministic trail/form pages for the built-app browser tests. These are invented fixture sites,
 * not retailers, and are reached through the ordinary fixture server plus HyperSpace's proxy.
 * Forms use ordinary GET/POST HTML; hidden token values change between responses to prove they are not history identity.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

let run = 0;
const token = () => `csrf-${++run}`;
const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const page = (title: string, body: string, nav?: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} | History fixture</title></head><body><header><nav aria-label="Main navigation">${nav ?? '<a href="/hist/A">A page</a><a href="/hist/B">B page</a><a href="/hist/C">C page</a><a href="/hist/U">Unrelated form page</a><a href="/hist/add-source">Add page</a><a href="/hist/redirect-A">Redirect A</a><a href="/hist/landing">Landing</a><a href="/hist/ajax-page-source">Ajax page</a>'}</nav></header>${body}<footer><p>History fixture, a stand-in site for HyperSpace trail tests.</p></footer></body></html>`;

const A = () => page('History A', '<main><h1>History A</h1><p>Alpha page with enough words to be a room. It links to B, C, the search page and the add page.</p><p><a href="/hist/B">Go to B</a> <a href="/hist/A">A again</a></p></main>');
const resultsReturn = (url?: URL): string => { const back = url?.searchParams.get('return') ?? ''; return back.startsWith('https://www.bing.com/search?') ? back : ''; };
const B = (url?: URL) => { const safe = resultsReturn(url); return page('History B', '<main><h1>History B</h1><p>Beta page with enough words to be a room. Going from B to A and then onward must cut the trail at A.</p><p><a href="/hist/A">Back to A</a> <a href="/hist/C">Continue to C</a> <a href="/hist/redirect-A">Redirect to A</a></p></main>', safe ? `<a href="/hist/C?return=${encodeURIComponent(safe)}">Continue to C</a>` : undefined); };
const C = (url?: URL) => { const safe = resultsReturn(url); return page('History C', '<main><h1>History C</h1><p>Gamma page with enough words to be a room. It can lead back to A or B, and to the duplicate landing page.</p><p><a href="/hist/A">A again</a> <a href="/hist/B">B again</a> <a href="/hist/landing">Landing</a></p></main>', safe ? `<h2>History searches</h2><ul><li><a href="${esc(safe)}">Results again</a></li></ul><h2>Pages</h2><ul><li><a href="/hist/A">A page</a></li></ul>` : undefined); };
const landing = () => page('Landing', '<main><h1>Landing</h1><p>A page first reached from C and later as a form landing page. Reaching it again is a duplicate arrival, not a repeated form.</p></main>');

const searchForm = (value: string, t: string) => `<form id="history-search" action="/hist/search-results" method="get" role="search" aria-label="History search"><label for="history-q">Search history</label><input id="history-q" name="q" type="search" value="${esc(value)}"><input type="hidden" name="csrf" value="${esc(t)}"><button type="submit" name="via" value="button">Search history</button><button type="submit" name="via" value="other">Search other</button></form>`;
const P = () => page('Search page', `<main><h1>Search page</h1><p>Use the form, then use the same form from each results page.</p>${searchForm('', token())}</main>`);
const P2 = () => page('Two search forms', `<main><h1>Two search forms</h1><p>The same GET and a distinct POST to the same landing page, for control not collapsing.</p>${searchForm('', token())}<form id="history-distinct" action="/hist/search-results" method="post" aria-label="Distinct post search"><label for="history-distinct-q">Post search</label><input id="history-distinct-q" name="q" type="search"><button type="submit">Post search</button></form></main>`);
const searchResults = (q: string, r: number, title?: string) => page(title ?? `Results for ${q || 'everything'}`, `<main><h1>${q ? `Results for ${esc(q)}` : 'Results for everything'}</h1><p>Run ${r}. Query ${esc(q || 'everything')}. Different content and title, same authored form.</p>${searchForm(q, token())}<p><a href="/hist/B">Go to B</a> <a href="/hist/landing">Go to landing</a></p></main>`);

const addForm = (q: string, t: string) => `<form id="history-add" action="/hist/add" method="post" aria-label="Add history item"><input type="hidden" name="csrf" value="${esc(t)}"><label for="history-qty">Quantity</label><input id="history-qty" name="qty" type="number" min="1" value="${esc(q)}" required><button type="submit" name="via" value="add">Add history item</button><button type="submit" name="via" value="express">Express add</button></form>`;
const addSource = () => page('Add page', `<main><h1>Add page</h1><p>Add the history item. The result page carries the same authored form for a second consecutive use.</p>${addForm('1', token())}<form id="other-add" action="/hist/other-add" method="post" aria-label="Other add"><label for="other-qty">Other quantity</label><input id="other-qty" name="qty" type="number" value="1"><button type="submit">Other add</button></form></main>`);
const addResult = (qty: string, r: number, title = `Added history item ${r}`) => page(title, `<main><h1>${esc(title)}</h1><p>Run ${r}. Added ${esc(qty)}. Landing URL and token differ on every use.</p>${addForm(qty, token())}<p><a href="/hist/landing">Go to landing</a> <a href="/hist/B">Go to B</a></p></main>`);
const otherAddResult = (r: number) => page(`Other add ${r}`, `<main><h1>Other add ${r}</h1><p>A different logical POST form result.</p>${addForm('1', token())}</main>`);

const U = () => page('Unrelated page with same form', `<main><h1>Unrelated page with same form</h1><p>This page is not a result of the Search form and is reached by an ordinary link. Using the form from here cannot collapse the earlier results tip.</p>${searchForm('', token())}</main>`);
const longA = () => page('Long history', `<main><h1>Long history</h1><p>Leave this page from a later room, then reach it again through a form landing page. It must open at room zero afresh, not the stored room.</p>${searchForm('', token())}${Array.from({ length: 70 }, (_, i) => `<h2>Chapter ${i + 1}</h2><p>History fixture paragraph ${i + 1}. These words are deliberately repeated so the building has several rooms and the trail entry can be left in a room after the first.</p>`).join('')}</main>`);
const ajaxPageForm = (value: string) => `<form id="history-ajax-page" action="/hist/ajax-page" method="get" aria-label="Ajax replace page" onsubmit="event.preventDefault(); fetch('/hist/ajax-page?q=' + encodeURIComponent(this.elements.q.value)); return false;"><label for="ajax-q">Ajax query</label><input id="ajax-q" name="q" type="search" value="${esc(value)}"><button type="submit">Replace page</button></form>`;
const ajaxPageSource = () => page('Ajax page source', `<main><h1>Ajax page source</h1><p>The form's handler prevents the browser navigation and fetches a whole page; HyperSpace should replace this entry without inventing one.</p>${ajaxPageForm('')}</main>`);
const ajaxPageResult = (q: string, r: number) => page(`Ajax replaced ${r}`, `<main><h1>Ajax replaced ${r}</h1><p>Query ${esc(q)}. Replacement page ${r}.</p>${ajaxPageForm(q)}</main>`);
const redirect = (location: string) => (_req: IncomingMessage, res: ServerResponse) => { res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' }); res.end(); };
const send = (res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}) => { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers }).end(body); };
const readBody = (req: IncomingMessage) => new Promise<string>((resolve, reject) => { const chunks: Buffer[] = []; req.on('data', (c: Buffer) => chunks.push(c)); req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); req.on('error', reject); });

/** Returns true when this is a history fixture request. Stateless across navigation except a benign run counter for titles/tokens/landings. */
export async function handleHistory(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const path = url.pathname;
  if (!path.startsWith('/hist/')) return false;
  if (req.method === 'GET') {
    if (path === '/hist/A') { send(res, 200, A()); return true; }
    if (path === '/hist/B') { send(res, 200, B(url)); return true; }
    if (path === '/hist/C') { send(res, 200, C(url)); return true; }
    if (path === '/hist/landing') { send(res, 200, landing()); return true; }
    if (path === '/hist/redirect-A') { redirect('/hist/A#fragment')(req, res); return true; }
    if (path === '/hist/redirect-landing') { redirect(`/hist/landing?rid=${++run}#fragment`)(req, res); return true; }
    if (path === '/hist/P') { send(res, 200, P()); return true; }
    if (path === '/hist/P2') { send(res, 200, P2()); return true; }
    if (path === '/hist/search-results') { const r = ++run; const q = url.searchParams.get('q') ?? ''; if (q === 'toLong') { redirect('/hist/long-A#fragment')(req, res); return true; } if (q === 'redirect') { redirect(`/hist/search-results?q=final&rid=${r}`)(req, res); return true; } if (q === 'problem') { send(res, 500, page('Problem results', '<main><h1>Problem results</h1><p>This answer is an error page, but it is still a successful arrival for the trail.</p></main>')); return true; } if (q === 'no-content') { send(res, 200, '<!doctype html><title>No content | History fixture</title>'); return true; } if (q === 'unchanged') { send(res, 200, searchResults('constant', 0, 'Constant results')); return true; } send(res, 200, searchResults(q, r)); return true; }
    if (path === '/hist/long-A') { send(res, 200, longA()); return true; }
    if (path === '/hist/U') { send(res, 200, U()); return true; }
    if (path === '/hist/ajax-page-source') { send(res, 200, ajaxPageSource()); return true; }
    if (path === '/hist/ajax-page') { if (url.searchParams.get('q') === 'A') { redirect('/hist/A#fragment')(req, res); return true; } send(res, 200, ajaxPageResult(url.searchParams.get('q') ?? '', ++run)); return true; }
    if (path === '/hist/add-source') { send(res, 200, addSource()); return true; }
    if (path === '/hist/add-result') { const qty = url.searchParams.get('qty') ?? '1'; const r = Number(url.searchParams.get('rid') ?? '0') || ++run; send(res, 200, addResult(qty, r)); return true; }
    if (path === '/hist/other-result') { send(res, 200, otherAddResult(++run)); return true; }
  }
  if (req.method === 'POST') {
    const body = new URLSearchParams(await readBody(req));
    if (path === '/hist/search-results') { const r = ++run; const q = body.get('q') ?? ''; redirect(`/hist/search-results?q=${encodeURIComponent(q)}&rid=${r}`)(req, res); return true; }
    if (path === '/hist/add') { const r = ++run; const qty = body.get('qty') ?? '1'; if (qty === '999') { redirect('/hist/landing#fragment')(req, res); return true; } if (qty === '998') { send(res, 500, addResult(qty, r, 'Problem basket')); return true; } redirect(`/hist/add-result?qty=${encodeURIComponent(qty)}&rid=${r}`)(req, res); return true; }
    if (path === '/hist/other-add') { const r = ++run; redirect(`/hist/other-result?rid=${r}`)(req, res); return true; }
  }
  send(res, 404, page('Not found', '<main><h1>History fixture 404</h1><p>There is nothing here.</p></main>'));
  return true;
}
