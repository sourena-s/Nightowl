/*
 * Text or a link shared to Tesseract with no DOI or PubMed ID: the words are looked up as written (in quotes), in
 * titles first, then in titles and abstracts; a link's page title is looked up the same way.
 * Run: node web-tests/share-search.test.js   (needs Playwright)
 */
'use strict';
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function work(id, title, doi) {
  return { id: 'https://openalex.org/' + id, doi: 'https://doi.org/' + doi, display_name: title, title: title, type: 'article', publication_year: 2025,
    authorships: [{ author: { display_name: 'Bubo Strix' }, author_position: 'first' }], primary_location: { source: { display_name: 'Neuron' } } };
}

(async () => {
  const http = {
    // the title search finds nothing for the line from an abstract; the title-and-abstract search finds it
    'filter=title.search:%22rods%20in%20the%20owl': { status: 200, body: JSON.stringify({ results: [] }) },
    'filter=title_and_abstract.search:%22rods%20in%20the%20owl': { status: 200, body: JSON.stringify({ results: [work('W1', 'Owl vision at night', '10.4444/owl')] }) },
    'filter=title.search:%22Sleep%20spindles%20and%20memory': { status: 200, body: JSON.stringify({ results: [work('W2', 'Sleep spindles and memory in adults', '10.4444/sp')] }) },
    'journal.example.org/nodoi': { status: 200, body: '<html><head><meta name="citation_title" content="Sleep spindles and memory in adults"><title>X</title></head><body></body></html>' }
  };
  const app = await openApp({ stayHome: true, http });
  const page = app.page;
  const asked = () => page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'httpGet').map((c) => c[2]).join('\n'));

  await page.evaluate(() => window.Android.__push({ type: 'text', name: '', subject: '', text: 'rods in the owl retina keep working in dim light' }));
  await page.waitForSelector('.pick', { timeout: 6000 });
  const urls = await asked();
  ok(/title\.search:%22rods/.test(urls) && /title_and_abstract\.search:%22rods/.test(urls), 'the words in quotes: titles, then titles and abstracts');
  ok(/Title or abstract matches/.test(await page.textContent('.view:not(.is-hidden) .online-status')), 'says what matched');
  ok(/Owl vision at night/.test(await page.textContent('.view:not(.is-hidden)')), 'the paper found, to tick');
  await page.locator('.view:not(.is-hidden) .footer-bar .btn').click(); await wait(400);
  ok(await page.evaluate(() => TESS.store.all({}).some((r) => r.doi === '10.4444/owl')), 'one found: ticked already, added');
  await page.locator('button[aria-label=Back]:visible').first().click().catch(() => {}); await wait(400);

  // a link whose page names no DOI: its title looked up
  await page.evaluate(() => window.Android.__push({ type: 'text', name: '', subject: '', text: 'https://journal.example.org/nodoi' }));
  await page.waitForFunction(() => /Sleep spindles and memory in adults/.test(document.body.textContent), null, { timeout: 6000 });
  ok(/title\.search:%22Sleep%20spindles/.test(await asked()), 'the page title looked up in quotes');
  ok(!/No DOI found/.test(await page.textContent('body')), 'no No DOI window when a paper is found');
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('share-search: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
