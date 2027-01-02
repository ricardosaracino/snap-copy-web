import { formatDate, Location } from '@angular/common';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { QRCodeComponent } from 'angularx-qrcode';
import { Subject } from 'rxjs';
import { environmentFixture } from '../api/test/environment';
import { manifestFixture } from '../api/test/manifest';
import { uploadResponse } from '../api/test/sender';
import { App } from '../app';
import { appConfig } from '../app.config';
import { mockClipboard } from '../dialogs/test/dialog';
import { encryptedSize } from '../secure/secure-types';
import { TestWorker } from '../secure/test/worker';
import { TransferEvent } from '../transfer/transfer-event-protocol';
import { TransferEvents } from '../transfer/transfer-events';
import { mockBrowserDownloads } from './test/browser-download';

describe.each(['standard', 'secure'])('Reverse Copy in %s mode', (mode) => {
  const secure = mode === 'secure';
  const prefix = secure ? '/secure' : '';
  const base = '/api/v2' + prefix;
  const url = '/api/v2/receive';
  const uuid = '00000000-0000-4000-8000-000000000002';
  const send = prefix + '/send/' + uuid;
  const writeToken = 'd'.repeat(43);
  const receiptToken = 'r'.repeat(43);
  const target = url + '/' + uuid + '?mode=' + mode;
  const timing = { serverTime: '2026-01-01T00:00:00Z', expiresAt: '2026-01-01T00:10:00Z' };
  const file = new File(['one'], 'one.txt');
  const storedName = secure ? 'A'.repeat(72) : file.name;
  let events: Subject<TransferEvent>;
  let fixture: ComponentFixture<App>;
  let http: HttpTestingController;
  let router: Router;
  let element: HTMLElement;

  beforeEach(async () => {
    vi.stubGlobal('Worker', TestWorker);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [...appConfig.providers, provideHttpClientTesting()],
    }).compileComponents();
    events = new Subject<TransferEvent>();
    vi.spyOn(TestBed.inject(TransferEvents), 'watch').mockReturnValue(events);
    fixture = TestBed.createComponent(App);
    element = fixture.nativeElement as HTMLElement;
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    http.expectOne('/api/v2/environment').flush(environmentFixture);
    await fixture.whenStable();
  });

  afterEach(() => {
    try {
      http.verify();
    } finally {
      fixture.destroy();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  async function click(label: string) {
    await fixture.whenStable();
    const button = Array.from(element.querySelectorAll<HTMLButtonElement>('main button')).find(
      (item) => item.textContent.trim() === label,
    );
    expect(button?.disabled, label).toBe(false);
    button!.click();
  }

  function request(method = 'GET') {
    const pending = http.expectOne({ method, url: target });
    expect(pending.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
    expect(pending.request.body).toBeNull();
    return pending;
  }

  async function receive() {
    await router.navigateByUrl(prefix + '/receive');
    await fixture.whenStable();
    expect(document.title).toBe(
      secure ? 'Receive Encrypted Files | Snap Copy' : 'Receive Files | Snap Copy',
    );
    const create = http.expectOne({ method: 'POST', url });
    expect(create.request.body).toEqual({ mode });
    create.flush({ uuid, writeToken, ...timing });
    await fixture.whenStable();
    const qr = fixture.debugElement.query(By.directive(QRCodeComponent)).componentInstance;
    expect(qr.qrdata).toBe(new URL(send + '#' + writeToken, document.baseURI).href);
    expect(element.querySelector('app-share-dialog a')).toBeNull();
    expect(element.innerHTML).not.toContain(writeToken);
    expect(TestBed.inject(TransferEvents).watch).toHaveBeenCalledWith({ kind: 'receive', id: uuid, mode, writeToken });
    expect(element.textContent).not.toContain('Accept');
  }

  async function scan() {
    await router.navigateByUrl(send + '#' + writeToken);
    await fixture.whenStable();
    expect(router.url).toBe(send);
    expect(TestBed.inject(Location).path(true)).toBe(send);
    expect(JSON.stringify(history.state)).not.toContain(writeToken);
    expect(element.querySelector('input[type="file"]')).toBeNull();
    return request();
  }

  function expectCardIcon(card: Element) {
    if (secure) {
      const icon = card.querySelector('h1 svg')!;
      expect(icon.getAttribute('aria-hidden')).toBe('true');
      const activeIcon = element.querySelector('nav button[aria-controls="header-modes_list"] svg');
      expect(icon.isEqualNode(activeIcon)).toBe(true);
    } else {
      expect(card.querySelector('h1 i.pi-share-alt')?.getAttribute('aria-hidden')).toBe('true');
    }
  }

  function expectSendCard(message: string) {
    const card = element.querySelector('app-upload section[aria-labelledby="send-files-title"]')!;
    expect(card.querySelector('h1')?.textContent.trim()).toBe('Send Files');
    expectCardIcon(card);
    expect(card.querySelector('[role="status"]')?.textContent.trim()).toContain(message);
  }

  it('fails closed on direct navigation without the fragment', async () => {
    await router.navigateByUrl(send);
    await fixture.whenStable();
    expect(document.title).toBe(
      secure ? 'Send Encrypted Files | Snap Copy' : 'Send Files | Snap Copy',
    );
    expectSendCard('This upload link is incomplete.');
    expect(element.querySelector('input[type="file"]')).toBeNull();
    http.expectNone(() => true);
  });

  it('blocks creating and using private upload links outside a secure context', async () => {
    vi.stubGlobal('isSecureContext', false);
    await router.navigateByUrl(prefix + '/receive');
    await fixture.whenStable();
    expect(element.textContent).toContain('Receiving files is unavailable on this site.');
    expect(element.querySelector('qrcode')).toBeNull();
    await router.navigateByUrl(send + '#' + writeToken);
    await fixture.whenStable();
    expect(router.url).toBe(send);
    expectSendCard('This upload link is unavailable.');
    expect(element.querySelector('input[type="file"]')).toBeNull();
    http.expectNone(() => true);
  });

  it('rejects a closed QR link without creating another transfer', async () => {
    const check = await scan();
    expectSendCard('Checking the upload link');
    check.flush(null, { status: 404, statusText: 'Not found' });
    await fixture.whenStable();
    expectSendCard('This upload link is unavailable.');
    expect(element.querySelector('input[type="file"]')).toBeNull();
    http.expectNone(() => true);
  });

  async function startScannedUpload() {
    (await scan()).flush({ readable: false, receiptToken, ...timing });
    await fixture.whenStable();
    if (secure) {
      for (const field of element.querySelectorAll<HTMLInputElement>('app-key-field input')) {
        field.value = 'test transfer key';
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await click('Continue');
      expect(TestWorker.current.jobs[0].uuid).toBe(uuid);
      TestWorker.current.finish('create', manifestFixture);
      await fixture.whenStable();
    }
    const input = element.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: Object.assign([file], { item: () => file }) });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();
    if (secure) {
      TestWorker.current.finish('encrypt', {
        entry: { encryptedName: storedName, size: file.size }, original: file,
      });
      const manifest = http.expectOne(base + '/manifest/' + uuid);
      expect(manifest.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
      manifest.flush(null);
    }
    return http.expectOne(base + '/upload/' + uuid);
  }

  it('sends selected files immediately using the scanned UUID and write token', async () => {
    const upload = await startScannedUpload();
    expect(upload.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
    expect(upload.request.body.get('file').name).toBe(storedName);
    upload.flush({ ...uploadResponse(file), filename: storedName });
    await fixture.whenStable();
    expect(element.textContent).toContain(file.name);
    expect(TestBed.inject(TransferEvents).watch).toHaveBeenCalledWith({ kind: 'receipt', mode, id: uuid, receiptToken });
    expect(TestBed.inject(Location).path(true)).toBe(send);
    expect(element.innerHTML).not.toContain(receiptToken);
    await router.navigateByUrl('/');
    http.expectNone(() => true);
  });

  it('keeps a sender status warning inside the upload card alongside the uploaded file', async () => {
    const upload = await startScannedUpload();
    upload.flush({ ...uploadResponse(file), filename: storedName });
    await fixture.whenStable();
    events.next({ type: 'changed', epoch: 'reverse', revision: 1 });
    http.expectOne(base + '/transfer/' + uuid + '/status').flush(null, {
      status: 401, statusText: 'Unauthorized',
    });
    await fixture.whenStable();
    const card = element.querySelector('p-fileupload')!;
    expect(card.querySelector('[role="alert"]')?.textContent.trim()).toBe('Sender status is unavailable.');
    expect(card.textContent).toContain(file.name);
  });

  it.each([true, false])('applies a reverse receipt once after a burn edit (burn %s)', async burned => {
    const upload = await startScannedUpload();
    const item = { ...uploadResponse(file), filename: storedName };
    upload.flush(item);
    await fixture.whenStable();
    const route = base + '/transfer/' + uuid;
    const flame = element.querySelector<HTMLButtonElement>('button[aria-label="Burn after download one.txt"]')!;
    expect(flame.disabled).toBe(false);
    if (burned) {
      await click('Burn all');
      const policy = http.expectOne({ method: 'PUT', url: route + '/burn' });
      expect(policy.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
      expect(policy.request.body).toEqual({ fileUuids: [item.uuid], enabled: true });
      policy.flush(null);
    }
    for (const revision of [1, 2]) {
      events.next({ type: 'changed', epoch: 'reverse', revision });
      const read = http.expectOne(route + '/status');
      expect(read.request.headers.get('Authorization')).toBe('Bearer ' + receiptToken);
      read.flush({
        files: burned ? [] : [item],
        expiresAt: item.expiresAt,
        receipts: [{ uuid: item.uuid, burned, savedAt: item.expiresAt }],
      });
    }
    await fixture.whenStable();
    expect(element.textContent).toContain('1 transferred');
    expect(element.textContent).toContain(burned ? '1 burned' : 'Transferred');
    if (!burned) {
      expect(flame.disabled).toBe(true);
    }
  });

  it('shows Retry upload only while a scanned upload has failed', async () => {
    const retry = () => element.querySelector<HTMLButtonElement>('button[aria-label="Retry upload"]');
    const upload = await startScannedUpload();
    expect(retry()).toBeNull();
    upload.error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(retry()).toBeNull();
    http.expectOne(base + '/upload/' + uuid).error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(retry()?.disabled).toBe(false);
    retry()!.click();
    await fixture.whenStable();
    expect(retry()).toBeNull();
    http.expectOne(base + '/upload/' + uuid).flush({ ...uploadResponse(file), filename: storedName });
    await fixture.whenStable();
    expect(retry()).toBeNull();
    expect(element.querySelector('app-transfer-status')?.textContent.trim()).toBe('Uploaded');
  });

  it('cancels pending checks and closes writes on navigation', async () => {
    await receive();
    events.next({ type: 'snapshot', epoch: 'test', revision: 0 });
    const read = request();
    await router.navigateByUrl('/');
    expect(read.cancelled).toBe(true);
    expect(events.observed).toBe(false);
    request('DELETE').flush({ readable: false });
    events.next({ type: 'changed', epoch: 'test', revision: 1 });
    http.expectNone(() => true);
  });

  it('copies the private sender URL only on request and keeps receiving', async () => {
    const writeText = mockClipboard();
    await receive();
    expect(writeText).not.toHaveBeenCalled();
    await click('Copy link');
    await fixture.whenStable();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      new URL(send + '#' + writeToken, document.baseURI).href,
    );
    expect(element.textContent).toContain('Copied');
    expect(element.innerHTML).not.toContain(writeToken);
    expect(router.url).toBe(prefix + '/receive');
    expect(events.observed).toBe(true);
    http.expectNone(() => true);
  });

  it('cancels the private QR code and returns to Standard Copy after closing writes', async () => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    await receive();
    const panel = element.querySelector('section[aria-label="Receive Files"]')!;
    expect(panel.querySelector('h1')?.textContent.trim()).toBe('Receive Files');
    expectCardIcon(panel);
    const qr = panel.querySelector('qrcode[aria-label="QR code for the sender"]')!;
    const until = formatDate(now + 10 * 60_000, 'mediumTime', 'en-US');
    const instructions = qr.previousElementSibling!;
    const lines = instructions.querySelectorAll('span.block');
    expect(Array.from(lines, (line) => line.textContent.trim())).toEqual([
      'Scan on sending device.',
      'Keep this page open until all files arrive.',
      'The sender can add files until ' + until + '.',
    ]);
    const buttons = panel.querySelectorAll('button');
    expect(buttons).toHaveLength(2);
    const [cancel, copy] = buttons;
    expect(cancel.textContent.trim()).toBe('Cancel');
    expect(copy.textContent.trim()).toBe('Copy link');
    expect(cancel.classList.contains('p-button-secondary')).toBe(true);
    expect(cancel.querySelector('.p-button-icon')).toBeNull();
    cancel.click();
    await fixture.whenStable();
    expect(copy.disabled).toBe(true);
    expect(cancel.disabled).toBe(true);
    expect(router.url).toBe(prefix + '/receive');
    request('DELETE').flush({ readable: false });
    await fixture.whenStable();
    expect(events.observed).toBe(false);
    expect(router.url).toBe('/');
    expect(element.querySelector('qrcode')).toBeNull();
    expect(element.innerHTML).not.toContain(writeToken);
    expect(element.querySelector('app-upload input[type="file"]')).not.toBeNull();
  });

  it('does not redirect a later navigation when cancellation finishes', async () => {
    await receive();
    await click('Cancel');
    const pending = request('DELETE');
    await router.navigateByUrl('/secure');
    pending.flush({ readable: false });
    await fixture.whenStable();
    expect(router.url).toBe('/secure');
    expect(element.querySelector('app-transfer-key-prompt')).not.toBeNull();
  });

  it('keeps the current QR code and allows retry after a failed stop', async () => {
    await receive();
    await click('Cancel');
    request('DELETE').flush(null, { status: 503, statusText: 'Unavailable' });
    request().flush({ readable: false, receiptToken, ...timing });
    await fixture.whenStable();
    expect(element.textContent).toContain('Could not confirm');
    expect(router.url).toBe(prefix + '/receive');
    expect(element.querySelector('qrcode')).not.toBeNull();
    await click('Cancel');
    request('DELETE').flush({ readable: false });
    await fixture.whenStable();
    expect(router.url).toBe('/');
    expect(element.querySelector('qrcode')).toBeNull();
    expect(events.observed).toBe(false);
  });

  it('coalesces live updates even after a failed check and waits for readable files', async () => {
    await receive();
    events.next({ type: 'snapshot', epoch: 'test', revision: 0 });
    const first = request();
    events.next({ type: 'changed', epoch: 'test', revision: 1 });
    events.next({ type: 'changed', epoch: 'test', revision: 2 });
    http.expectNone(() => true);
    first.flush(null, { status: 503, statusText: 'Unavailable' });
    request().flush({ readable: false, receiptToken, ...timing });
    await fixture.whenStable();
    expect(element.querySelector('app-transfer-key-prompt')).toBeNull();
    expect(element.querySelector('qrcode')).not.toBeNull();
    http.expectNone(() => true);

    events.next({ type: 'changed', epoch: 'test', revision: 3 });
    request().flush({ readable: true, receiptToken, ...timing });
    await fixture.whenStable();
    expect(element.querySelector('qrcode')).toBeNull();
    expect(element.innerHTML).not.toContain(writeToken);
    expect(element.textContent).not.toContain('Copy link');
    expect(element.textContent).toContain('The sender can add more files until');
    if (secure) {
      expect(document.title).toBe('Secure Copy | Snap Copy');
      expect(element.querySelector('app-transfer-key-prompt')).not.toBeNull();
      http.expectNone(() => true);
    } else {
      const saved = uploadResponse(file);
      const listing = http.expectOne(base + '/download/' + uuid);
      events.next({ type: 'changed', epoch: 'test', revision: 4 });
      request().flush({ readable: true, receiptToken, ...timing });
      await fixture.whenStable();
      http.expectNone(() => true);
      listing.flush({ files: [saved] });
      await fixture.whenStable();
      http.expectOne(base + '/download/' + uuid).flush({
        files: [saved, uploadResponse(new File(['two'], 'two.txt'))],
      });
      await fixture.whenStable();
      expect(element.textContent).toContain('one.txt');
      expect(element.textContent).toContain('two.txt');
      const header = element.querySelector('section[aria-label="Downloads"] header')!;
      const instructions = header.querySelector('h1 + p')!.textContent.replace(/\s+/g, ' ').trim();
      expect(instructions).toContain('Uncheck files to skip them.');
      expect(instructions).toContain('in list order. The sender can see which files you download.');
    }
  });

  if (secure) {
    it.each([false, true])(
      'cancels the receiving key prompt and returns home (unlock started=%s)',
      async (started) => {
        const now = Date.now();
        vi.spyOn(Date, 'now').mockReturnValue(now);
        await receive();
        const until = formatDate(now + 10 * 60_000, 'mediumTime', 'en-US');
        events.next({ type: 'snapshot', epoch: 'test', revision: 0 });
        request().flush({ readable: true, receiptToken, ...timing });
        await fixture.whenStable();

        const card = element.querySelector('app-transfer-key-prompt section')!;
        expectCardIcon(card);
        expect(element.querySelector('section[aria-label="Receive Files"]')).toBeNull();
        expect(card.querySelector('#transfer-key-hint p + p')?.textContent.trim()).toBe(
          'The sender can add more files until ' + until + '.',
        );
        expect(element.textContent).not.toContain('Stop receiving');
        const submit = card.querySelector<HTMLButtonElement>('button[type="submit"]')!;
        const cancel = submit.previousElementSibling as HTMLButtonElement;
        expect(cancel.textContent.trim()).toBe('Cancel');
        expect(cancel.classList).toContain('p-button-secondary');
        expect(cancel.type).toBe('button');
        const key = card.querySelector<HTMLInputElement>('#transfer-key')!;
        key.value = 'test transfer key';
        key.dispatchEvent(new Event('input', { bubbles: true }));
        await fixture.whenStable();
        if (started) {
          submit.click();
          await fixture.whenStable();
        }
        const manifest = started ? http.expectOne(base + '/manifest/' + uuid) : null;
        expect(cancel.disabled).toBe(false);
        cancel.click();
        await fixture.whenStable();

        expect(key.value).toBe('');
        expect(router.url).toBe('/');
        expect(element.querySelector('app-upload input[type="file"]')).not.toBeNull();
        expect(events.observed).toBe(false);
        if (manifest) {
          expect(manifest.cancelled).toBe(true);
        }
        request('DELETE').flush({ readable: true });
        await fixture.whenStable();
        expect(router.url).toBe('/');
        http.expectNone(() => true);
      },
    );
  }

  async function openListing() {
    events.next({ type: 'snapshot', epoch: 'test', revision: 0 });
    request().flush({ readable: true, receiptToken, ...timing });
    await fixture.whenStable();
    if (secure) {
      const key = element.querySelector<HTMLInputElement>('#transfer-key')!;
      key.value = 'test transfer key';
      key.dispatchEvent(new Event('input', { bubbles: true }));
      await click('Continue');
      http.expectOne(base + '/manifest/' + uuid).flush(manifestFixture, {
        headers: { 'Transfer-Expires-At': new Date(Date.now() + 60_000).toISOString() },
      });
      TestWorker.current.finish('unlock', null);
    }
  }

  it('waits for the active save on reconnect and resets a same-name replacement', async () => {
    const browser = mockBrowserDownloads();
    await receive();
    await openListing();
    const listing = base + '/download/' + uuid;
    const item = {
      ...uploadResponse(file),
      filename: storedName,
      size: secure ? encryptedSize(file.size) : file.size,
    };
    http.expectOne(listing).flush({ files: [item] });
    if (secure) {
      TestWorker.current.finish('names', [file.name]);
    }
    await fixture.whenStable();
    const row = element.querySelector('li[aria-busy]')!;
    row.querySelector<HTMLButtonElement>('button[aria-label="Download one.txt"]')!.click();
    const saving = http.expectOne(listing + '/' + item.uuid);
    expect(saving.request.headers.has('Authorization')).toBe(false);

    events.next({ type: 'reconnecting', revision: 0 });
    events.next({ type: 'snapshot', epoch: 'new', revision: 1 });
    request().flush({ readable: true, receiptToken, ...timing });
    await fixture.whenStable();
    http.expectNone(listing);
    const claim = 's'.repeat(43);
    saving.flush(new Blob([new Uint8Array(item.size)]), { headers: { 'X-Snap-Copy-Claim': claim } });
    if (secure) {
      expect(TestWorker.current.jobs[0].data).toMatchObject({
        entry: { encryptedName: storedName, size: file.size },
      });
      TestWorker.current.finish('decrypt', file);
    }
    await fixture.whenStable();
    expect(browser.names).toEqual([file.name]);
    const confirm = http.expectOne({ method: 'POST', url: base + '/transfer/' + uuid + '/claim/' + item.uuid + '/confirm' });
    expect(confirm.request.headers.get('X-Snap-Copy-Claim')).toBe(claim);
    confirm.flush({ burned: false });
    await fixture.whenStable();

    const replacement = { ...item, uuid: crypto.randomUUID() };
    const addition = { ...item, uuid: crypto.randomUUID(), filename: secure ? 'B'.repeat(72) : 'two.txt' };
    http.expectOne(listing).flush({ files: [replacement, addition] });
    if (secure) {
      TestWorker.current.finish('names', [file.name, 'two.txt']);
    }
    await fixture.whenStable();
    expect(row.isConnected).toBe(false);
    expect(element.textContent).toContain('0 of 2 files saved');
    expect(element.textContent).toContain('two.txt');
    expect(browser.names).toEqual([file.name]);
    http.expectNone(() => true);
  });

  it('keeps sharing and receiving controls out of the file list before and after expiry', async () => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    await receive();
    const until = formatDate(now + 10 * 60_000, 'mediumTime', 'en-US');
    await openListing();
    const received = [file, new File(['two'], 'two.txt')];
    const files = received.map((item, index) => {
      const saved = uploadResponse(item);
      return secure
        ? { ...saved, filename: String(index).repeat(72), size: encryptedSize(saved.size) }
        : saved;
    });
    const listing = base + '/download/' + uuid;
    http.expectOne(listing).flush({ files });
    if (secure) {
      TestWorker.current.finish('names', received.map((item) => item.name));
    }
    await fixture.whenStable();

    const gallery = element.querySelector('section[aria-label="Downloads"]')!;
    expect(element.querySelector('section[aria-label="Receive Files"]')).toBeNull();
    expect(gallery.querySelector('app-transfer-summary')?.textContent).toContain('0 of 2 files saved');
    expect(gallery.querySelector('header h1 + p + p')?.textContent.trim()).toBe(
      'The sender can add more files until ' + until + '.',
    );
    const toolbar = () =>
      Array.from(gallery.querySelectorAll('.p-card-header button'), (item) => item.textContent.trim());
    const left = secure ? ['Relock'] : [];
    const right = ['Sequential', 'Download'];
    expect(toolbar()).toEqual([...left, ...right]);
    events.next({ type: 'offline', revision: 0 });
    await fixture.whenStable();
    expect(gallery.textContent).not.toContain('Live updates are unavailable.');
    expect(toolbar()).toEqual([...left, 'Refresh', ...right]);
    await click('Refresh');
    request().flush(null, { status: 503, statusText: 'Unavailable' });
    await fixture.whenStable();
    expect(gallery.querySelector('p-card [role="alert"]')?.textContent.trim()).toBe(
      'Could not check for new files. Select Refresh to try again.',
    );
    await click('Refresh');
    request().flush({ readable: true, receiptToken, ...timing });
    await fixture.whenStable();
    http.expectOne(listing).flush({ files });
    await fixture.whenStable();
    expect(gallery.querySelector('[role="alert"]')).toBeNull();
    if (secure) {
      expect(TestWorker.current.jobs).toHaveLength(0);
    }
    events.next({ type: 'ended', revision: 1 });
    http.expectOne({ method: 'HEAD', url: base + '/transfer/' + uuid }).flush(null);
    await fixture.whenStable();
    expect(gallery.textContent).not.toContain('The sender can add');
    expect(gallery.textContent).not.toContain('Live updates are unavailable.');
    expect(toolbar()).toEqual([...left, ...right]);
    expect(gallery.textContent).toContain(file.name);
  });

  it('clears the gallery if another device deletes the whole transfer', async () => {
    await receive();
    events.next({ type: 'changed', epoch: 'test', revision: 1 });
    request().flush({ readable: true, receiptToken, ...timing });
    await fixture.whenStable();
    if (!secure) {
      http.expectOne(base + '/download/' + uuid).flush({ files: [uploadResponse(file)] });
    }
    events.next({ type: 'ended', revision: 2 });
    http.expectOne({ method: 'HEAD', url: base + '/transfer/' + uuid })
      .flush(null, { status: 404, statusText: 'Not found' });
    await fixture.whenStable();
    expect(element.querySelector('app-transfer-key-prompt')).toBeNull();
    expect(element.textContent).not.toContain(file.name);
    expect(element.textContent).toContain('Start receiving');
  });

  it('keeps the final file when cancellation races with an upload', async () => {
    await receive();
    await click('Cancel');
    events.next({ type: 'ended', revision: 1 });
    request('DELETE').flush({ readable: true });
    await fixture.whenStable();
    expect(events.observed).toBe(false);
    expect(router.url).toBe(prefix + '/receive');
    expect(element.querySelector('qrcode')).toBeNull();
    expect(element.textContent).not.toContain('Start receiving');
    if (secure) {
      expect(element.querySelector('app-transfer-key-prompt')).not.toBeNull();
    } else {
      http.expectOne(base + '/download/' + uuid).flush({ files: [uploadResponse(file)] });
      await fixture.whenStable();
      expect(element.textContent).toContain(file.name);
    }
  });

  it('keeps received files available when another device stops receiving', async () => {
    await receive();
    events.next({ type: 'snapshot', epoch: 'test', revision: 0 });
    request().flush({ readable: true, receiptToken, ...timing });
    await fixture.whenStable();
    if (!secure) {
      http.expectOne(base + '/download/' + uuid).flush({ files: [uploadResponse(file)] });
    }
    events.next({ type: 'ended', revision: 1 });
    http.expectOne({ method: 'HEAD', url: base + '/transfer/' + uuid }).flush(null);
    await fixture.whenStable();
    expect(router.url).toBe(prefix + '/receive');
    expect(element.textContent).not.toContain('Start receiving');
    expect(element.textContent).not.toContain('The sender can add');
    if (secure) {
      const prompt = element.querySelector('app-transfer-key-prompt')!;
      expect(prompt.textContent).toContain('Cancel');
      expect(prompt.textContent).toContain('Continue');
      await click('Cancel');
      await fixture.whenStable();
      expect(router.url).toBe('/');
      http.expectNone(() => true);
    } else {
      expect(element.textContent).toContain(file.name);
    }
  });

  it('detects the first upload without extra controls when WebSockets are unavailable', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    vi.stubGlobal('WebSocket', undefined);
    vi.mocked(TestBed.inject(TransferEvents).watch).mockRestore();
    await router.navigateByUrl(prefix + '/receive');
    await fixture.whenStable();
    http.expectOne({ method: 'POST', url }).flush({ uuid, writeToken, ...timing });
    await fixture.whenStable();
    expect(element.querySelector('qrcode')).not.toBeNull();
    const card = element.querySelector('section[aria-label="Receive Files"]')!;
    expect(card.textContent).not.toContain('Live updates are unavailable.');
    expect(Array.from(card.querySelectorAll('button'), (button) => button.textContent.trim()))
      .toEqual(['Cancel', 'Copy link']);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(10000);
    http.expectNone(() => true);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(5000);
    const check = request();
    vi.advanceTimersByTime(5000);
    http.expectNone(() => true);
    check.flush({ readable: true, receiptToken, ...timing });
    await fixture.whenStable();
    expect(element.querySelector('qrcode')).toBeNull();
    if (secure) {
      expect(element.querySelector('app-transfer-key-prompt')).not.toBeNull();
    } else {
      http.expectOne(base + '/download/' + uuid).flush({ files: [uploadResponse(file)] });
    }
    vi.advanceTimersByTime(10000);
    http.expectNone(() => true);
  });

  it('keeps the QR card unchanged while reconnecting and stops fallback checks on recovery', async () => {
    await receive();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    events.next({ type: 'reconnecting', revision: 0 });
    await fixture.whenStable();
    expect(element.querySelectorAll('main button')).toHaveLength(2);
    expect(element.textContent).not.toContain('Live updates are unavailable.');
    events.next({ type: 'snapshot', epoch: 'test', revision: 0 });
    request().flush(null, { status: 503, statusText: 'Unavailable' });
    await fixture.whenStable();
    expect(element.textContent).not.toContain('Select Refresh');
    vi.advanceTimersByTime(5000);
    request().flush({ readable: false, receiptToken, ...timing });
    await fixture.whenStable();
    vi.advanceTimersByTime(10000);
    http.expectNone(() => true);
    expect(element.querySelector('qrcode')).not.toBeNull();
  });

  it('allows a fresh QR code after receiving ends while offline', async () => {
    await receive();
    events.next({ type: 'offline', revision: 0 });
    events.next({ type: 'ended', revision: 1 });
    await fixture.whenStable();
    expect(element.querySelector('qrcode')).toBeNull();
    expect(element.innerHTML).not.toContain(writeToken);
    const start = element.querySelector('section[aria-label="Receive Files"] button')!;
    expect(start.textContent.trim()).toBe('Start receiving');
    expect(start.querySelector('.p-button-icon')).toBeNull();
    await click('Start receiving');
    await fixture.whenStable();
    http.expectOne({ method: 'POST', url }).flush(null, { status: 503, statusText: 'Unavailable' });
    await fixture.whenStable();
    expect(element.textContent).toContain('Could not create a QR code');
    expect(element.querySelector('qrcode')).toBeNull();
  });
});
