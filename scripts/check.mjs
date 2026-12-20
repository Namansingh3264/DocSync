import { chromium, expect } from '@playwright/test';
import JSZip from 'jszip';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const url = process.env.TEST_URL || 'http://127.0.0.1:3177';
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
const run = randomUUID();
const password = randomUUID();
const failures = [];
const pages = [];
const button = (p, name) => p.getByRole('button', { name, exact: true });
const editor = (p) => p.locator('.ProseMirror');
const saved = (p) => expect(p.getByText('Saved', { exact: true })).toBeVisible({ timeout: 20000 });
async function account(name) {
  const p = await browser.newPage();
  pages.push(p);
  p.setDefaultTimeout(20000);
  p.on('pageerror', (err) => failures.push(err.message.slice(0, 120)));
  p.on('console', (msg) => {
    if (
      msg.type() === 'error' &&
      !msg.text().includes('ERR_INTERNET_DISCONNECTED') &&
      !msg.text().includes('403') &&
      !msg.text().includes('Failed to fetch')
    )
      failures.push(msg.text().slice(0, 120));
  });
  p.on('response', (r) => {
    if (r.status() >= 400 && r.status() !== 403) failures.push(r.status() + new URL(r.url()).pathname);
  });
  await p.goto(url);
  await button(p, 'Create a new account').click();
  await p.locator('[name=name]').fill(name);
  await p.locator('[name=email]').fill(name + run + '@example.com');
  await p.locator('[name=password]').fill(password);
  await button(p, 'Create account').click();
  await button(p, 'New Document').waitFor();
  return p;
}
try {
  const a = await account('Owner');
  const b = await account('Writer');
  console.log('registered two accounts');
  await button(a, 'New Document').click();
  await editor(a).waitFor();
  const link = a.url();
  const api = link.replace('/documents/', '/api/documents/');
  expect((await b.request.get(api)).status()).toBe(403);
  await a.getByTitle('Click to rename document').click();
  await a.getByLabel('Document title').fill('Check ' + run);
  await a.getByLabel('Document title').press('Enter');
  await a.getByText('Document renamed').waitFor();
  await editor(a).click();
  await a.keyboard.type('First draft');
  await a.keyboard.press('Control+a');
  for (const key of ['b', 'i', 'u']) await a.keyboard.press('Control+' + key);
  await a.getByTitle('Align Center').click();
  await expect(editor(a).locator('p').first()).toHaveCSS('text-align', 'center');
  await a.locator('.editor-sticky-toolbar select').first().selectOption({ label: 'Heading 2' });
  await a.keyboard.press('Control+s');
  await saved(a);
  await a.reload();
  await expect(editor(a)).toContainText('First draft', { timeout: 15000 });
  for (const tag of ['strong', 'em', 'u', 'h2']) await expect(editor(a).locator(tag)).toHaveCount(1);
  await expect(editor(a).locator('h2')).toHaveCSS('text-align', 'center');
  await a.getByText('Share', { exact: true }).first().click();
  await a.getByLabel('Collaborator email').fill('Writer' + run + '@example.com');
  await button(a, 'Add').click();
  await a.getByTitle('Remove access').waitFor();
  await button(a, 'Close').click();
  await b.reload();
  await b
    .getByText('Check ' + run, { exact: true })
    .first()
    .click();
  await expect(b.locator('.presence')).toContainText('Online (2)', { timeout: 15000 });
  console.log('saved formatting, sharing and presence');
  await Promise.all(
    [a, b].map(async (p, i) => {
      await editor(p).click();
      await p.keyboard.press(i ? 'Control+End' : 'Control+Home');
      await p.keyboard.type(i ? 'Writer text' : 'Owner text');
    }),
  );
  for (const p of [a, b])
    for (const word of ['Writer text', 'Owner text'])
      await expect(editor(p)).toContainText(word, { timeout: 20000 });
  await b.context().setOffline(true);
  await b.keyboard.type('Offline note');
  await a.keyboard.type('Online note');
  await saved(a);
  await b.context().setOffline(false);
  await expect(editor(a)).toContainText('Offline note', { timeout: 20000 });
  await expect(editor(b)).toContainText('Online note', { timeout: 20000 });
  await a.reload();
  await expect(editor(a)).toContainText('Offline note', { timeout: 15000 });
  console.log('concurrent edits and reconnect persisted');
  await a.locator('.app-navbar button').first().click();
  await a.locator('[role=dialog] select').last().selectOption('view');
  await expect(editor(b)).toHaveAttribute('contenteditable', 'false', { timeout: 15000 });
  expect(
    (await b.request.put(api, { data: { title: 'Denied', previous: 'Check ' + run } })).status(),
  ).toBe(403);
  let polls = 0;
  b.on('request', (request) => {
    if (request.url() === api + '/sync') polls++;
  });
  async function expectExit(message) {
    await b.waitForURL(new URL('/', url).href);
    await expect(b.getByText(message, { exact: true })).toBeVisible();
    await expect(button(b, 'New Document')).toBeVisible();
    const count = polls;
    await b.evaluate(() => window.dispatchEvent(new Event('online')));
    await b.waitForTimeout(2000);
    expect(polls).toBe(count);
  }
  await a.getByTitle('Remove access').click();
  await a.getByTitle('Remove access').waitFor({ state: 'hidden' });
  expect((await b.request.get(api)).status()).toBe(403);
  await expectExit('You no longer have access to this document.');
  await a.getByLabel('Collaborator email').fill('Writer' + run + '@example.com');
  await button(a, 'Add').click();
  await a.getByTitle('Remove access').waitFor();
  await b.goto(link);
  await expect(b.locator('.presence')).toContainText('Online (2)', { timeout: 15000 });
  await button(a, 'Close').click();
  await button(a, 'Export').click();
  const download = a.waitForEvent('download');
  await a.getByText('Web Page (.html)').click();
  expect(await readFile(await (await download).path(), 'utf8')).toContain('Offline note');
  console.log('viewer, revocation and HTML export');
  await a.goto(url);
  await a.getByPlaceholder('Search documents...').fill(run);
  await expect(a.getByText('Check ' + run, { exact: true })).toBeVisible();
  a.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'https://example.com' : undefined));
  await a.getByTitle('Delete document').click();
  await a.getByTitle('Delete document').waitFor({ state: 'hidden' });
  expect((await a.request.get(api)).status()).toBe(404);
  await expectExit('The owner deleted this document.');
  console.log('revocation and deletion stopped polling, notified and redirected');
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Imported DOCX</w:t></w:r></w:p></w:body></w:document>',
  );
  for (const [ext, buffer] of [
    ['txt', Buffer.from('Imported TXT')],
    ['md', Buffer.from('## Imported MD')],
    ['docx', await zip.generateAsync({ type: 'nodebuffer' })],
  ]) {
    await a.goto(url);
    await button(a, 'Import File').first().click();
    await a
      .locator('input[type=file]')
      .setInputFiles({ name: 'sample.' + ext, mimeType: 'application/octet-stream', buffer });
    await button(a.getByRole('dialog'), 'Create Document').click();
    await expect(editor(a)).toContainText('Imported ' + ext.toUpperCase(), { timeout: 15000 });
    const owned = a.url().replace('/documents/', '/api/documents/');
    await a.goto(url);
    expect((await a.request.delete(owned)).ok()).toBeTruthy();
  }
  await a.getByText('Meeting Notes', { exact: true }).click();
  await expect(editor(a)).toContainText('Agenda', { timeout: 15000 });
  await editor(a).click();
  await a.keyboard.press('Control+End');
  await a.keyboard.press('Enter');
  await a.keyboard.type('Sample');
  await a.keyboard.press('Shift+Home');
  await a.getByTitle('Edit link').click();
  await expect(editor(a).locator('a')).toHaveAttribute('href', 'https://example.com');
  await a.getByTitle('Bulleted List').click();
  await expect(editor(a).locator('ul')).toContainText(['Sample']);
  await a.getByTitle('Undo (Ctrl+Z)').click();
  await a.getByTitle('Redo (Ctrl+Y)').click();
  await saved(a);
  await a.getByTitle('Document Attachments').click();
  await a
    .locator('input[type=file]')
    .setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('Note') });
  await a.getByTitle('Remove attachment').click();
  await a.getByTitle('Remove attachment').waitFor({ state: 'hidden' });
  await button(a, 'Close').click();
  await a.getByTitle('Version History Checkpoints').click();
  await Promise.all([a.waitForEvent('load'), a.getByText('Restore this version').last().click()]);
  await expect(editor(a)).toContainText('Agenda', { timeout: 15000 });
  await expect(editor(a)).not.toContainText('Sample');
  console.log('link, list, undo/redo, attachment and restore');
  const template = a.url().replace('/documents/', '/api/documents/');
  await a.setViewportSize({ width: 390, height: 844 });
  expect(await a.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
  await button(a, 'Account').click();
  await button(a, 'Sign out').click();
  await button(a, 'Sign in').waitFor();
  expect((await a.request.get(template)).status()).toBe(401);
  await a.locator('[name=email]').fill('Owner' + run + '@example.com');
  await a.locator('[name=password]').fill(password);
  await button(a, 'Sign in').click();
  await button(a, 'New Document').waitFor();
  await a.setViewportSize({ width: 390, height: 844 });
  expect(await a.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
  expect((await a.request.delete(template)).ok()).toBeTruthy();
  console.log('search, delete, imports, template, logout and login');
  expect(failures).toEqual([]);
} catch (e) {
  for (const p of pages)
    console.log(
      (
        await p
          .locator('body')
          .innerText({ timeout: 2000 })
          .catch(() => '')
      ).slice(0, 450),
    );
  console.log('errors', failures.slice(0, 6));
  console.error(e.message.slice(0, 650));
  process.exitCode = 1;
} finally {
  await browser.close();
}
