'use strict';
const { openApp, push } = require('./harness');
const OUT = '/home/claude/out/shots/';
const csl = (doi, title, journal) => ({ status: 200, body: JSON.stringify({ type: 'article-journal', title, author: [{ family: 'Noctua', given: 'Athene' }, { family: 'Alba', given: 'Tyto' }], 'container-title': journal, issued: { 'date-parts': [[2025, 3]] }, DOI: doi }) });
const HTTP = {
  'doi.org/10.1038/s41593-025-0001-x': csl('10.1038/s41593-025-0001-x', 'Microglia states in the ageing human brain', 'Nature Neuroscience'),
  'doi.org/10.1101/2025.01.02.123456': csl('10.1101/2025.01.02.123456', 'Single-nucleus atlas of the owl hippocampus', 'bioRxiv'),
  'doi.org/10.7777/owl.pdf.one': csl('10.7777/owl.pdf.one', 'Tau seeding in sorted neuronal nuclei', 'Acta Neuropathologica'),
  'api.openalex.org/works?per-page=1&search=': { status: 200, body: JSON.stringify({ results: [{ id: 'https://openalex.org/W9', display_name: 'Night hunting of barn owls', publication_year: 2024, type: 'article', authorships: [{ author: { display_name: 'Tyto Alba' } }], primary_location: { source: { display_name: 'Owl Letters' } } }] }) },
  'api.openalex.org/sources?': { status: 200, body: JSON.stringify({ results: [{ id: 'https://openalex.org/S1', display_name: 'Nature Neuroscience', host_organization_name: 'Nature Portfolio', works_count: 12400 }, { id: 'https://openalex.org/S2', display_name: 'Nature Neuroscience Reviews', host_organization_name: 'Nature Portfolio', works_count: 3100 }] }) },
  'api.openalex.org/authors?': { status: 200, body: JSON.stringify({ results: [{ id: 'https://openalex.org/A1', display_name: 'Natalie Nature', works_count: 40, last_known_institutions: [{ display_name: 'Erasmus MC' }] }] }) }
};
(async () => {
  const app = await openApp({ stayHome: true, http: HTTP });
  const page = app.page;
  const wait = (ms) => page.waitForTimeout(ms || 350);
  const shot = async (n) => { await wait(400); await page.screenshot({ path: OUT + n + '.png' }); };
  await page.evaluate(() => {
    const S = OWL.store;
    S.insert({ type: 'article', title: 'Microglial priming precedes tau spreading in human cortex', doi: '10.7777/a', journal: 'Nature Neuroscience', year: 2025, authors: ['Soheili, S', 'Noctua, A', 'Alba, T'], tags: ['microglia', 'tau'], abstract: 'We profile microglia across Braak stages.' });
    const id = S.insert({ type: 'article', title: 'Owl sight in low light', doi: '10.7777/sight', journal: 'Brain', year: 2023, authors: ['Strix, B'], tags: ['owls'] });
    S.setPdf(id, 'sight.pdf', 'sight.pdf', 2000);
  });
  await page.click('.tab[data-root=library]'); await wait(); await page.click('.tab[data-root=folders]'); await wait();
  await page.locator('.view-folders .pcard', { hasText: 'Owl sight' }).click(); await wait();
  await shot('01-paper-open-PDF-write-a-note');
  // selection mode
  await page.locator('.view-folders .pcard', { hasText: 'Owl sight' }).click(); await wait();
  const hb = await page.locator('.view-folders .pcard', { hasText: 'Microglial' }).boundingBox();
  await page.mouse.move(hb.x + 30, hb.y + 12); await page.mouse.down(); await wait(650); await page.mouse.up(); await wait();
  await shot('02-chosen-share-publicly');
  await page.evaluate(() => window.__owlBack()); await wait();
  // import
  await page.click('.view-folders .ribbon-menu'); await wait(250);
  await shot('03-menu-import-papers');
  await page.locator('.sheet .action', { hasText: 'Import papers' }).click(); await wait();
  await page.fill('.import-area', 'https://www.nature.com/articles/s41593-025-0001-x\nhttps://www.biorxiv.org/content/10.1101/2025.01.02.123456v2.full\nhttps://example.com/blog/post');
  await shot('04-import-papers');
  await page.locator('.view:not(.is-hidden) .btn', { hasText: 'Find these papers' }).click();
  await page.waitForSelector('.pick'); await shot('05-import-found');
  await page.evaluate(() => window.__owlBack()); await wait();
  await page.locator('.view:not(.is-hidden) .btn', { hasText: 'Choose a folder of PDFs' }).click();
  await push(page, { type: 'folderpdfs', skipped: 1, items: [
    { file: 'f1.pdf', name: 'tau_seeding.pdf', size: 1000, doi: '10.7777/owl.pdf.one', title: '' },
    { file: 'f2.pdf', name: 'Night_hunting_of_barn_owls.pdf', size: 2000, doi: '', title: '' },
    { file: 'f3.pdf', name: 'scan0001.pdf', size: 3000, doi: '', title: '' }] });
  await page.waitForSelector('.pick'); await wait(600); await shot('06-import-folder');
  await page.evaluate(() => window.__owlBack()); await wait(); await page.evaluate(() => window.__owlBack()); await wait();
  // network search
  await page.click('.tab[data-root=network]'); await wait();
  await page.fill('.view-network .search-input', 'nature'); await wait(900);
  await shot('07-search-authors-journals');
  await page.locator('.view-network .person-row', { hasText: 'Nature Neuroscience' }).first().click(); await wait();
  for (const g of ['Alzheimer\u2019s, DNA', 'RNA, brain']) { await page.fill('.sheet .picker-new input', g); await page.click('.sheet .tag-plus'); }
  await page.fill('.sheet .picker-new input', 'microglia');
  await shot('08-journal-keyword-groups');
  await page.click('.sheet .btn-primary'); await wait();
  await page.evaluate(() => { const S = OWL.store; S.addFollow(OWL.online.journalFollow({ id: 'S9', name: 'Acta Neuropathologica' }, [])); S.addFollow(OWL.online.authorFollow({ id: 'A1', name: 'Athene Noctua' }, [])); });
  await page.fill('.view-network .search-input', ''); await wait(300);
  if (await page.locator('.net-tabs button', { hasText: 'Reading' }).count()) { await page.locator('.net-tabs button', { hasText: 'Reading' }).click(); await wait(); }
  await page.click('.all-journals'); await wait();
  await page.fill('.sheet .picker-new input', 'tau, glia'); await page.click('.sheet .tag-plus');
  await shot('09-all-journals-groups');
  await page.click('.sheet .btn-primary'); await wait(600);
  await shot('10-reading-list');
  // public library
  await page.evaluate(() => { window.Android.__feedRows = [
    { follow: 1, key: 'doi:10.7777/x1', kind: 'epmc', date: '2026-12-01', raw: JSON.stringify({ source: 'MED', pmid: '1', doi: '10.7777/x1', title: 'Microglia and DNA damage in Alzheimer\u2019s disease.', pubYear: '2026', authorList: { author: [{ lastName: 'Noctua', firstName: 'Athene' }] }, journalInfo: { journal: { title: 'Nature Neuroscience' } } }) },
    { follow: 2, key: 'doi:10.7777/x2', kind: 'epmc', date: '2026-11-20', raw: JSON.stringify({ source: 'MED', pmid: '2', doi: '10.7777/x2', title: 'Tau spreading through glia in the ageing brain.', pubYear: '2026', authorList: { author: [{ lastName: 'Alba', firstName: 'Tyto' }] }, journalInfo: { journal: { title: 'Acta Neuropathologica' } } }) }]; window.Android.checkFeed(true); });
  await wait(300);
  await page.click('.tab[data-root=feed]'); await wait(3500);
  await shot('11-public-library-now');
  await page.locator('.view-feed .filter-head', { hasText: 'Journal' }).click(); await wait(150);
  await page.locator('.view-feed .filter-sec.is-open .label-chip', { hasText: 'Nature Neuroscience' }).click(); await wait(150);
  await page.locator('.view-feed .filter-head', { hasText: 'Timeline' }).click(); await wait(150);
  await page.locator('.view-feed .year-chip', { hasText: 'Last month' }).click(); await wait(150);
  await shot('12-public-library-sections');
  console.log(app.errors);
  await app.browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
