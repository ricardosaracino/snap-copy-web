import { HttpEventType, HttpHeaderResponse, HttpHeaders, HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NEVER, of } from 'rxjs';
import { API_BASE_URL } from '../api/api-base-url';
import { FileResponse } from '../api/api.models';
import { StandardApi } from '../api/standard-api';
import { fileUuid } from '../api/test/sender';
import { TransferApi } from '../api/transfer-api';
import { TransferEvents } from '../transfer/transfer-events';
import { DownloadSignal, downloadSignal } from './download-signal';
import { mockBrowserDownloads } from './test/browser-download';

describe('downloadSignal', () => {
  const uuid = 'group/one';
  const listUrl = '/api/v2/download/group%2Fone';
  const photo: FileResponse = {
    uuid: fileUuid(1),
    filename: 'photo.png',
    burn: false,
    size: 100,
    expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
    thumbnailUrl: '/thumbnail/group%2Fone/' + fileUuid(1),
    thumbnailLargeUrl: '/thumbnail/large/group%2Fone/' + fileUuid(1),
  };
  const report: FileResponse = {
    uuid: fileUuid(2),
    filename: 'résumé 北.pdf',
    burn: false,
    size: 300,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    thumbnailUrl: null,
    thumbnailLargeUrl: null,
  };
  const batchFiles = Array.from({ length: 6 }, (_, index) => ({
    ...report,
    uuid: fileUuid(10 + index),
    filename: `file-${index}.txt`,
    size: 100,
  }));
  let downloads: DownloadSignal;
  let http: HttpTestingController;
  let browser: ReturnType<typeof mockBrowserDownloads>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TransferApi, useExisting: StandardApi },
      ],
    });
    browser = mockBrowserDownloads();
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function createDownloads(baseUrl = '/api/v2'): void {
    TestBed.overrideProvider(API_BASE_URL, { useValue: baseUrl });
    http = TestBed.inject(HttpTestingController);
    downloads = TestBed.runInInjectionContext(() => downloadSignal(uuid));
  }

  function loadFiles(files: FileResponse[] = [photo, report]): void {
    createDownloads();
    http.expectOne(listUrl).flush({ receipts: false, files });
  }

  const claimUrl = '/api/v2/transfer/group%2Fone/claim/' + photo.uuid;
  const token = 'c'.repeat(43);
  const claimHeader = 'X-Snap-Copy-Claim';

  const originalUrl = listUrl + '/' + photo.uuid;
  const bytes = new Blob([new Uint8Array(photo.size)]);
  const headers = {
    [claimHeader]: token,
    'X-Snap-Copy-Burn': '1',
  };

  function loadDelivery(burn: boolean) {
    TestBed.overrideProvider(TransferEvents, { useValue: { refreshes: () => NEVER } });
    createDownloads();
    http.expectOne(listUrl).flush({ files: [{ ...photo, burn }], receipts: true });
  }

  async function saveProtected() {
    downloads.download(downloads.files()[0]);
    await vi.advanceTimersByTimeAsync(0);
    http.expectNone(claimUrl);
    const read = http.expectOne({ method: 'GET', url: originalUrl });
    expect(read.request.headers.has(claimHeader)).toBe(false);
    read.flush(bytes, { headers });
    await vi.advanceTimersByTimeAsync(0);
  }

  it('confirms after browser dispatch and retries confirmation without a second download', async () => {
    vi.useFakeTimers();
    loadDelivery(true);
    browser.dispatch.mockImplementationOnce((event) => {
      expect(event.type).toBe('click');
      expect(event.cancelable).toBe(true);
      http.expectNone(claimUrl + '/confirm');
      expect(downloads.burning().size).toBe(0);
      return true;
    });
    await saveProtected();
    expect(downloads.burning().has(photo.uuid)).toBe(true);
    http.expectOne(claimUrl + '/confirm').error(new ProgressEvent('error'));
    await vi.advanceTimersByTimeAsync(250);
    const retry = http.expectOne(claimUrl + '/confirm');
    expect(retry.request.headers.get(claimHeader)).toBe(token);
    retry.flush({ burned: true });
    expect(browser.dispatch).toHaveBeenCalledOnce();
    expect(downloads.files()).toEqual([]);
    expect(downloads.burning().size).toBe(0);
    expect(downloads.burned()).toBe(1);
  });

  it('releases a burn claim when the browser download is cancelled synchronously', async () => {
    vi.useFakeTimers();
    browser.dispatch.mockReturnValueOnce(false);
    loadDelivery(true);
    await saveProtected();
    expect(browser.dispatch).toHaveBeenCalledOnce();
    http.expectNone(claimUrl + '/confirm');
    http.expectOne({ method: 'DELETE', url: claimUrl }).flush(null);
    expect(downloads.failedCount()).toBe(1);
    expect(downloads.burned()).toBe(0);
    expect(downloads.files()).toHaveLength(1);
  });

  it('releases a claim on navigation after the headers but before the body', async () => {
    vi.useFakeTimers();
    loadDelivery(true);
    downloads.downloadAll();
    await vi.advanceTimersByTimeAsync(0);
    const read = http.expectOne(originalUrl);
    read.event(new HttpHeaderResponse({ headers: new HttpHeaders(headers) }));
    downloads.changeUuid('another');
    expect(read.cancelled).toBe(true);
    const release = http.expectOne({ method: 'DELETE', url: claimUrl });
    expect(release.request.headers.get(claimHeader)).toBe(token);
    release.flush(null);
    http.expectOne('/api/v2/download/another').flush({ receipts: false, files: [] });
    expect(browser.dispatch).not.toHaveBeenCalled();
    http.expectNone(claimUrl + '/confirm');
  });

  it('releases a short read before retrying with a new claim', async () => {
    vi.useFakeTimers();
    loadDelivery(true);
    downloads.downloadAll();
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne(originalUrl).flush(new Blob(['short']), { headers });
    http.expectNone(originalUrl);
    http.expectOne({ method: 'DELETE', url: claimUrl }).flush(null);
    const replacement = 'd'.repeat(43);
    http.expectOne(originalUrl).flush(bytes, { headers: { ...headers, [claimHeader]: replacement } });
    await vi.advanceTimersByTimeAsync(0);
    const confirmation = http.expectOne(claimUrl + '/confirm');
    expect(confirmation.request.headers.get(claimHeader)).toBe(replacement);
    confirmation.flush({ burned: true });
    expect(browser.dispatch).toHaveBeenCalledOnce();
    expect(downloads.burned()).toBe(1);
  });

  it.each([{}, { ...headers, [claimHeader]: 'bad' }, { ...headers, 'X-Snap-Copy-Burn': 'bad' },
    { ...headers, 'X-Snap-Copy-Burn': '0' }])(
    'rejects a download with missing or invalid claim metadata %#', async invalid => {
      vi.useFakeTimers();
      loadDelivery(true);
      downloads.downloadAll();
      await vi.advanceTimersByTimeAsync(0);
      http.expectOne(originalUrl).flush(bytes, { headers: invalid });
      expect(browser.dispatch).not.toHaveBeenCalled();
      expect(downloads.failedCount()).toBe(1);
      http.expectNone(claimUrl + '/confirm');
    },
  );

  it('rejects an unexpected burn setting before saving and refreshes the listing', async () => {
    vi.useFakeTimers();
    loadDelivery(false);
    await saveProtected();
    expect(browser.dispatch).not.toHaveBeenCalled();
    http.expectOne({ method: 'DELETE', url: claimUrl }).flush(null);
    http.expectNone(claimUrl + '/confirm');
    TestBed.tick();
    http.expectOne(listUrl).flush({ receipts: true, files: [{ ...photo, burn: true }] });
    expect(downloads.files()[0].burn).toBe(true);
  });

  it('releases a burn claim after both local download attempts fail', async () => {
    vi.useFakeTimers();
    loadDelivery(true);
    failNextSave();
    failNextSave();
    await saveProtected();
    http.expectOne({ method: 'DELETE', url: claimUrl }).flush(null);
    http.expectNone(claimUrl + '/confirm');
    expect(downloads.failedCount()).toBe(1);
    expect(downloads.burned()).toBe(0);
    expect(browser.revoke).toHaveBeenCalledTimes(2);
  });

  it('rejects a partial response even when its length matches the listing', () => {
    loadDelivery(true);
    downloads.downloadAll();
    for (const key of ['a', 'b']) {
      const claim = key.repeat(43);
      http.expectOne(originalUrl).flush(bytes, {
        headers: { ...headers, [claimHeader]: claim }, status: 206, statusText: 'Partial Content',
      });
      const release = http.expectOne({ method: 'DELETE', url: claimUrl });
      expect(release.request.headers.get(claimHeader)).toBe(claim);
      release.flush(null);
    }
    expect(browser.saved).toEqual([]);
    http.expectNone(claimUrl + '/confirm');
    expect(downloads.failedCount()).toBe(1);
  });

  it('confirms an ordinary browser download without burning the file', () => {
    loadDelivery(false);
    downloads.downloadAll();
    http.expectOne(originalUrl).flush(bytes, { headers: { [claimHeader]: token } });
    expect(browser.names).toEqual([photo.filename]);
    const confirm = http.expectOne({ method: 'POST', url: claimUrl + '/confirm' });
    expect(confirm.request.headers.get(claimHeader)).toBe(token);
    confirm.flush({ burned: false });
    expect(downloads.downloadedCount()).toBe(1);
    expect(downloads.burned()).toBe(0);
  });

  function statuses() {
    return downloads.files().map((file) => file.status());
  }

  function failNextSave(): void {
    browser.dispatch.mockImplementationOnce(() => {
      throw new Error('Could not save the file.');
    });
  }

  it('retries a failed gallery refresh without losing selections or completed files', () => {
    loadFiles();
    downloads.setSelected(downloads.files()[0], false);
    downloads.download(downloads.files()[1]);
    downloads.refresh();
    http.expectNone(listUrl);
    http.expectOne(listUrl + '/' + report.uuid).flush(new Blob(['saved']));
    downloads.refresh();
    http.expectOne(listUrl).flush(null, { status: 503, statusText: 'Unavailable' });
    expect(downloads.error()).toBeTruthy();
    downloads.refresh();
    http.expectOne(listUrl).flush({ receipts: false, files: [photo, report, batchFiles[0]] });
    expect(downloads.error()).toBeNull();
    expect(downloads.files().map((row) => [row.selected, row.status()])).toEqual([
      [false, 'idle'], [true, 'complete'], [true, 'idle'],
    ]);
  });

  it('keeps the same gallery when a reconnect returns an identical listing', () => {
    loadFiles();
    downloads.setSelected(downloads.files()[1], false);
    const rows = downloads.files();
    downloads.refresh();
    http.expectOne(listUrl).flush({ receipts: false, files: [{ ...photo }, { ...report }] });
    expect(downloads.loading()).toBe(false);
    expect(downloads.files()).toBe(rows);
    expect(downloads.selectedCount()).toBe(1);
  });

  it('isolates selection, save results and both previews after a same-name replacement', () => {
    loadFiles([photo]);
    downloads.downloadAll();
    http.expectOne(listUrl + '/' + photo.uuid).flush(new Blob(['saved']));
    const saved = downloads.files()[0];
    expect(saved.status()).toBe('complete');
    downloads.setSelected(saved, false);
    downloads.refresh();
    const replacement = { ...photo, uuid: fileUuid(3) };
    http.expectOne(listUrl).flush({ receipts: false, files: [replacement] });

    const current = downloads.files()[0];
    expect(current.status()).toBe('idle');
    expect(current.selected).toBe(true);
    expect(current.thumbnailSrc()).toBe('/api/v2/thumbnail/group%2Fone/' + replacement.uuid);
    expect(current.thumbnailLargeSrc).toBe('/api/v2/thumbnail/large/group%2Fone/' + replacement.uuid);
    downloads.setSelected(saved, false);
    downloads.download(saved);
    expect(downloads.selectedCount()).toBe(1);
    http.expectNone(() => true);
    downloads.download(current);
    http.expectOne(listUrl + '/' + replacement.uuid).flush(new Blob(['new']));
    expect(downloads.downloadedCount()).toBe(1);
  });

  it('updates progress and results without rebuilding the running batch rows', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.downloadAll('sequential');
    const rows = downloads.files();
    expect(statuses()).toEqual(['active', 'queued']);

    http.expectOne(listUrl + '/' + photo.uuid).flush(new Blob(['photo']));
    expect(downloads.files()).toBe(rows);
    expect(statuses()).toEqual(['complete', 'active']);
    expect(downloads.downloadedCount()).toBe(1);

    http.expectOne(listUrl + '/' + report.uuid).flush(new Blob(['report']));
    vi.advanceTimersByTime(1_500);
    expect(downloads.files()).toBe(rows);
    expect(statuses()).toEqual(['complete', 'complete']);
    expect(downloads.downloadedCount()).toBe(2);
  });

  it('reuses unchanged rows in server order and refreshes replaced file metadata', () => {
    loadFiles();
    downloads.setSelected(downloads.files()[1], false);
    const [original, kept] = downloads.files();
    downloads.refresh();
    http.expectOne(listUrl).flush({ receipts: false, files: [report, { ...photo, thumbnailUrl: null }] });
    const [first, replaced] = downloads.files();
    expect(first).toBe(kept);
    expect(first.selected).toBe(false);
    expect(replaced).not.toBe(original);
    expect(replaced.thumbnailSrc()).toBeNull();
  });

  it('downloads three files at a time by default and saves in response order', () => {
    loadFiles(batchFiles);
    const [first, second, third, fourth, fifth, ignored] = batchFiles;
    expect(downloads.activeAction()).toBeNull();
    downloads.setSelected(downloads.files()[5], false);
    downloads.downloadAll();
    downloads.downloadAll('sequential');
    expect(downloads.activeAction()).toBe('async');
    const active = http.match(() => true);
    expect(active.map((request) => request.request.url)).toEqual(
      [first, second, third].map((file) => `${listUrl}/${file.uuid}`),
    );
    active[2].flush(new Blob(['third']));
    expect(browser.names).toEqual([third.filename]);
    expect(downloads.progress()).toBe(20);
    const next = http.expectOne(`${listUrl}/${fourth.uuid}`);
    http.expectNone(() => true);
    active[0].flush(new Blob(['first']));
    http.expectOne(`${listUrl}/${fifth.uuid}`).flush(new Blob(['fifth']));
    next.flush(new Blob(['fourth']));
    active[1].flush(new Blob(['second']));
    expect(browser.names).toEqual(
      [third, first, fifth, fourth, second].map((file) => file.filename),
    );
    expect(downloads.files().map((file) => file.uuid)).toEqual(batchFiles.map((file) => file.uuid));
    expect(downloads.downloadedCount()).toBe(5);
    expect(downloads.progress()).toBe(100);
    expect(downloads.queuing()).toBe(false);
    http.expectNone(`${listUrl}/${ignored.uuid}`);
    expect(downloads.activeAction()).toBeNull();
  });

  it('paces eleven fast responses so the browser receives every save request exactly once', () => {
    vi.useFakeTimers();
    const files = Array.from({ length: 11 }, (_, index) => ({
      ...report,
      uuid: fileUuid(20 + index),
      filename: `fast-${index}.txt`,
    }));
    loadFiles(files);
    downloads.downloadAll();
    for (const file of files.slice(0, 9)) {
      http.expectOne(`${listUrl}/${file.uuid}`).flush(new Blob([file.filename]));
    }
    http.expectNone(() => true);
    expect(browser.saved).toHaveLength(6);
    expect(downloads.downloadedCount()).toBe(6);
    expect(downloads.queuing()).toBe(true);
    expect(downloads.progress()).toBeLessThan(100);
    vi.advanceTimersByTime(1_000);
    expect(browser.saved).toHaveLength(6);
    vi.advanceTimersByTime(100);
    expect(browser.saved).toHaveLength(9);
    for (const file of files.slice(9)) {
      http.expectOne(`${listUrl}/${file.uuid}`).flush(new Blob([file.filename]));
    }
    expect(browser.names).toEqual(files.map((file) => file.filename));
    expect(downloads.downloadedCount()).toBe(11);
    expect(downloads.progress()).toBe(100);
    expect(downloads.queuing()).toBe(false);
  });

  it('shares the save limit across batches and cancels pending saves on navigation', () => {
    vi.useFakeTimers();
    loadFiles(batchFiles);
    downloads.downloadAll();
    for (const file of batchFiles) {
      http.expectOne(`${listUrl}/${file.uuid}`).flush(new Blob([file.filename]));
    }
    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${batchFiles[0].uuid}`).flush(new Blob(['repeat']));
    expect(downloads.queuing()).toBe(true);
    expect(browser.saved).toHaveLength(6);
    downloads.changeUuid('another');
    http.expectOne('/api/v2/download/another').flush({ receipts: false, files: [] });
    vi.advanceTimersByTime(2_000);
    expect(browser.saved).toHaveLength(6);
    expect(downloads.queuing()).toBe(false);
  });

  it('keeps a retry in its async slot and cancels all active and waiting files on exit', () => {
    loadFiles(batchFiles);
    downloads.downloadAll();
    const [first, second, third, fourth] = batchFiles;
    const image = http.expectOne(`${listUrl}/${first.uuid}`);
    const pending = http.expectOne(`${listUrl}/${second.uuid}`);
    http.expectOne(`${listUrl}/${third.uuid}`).error(new ProgressEvent('error'));
    const retry = http.expectOne(`${listUrl}/${third.uuid}`);
    http.expectNone(() => true);
    retry.error(new ProgressEvent('error'));
    expect(downloads.files()[0].uuid).toBe(third.uuid);
    expect(downloads.files()[0].status()).toBe('failed');
    const next = http.expectOne(`${listUrl}/${fourth.uuid}`);
    TestBed.resetTestingModule();
    expect([image, pending, next].every((request) => request.cancelled)).toBe(true);
    expect(downloads.queuing()).toBe(false);
    expect(browser.saved).toEqual([]);
    http.expectNone(() => true);
  });

  it('dispatches the remaining file in a sequential batch without another prompt', () => {
    loadFiles();
    downloads.download(downloads.files()[0]);
    http.expectOne(originalUrl).flush(new Blob(['image']));
    downloads.downloadAll('sequential');
    http.expectOne(listUrl + '/' + report.uuid).flush(new Blob(['report']));
    expect(browser.names).toEqual([photo.filename, report.filename]);
  });

  it('updates rows sharing a deadline together and preserves later selections', () => {
    vi.useFakeTimers();
    const early = new Date(Date.now() + 100).toISOString();
    const late = new Date(Date.now() + 500).toISOString();
    loadFiles(batchFiles.slice(0, 4).map((file, index) => ({
      ...file,
      expiresAt: index < 2 ? early : late,
    })));
    downloads.setSelected(downloads.files()[3], false);
    const current = downloads.files();
    vi.advanceTimersByTime(100);

    expect(downloads.files().map((file) => file.expired)).toEqual([true, true, false, false]);
    expect(downloads.files().map((file) => file.selected)).toEqual([false, false, true, false]);
    expect(downloads.files()[2]).toBe(current[2]);
    expect(downloads.expiredCount()).toBe(2);
    expect(downloads.selectedCount()).toBe(1);
    expect(downloads.canDownloadAll()).toBe(true);

    vi.advanceTimersByTime(400);
    expect(downloads.expiredCount()).toBe(4);
    expect(downloads.selectedCount()).toBe(0);
    expect(downloads.canDownloadAll()).toBe(false);
    http.expectNone(() => true);
  });

  it('skips expired queued files and finishes the download already in progress', () => {
    vi.useFakeTimers();
    const expiresAt = new Date(Date.now() + 100).toISOString();
    loadFiles([{ ...photo, expiresAt }, { ...report, expiresAt }]);
    const original = downloads.files()[0];
    downloads.downloadAll('sequential');
    const active = http.expectOne(listUrl + '/' + photo.uuid);
    vi.advanceTimersByTime(100);
    expect(downloads.expiredCount()).toBe(2);
    expect(downloads.selectedCount()).toBe(0);
    active.flush(new Blob(['photo']));
    vi.advanceTimersByTime(1_000);
    expect(browser.names).toEqual([photo.filename]);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.failedCount()).toBe(0);
    downloads.setSelected(original, true);
    downloads.download(original);
    downloads.downloadAll();
    downloads.retryFailed();
    http.expectNone(() => true);
  });

  it('checks the time on retry and on returning from a background tab', () => {
    vi.useFakeTimers();
    const expiresAt = new Date(Date.now() + 500).toISOString();
    loadFiles([{ ...photo, expiresAt }, report]);
    downloads.download(downloads.files()[0]);
    vi.setSystemTime(Date.now() + 500);
    http.expectOne(listUrl + '/' + photo.uuid).error(new ProgressEvent('error'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(downloads.files()[0].expired).toBe(true);
    expect(downloads.selectedCount()).toBe(1);
    expect(downloads.failedCount()).toBe(0);
    downloads.retryFailed();
    http.expectNone(() => true);
  });

  it('loads immediately once, preserves server order and names, and does not download file bytes', () => {
    createDownloads();
    expect(downloads.loading()).toBe(true);
    expect(downloads.downloadedCount()).toBe(0);
    expect(downloads.failedCount()).toBe(0);
    expect(downloads.error()).toBeNull();
    const request = http.expectOne(listUrl);
    expect(request.request.method).toBe('GET');
    request.flush({ receipts: false, files: [report, photo] });

    expect(downloads.files().map((file) => file.filename)).toEqual([
      report.filename,
      photo.filename,
    ]);
    expect(downloads.files()[1].uuid).toBe(photo.uuid);
    expect(downloads.files().map((file) => file.size)).toEqual([report.size, photo.size]);
    expect(downloads.files().map((file) => file.expiresAt)).toEqual([
      report.expiresAt,
      photo.expiresAt,
    ]);
    expect(downloads.files().map((file) => file.selected)).toEqual([true, true]);
    expect(downloads.selectedCount()).toBe(2);
    expect(statuses()).toEqual(['idle', 'idle']);
    expect(downloads.loading()).toBe(false);
    TestBed.tick();
    http.expectNone(() => true);
  });

  it.each([
    { baseUrl: '/api/v2', prefix: '/api/v2' },
    { baseUrl: '/gateway///', prefix: '/gateway' },
    { baseUrl: '', prefix: '' },
    { baseUrl: '/', prefix: '' },
    { baseUrl: 'https://files.example.test/api/', prefix: 'https://files.example.test/api' },
  ])('resolves thumbnails through the configured API mount: $baseUrl', ({ baseUrl, prefix }) => {
    createDownloads(baseUrl);
    http.expectOne(`${prefix}/download/group%2Fone`).flush({ receipts: false, files: [photo, report] });

    expect(downloads.files()[0].thumbnailSrc()).toBe(`${prefix}${photo.thumbnailUrl}`);
    expect(downloads.files()[0].thumbnailLargeSrc).toBe(`${prefix}${photo.thumbnailLargeUrl}`);
    expect(downloads.files()[1].thumbnailSrc()).toBeNull();
    expect(downloads.files()[1].thumbnailLargeSrc).toBeNull();
  });

  it('loads an empty list without an error', () => {
    loadFiles([]);
    expect(downloads.files()).toEqual([]);
    expect(downloads.loading()).toBe(false);
    expect(downloads.error()).toBeNull();
    expect(downloads.progress()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    downloads.downloadAll();
    downloads.retryFailed();
    http.expectNone(() => true);
  });

  it('retries only failed files from top to bottom after the active batch finishes', () => {
    vi.useFakeTimers();
    const [first, second, third] = batchFiles;
    loadFiles([first, second, third]);
    downloads.retryFailed();
    http.expectNone(() => true);
    downloads.downloadAll('sequential');

    http.expectOne(`${listUrl}/${first.uuid}`).error(new ProgressEvent('error'));
    expect(downloads.failedCount()).toBe(0);
    http.expectOne(`${listUrl}/${first.uuid}`).error(new ProgressEvent('error'));
    expect(downloads.failedCount()).toBe(1);
    downloads.retryFailed();
    expect(downloads.failedCount()).toBe(1);
    http.expectOne(`${listUrl}/${second.uuid}`).flush(new Blob(['second']));
    vi.advanceTimersByTime(1_000);
    http.expectOne(`${listUrl}/${third.uuid}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${third.uuid}`).error(new ProgressEvent('error'));
    expect(downloads.failedCount()).toBe(2);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.downloadedCount()).toBe(1);
    expect(downloads.files().map((file) => file.uuid)).toEqual([
      third.uuid,
      first.uuid,
      second.uuid,
    ]);

    downloads.retryFailed();
    expect(downloads.downloadedCount()).toBe(1);
    expect(downloads.failedCount()).toBe(0);
    expect(
      downloads.files().find((file) => file.uuid === second.uuid)?.status(),
    ).toBe('complete');
    expect(downloads.queuing()).toBe(true);
    expect(downloads.progress()).toBe(0);
    downloads.retryFailed();
    http.expectOne(`${listUrl}/${third.uuid}`).error(new ProgressEvent('error'));
    expect(downloads.failedCount()).toBe(0);
    http.expectOne(`${listUrl}/${third.uuid}`).flush(new Blob(['third']));
    expect(downloads.progress()).toBe(50);
    vi.advanceTimersByTime(1_500);
    http.expectOne(`${listUrl}/${first.uuid}`).flush(new Blob(['first']));

    expect(downloads.failedCount()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.progress()).toBe(100);
    expect(downloads.downloadedCount()).toBe(3);
    expect(browser.names).toEqual([
      second.filename,
      third.filename,
      first.filename,
    ]);
    expect(statuses()).toEqual(['complete', 'complete', 'complete']);
    downloads.retryFailed();
    http.expectNone(() => true);
  });

  it('downloads a single-file list once', () => {
    loadFiles([report]);
    downloads.downloadAll();
    const request = http.expectOne(`${listUrl}/${report.uuid}`);
    expect(downloads.queuing()).toBe(true);

    request.flush(new Blob(['report']));

    expect(browser.names).toEqual([report.filename]);
    expect(downloads.progress()).toBe(100);
    expect(downloads.queuing()).toBe(false);
    http.expectNone(() => true);
  });

  it('skips ignored files and weights batch progress only by the selected files', () => {
    vi.useFakeTimers();
    const last = batchFiles[0];
    loadFiles([photo, report, last]);
    const ignored = downloads.files()[1];
    downloads.setSelected(ignored, false);
    expect(downloads.selectedCount()).toBe(2);

    downloads.download(ignored);
    http.expectNone(() => true);
    downloads.downloadAll();
    const firstRequest = http.expectOne(`${listUrl}/${photo.uuid}`);
    firstRequest.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    expect(downloads.progress()).toBe(25);
    firstRequest.flush(new Blob(['photo']));
    expect(downloads.progress()).toBe(50);
    vi.advanceTimersByTime(1_500);
    http.expectOne(`${listUrl}/${last.uuid}`).flush(new Blob(['last']));
    vi.advanceTimersByTime(1_000);

    expect(browser.names).toEqual([photo.filename, last.filename]);
    expect(downloads.progress()).toBe(100);
    expect(downloads.downloadedCount()).toBe(2);
    expect(downloads.failedCount()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.files()[1].selected).toBe(false);
    expect(downloads.files()[1].status()).toBe('idle');
    http.expectNone(() => true);
  });

  it('does nothing when all files are ignored and allows selecting them again', () => {
    loadFiles([photo]);
    const file = downloads.files()[0];
    downloads.setSelected(file, false);
    downloads.download(file);
    downloads.downloadAll();
    downloads.retryFailed();

    expect(downloads.selectedCount()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.progress()).toBe(0);
    expect(downloads.downloadedCount()).toBe(0);
    http.expectNone(() => true);

    downloads.setSelected(file, true);
    downloads.download(file);
    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['photo']));
    expect(downloads.selectedCount()).toBe(1);
    expect(browser.names).toEqual([photo.filename]);
    expect(downloads.progress()).toBe(100);
  });

  it('keeps selection fixed while fetching the next file', () => {
    vi.useFakeTimers();
    loadFiles([photo, report, batchFiles[0]]);
    const [first, second, ignored] = downloads.files();
    downloads.setSelected(ignored, false);
    downloads.downloadAll('sequential');
    downloads.setSelected(first, false);
    downloads.setSelected(second, false);
    downloads.setSelected(ignored, true);
    expect(downloads.files().map((file) => file.selected)).toEqual([true, true, false]);

    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['photo']));
    downloads.setSelected(first, false);
    downloads.setSelected(second, false);
    downloads.setSelected(ignored, true);
    expect(downloads.files().map((file) => file.selected)).toEqual([true, true, false]);
    vi.advanceTimersByTime(1_500);
    http.expectOne(`${listUrl}/${report.uuid}`).flush(new Blob(['report']));
    downloads.setSelected(first, false);
    downloads.setSelected(ignored, true);
    expect(downloads.files().map((file) => file.selected)).toEqual([false, true, true]);
    expect(browser.names).toEqual([photo.filename, report.filename]);
    http.expectNone(() => true);
  });

  it('skips ignored failures on retry and restores them when selected again', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.downloadAll('sequential');
    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    vi.advanceTimersByTime(1_000);
    http.expectOne(`${listUrl}/${report.uuid}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${report.uuid}`).error(new ProgressEvent('error'));
    expect(downloads.failedCount()).toBe(2);

    const ignored = downloads.files().find((file) => file.uuid === photo.uuid)!;
    downloads.setSelected(ignored, false);
    expect(downloads.failedCount()).toBe(1);
    downloads.retryFailed();
    http.expectOne(`${listUrl}/${report.uuid}`).flush(new Blob(['report']));
    vi.advanceTimersByTime(1_000);
    expect(downloads.failedCount()).toBe(0);
    expect(downloads.progress()).toBe(100);
    expect(browser.names).toEqual([report.filename]);
    http.expectNone(() => true);

    downloads.setSelected(ignored, true);
    expect(downloads.failedCount()).toBe(1);
    downloads.retryFailed();
    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['photo']));
    expect(downloads.failedCount()).toBe(0);
    expect(browser.names).toEqual([report.filename, photo.filename]);
  });

  it('reports a loading error and accepts only one manual retry at a time', () => {
    createDownloads();
    http.expectOne(listUrl).flush({}, { status: 500, statusText: 'Server Error' });
    expect(downloads.files()).toEqual([]);
    expect(downloads.loading()).toBe(false);
    expect(downloads.error()).toBe('Could not load the file list.');
    TestBed.tick();
    http.expectNone(() => true);

    downloads.load();
    downloads.load();
    expect(downloads.loading()).toBe(true);
    expect(downloads.error()).toBeNull();
    http.expectOne(listUrl).flush({ receipts: false, files: [photo] });
    expect(downloads.files()).toHaveLength(1);
    expect(downloads.loading()).toBe(false);

    downloads.setSelected(downloads.files()[0], false);
    downloads.load();
    http.expectNone(() => true);
    expect(downloads.selectedCount()).toBe(0);
  });

  it('recovers from an unusable response without leaving the list loading', () => {
    createDownloads();
    http.expectOne(listUrl).flush({ receipts: false, files: [photo, photo] });
    expect(downloads.loading()).toBe(false);
    expect(downloads.files()).toEqual([]);
    expect(downloads.error()).toBeTruthy();

    downloads.load();
    http.expectOne(listUrl).flush({ receipts: false, files: [photo, report] });
    expect(downloads.error()).toBeNull();
    expect(downloads.selectedCount()).toBe(2);
  });

  it('cancels the list request when destroyed', () => {
    createDownloads();
    const request = http.expectOne(listUrl);
    TestBed.resetTestingModule();

    expect(request.cancelled).toBe(true);
    expect(downloads.files()).toEqual([]);
    http.expectNone(() => true);
  });

  it('queues individual downloads one at a time and ignores duplicate clicks', () => {
    vi.useFakeTimers({ now: new Date().setMilliseconds(600) });
    loadFiles();
    downloads.download(downloads.files()[0]);
    downloads.download(downloads.files()[0]);
    downloads.download(downloads.files()[1]);

    const imageRequest = http.expectOne(`${listUrl}/${photo.uuid}`);
    vi.advanceTimersByTime(5_000);
    http.expectNone(() => true);
    expect(statuses()).toEqual(['active', 'queued']);
    imageRequest.flush(new Blob(['image']));
    expect(statuses()).toEqual(['complete', 'active']);
    const reportRequest = http.expectOne(`${listUrl}/${report.uuid}`);
    reportRequest.flush(new Blob(['report']));
    vi.advanceTimersByTime(399);
    expect(browser.saved).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(statuses()).toEqual(['complete', 'complete']);
    expect(browser.names).toEqual([photo.filename, report.filename]);
  });

  it.each([
    [0, 1_000],
    [749, 251],
    [950, 1_050],
  ])('accounts for browser write time at %i ms into the second', (start, wait) => {
    vi.useFakeTimers({ now: new Date().setMilliseconds(start) });
    loadFiles();
    downloads.downloadAll('sequential');
    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['photo']));
    const second = http.expectOne(`${listUrl}/${report.uuid}`);
    vi.advanceTimersByTime(200);
    second.flush(new Blob(['report']));
    vi.advanceTimersByTime(wait - 201);
    expect(browser.names).toEqual([photo.filename]);
    vi.advanceTimersByTime(1);
    expect(browser.names).toEqual([photo.filename, report.filename]);
    expect(downloads.queuing()).toBe(false);
  });

  it('discards active and waiting downloads when the page switches transfers', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.download(downloads.files()[0]);
    downloads.download(downloads.files()[1]);
    const active = http.expectOne(`${listUrl}/${photo.uuid}`);
    http.expectNone(() => true);

    downloads.changeUuid('another');
    expect(active.cancelled).toBe(true);
    const next = '/api/v2/download/another';
    http.expectOne(next).flush({ receipts: false, files: [batchFiles[0]] });
    downloads.downloadAll();
    http.expectOne(`${next}/${batchFiles[0].uuid}`).flush(new Blob(['new']));
    vi.advanceTimersByTime(2_000);
    http.expectNone(() => true);
    expect(browser.names).toEqual([batchFiles[0].filename]);
  });

  it('blends file count and size and waits for final responses before reaching 100%', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.downloadAll('sequential');
    expect(downloads.progress()).toBe(0);
    expect(downloads.queuing()).toBe(true);
    const imageRequest = http.expectOne(`${listUrl}/${photo.uuid}`);
    http.expectNone(`${listUrl}/${report.uuid}`);
    imageRequest.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    expect(downloads.progress()).toBe(19);
    expect(browser.saved).toEqual([]);

    imageRequest.flush(new Blob(['image']));
    expect(downloads.progress()).toBe(38);
    expect(downloads.queuing()).toBe(true);
    vi.advanceTimersByTime(1_500);
    const reportRequest = http.expectOne(`${listUrl}/${report.uuid}`);
    reportRequest.event({ type: HttpEventType.DownloadProgress, loaded: 150, total: 300 });
    expect(downloads.progress()).toBe(69);
    reportRequest.event({ type: HttpEventType.DownloadProgress, loaded: 300, total: 300 });
    expect(downloads.progress()).toBe(99);
    expect(browser.names).toEqual([photo.filename]);
    expect(statuses()).toEqual(['complete', 'active']);

    reportRequest.flush(new Blob(['report']));
    expect(downloads.progress()).toBe(100);
    expect(downloads.queuing()).toBe(false);
    expect(browser.names).toEqual([photo.filename, report.filename]);
    expect(statuses()).toEqual(['complete', 'complete']);
  });

  it('retains completed files when a batch retries an unsuccessful individual download', () => {
    loadFiles();
    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['photo']));
    expect(statuses()).toEqual(['complete', 'idle']);

    downloads.download(downloads.files()[1]);
    expect(downloads.downloadedCount()).toBe(1);
    expect(statuses()).toEqual(['complete', 'active']);
    http.expectOne(`${listUrl}/${report.uuid}`).flush(new Blob(['report']));
    expect(statuses()).toEqual(['complete', 'complete']);

    downloads.download(downloads.files()[0]);
    expect(statuses()).toEqual(['active', 'complete']);
    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    expect(statuses()).toEqual(['failed', 'complete']);

    downloads.downloadAll();
    expect(statuses()).toEqual(['active', 'complete']);
    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['photo again']));
    expect(downloads.queuing()).toBe(false);
    expect(statuses()).toEqual(['complete', 'complete']);
    expect(browser.names).toEqual([
      photo.filename,
      report.filename,
      photo.filename,
    ]);
    downloads.downloadAll();
    http.expectNone(() => true);
  });

  it('skips the remaining wait when a transfer crosses the next save boundary', () => {
    vi.useFakeTimers();
    loadFiles(batchFiles);
    const displayedOrder = batchFiles.map((file) => file.filename);
    downloads.downloadAll('sequential');
    expect(statuses()).toEqual(batchFiles.map((_, index) => index === 0 ? 'active' : 'queued'));
    expect(downloads.files().map((file) => file.filename)).toEqual(displayedOrder);
    downloads.downloadAll();
    downloads.download(downloads.files()[3]);

    for (const [index, file] of batchFiles.entries()) {
      const request = http.expectOne(`${listUrl}/${file.uuid}`);
      expect(
        downloads
          .files()
          .filter((entry) => entry.status() === 'active')
          .map((entry) => entry.uuid),
      ).toEqual([file.uuid]);
      vi.advanceTimersByTime(1_500);
      http.expectNone(() => true);
      request.flush(new Blob(['file']));
      expect(browser.saved).toHaveLength(index + 1);
      expect(downloads.files().map((file) => file.filename)).toEqual(displayedOrder);

      if (index < batchFiles.length - 1) {
        expect(downloads.queuing()).toBe(true);
        expect(downloads.files()[index + 1].status()).toBe('active');
      }
    }
    expect(browser.names).toEqual(displayedOrder);
    expect(downloads.progress()).toBe(100);
    expect(downloads.queuing()).toBe(false);
  });

  it('preserves the active batch order when a failed row moves to the top', () => {
    vi.useFakeTimers();
    const [first, second, third, fourth] = batchFiles;
    loadFiles([first, second, third, fourth]);
    downloads.downloadAll('sequential');
    http.expectOne(`${listUrl}/${first.uuid}`).flush(new Blob(['first']));
    vi.advanceTimersByTime(1_000);
    http.expectOne(`${listUrl}/${second.uuid}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${second.uuid}`).error(new ProgressEvent('error'));

    expect(downloads.files().map((file) => file.uuid)).toEqual([
      second.uuid,
      first.uuid,
      third.uuid,
      fourth.uuid,
    ]);
    http.expectOne(`${listUrl}/${third.uuid}`).flush(new Blob(['third']));
    vi.advanceTimersByTime(1_500);
    http.expectOne(`${listUrl}/${fourth.uuid}`).flush(new Blob(['fourth']));

    expect(browser.names).toEqual([
      first.filename,
      third.filename,
      fourth.filename,
    ]);
    expect(downloads.failedCount()).toBe(1);
    expect(downloads.downloadedCount()).toBe(3);
    expect(downloads.queuing()).toBe(false);
    http.expectNone(() => true);
  });

  it.each(['HTTP error', 'missing body'])(
    'retries a %s immediately without advancing the queue or reporting failure',
    (failure) => {
      vi.useFakeTimers();
      loadFiles([report, photo]);
      downloads.downloadAll('sequential');
      const failed = http.expectOne(`${listUrl}/${report.uuid}`);
      failed.event({ type: HttpEventType.DownloadProgress, loaded: 150, total: 300 });
      expect(downloads.progress()).toBe(31);

      if (failure === 'HTTP error') {
        failed.error(new ProgressEvent('error'));
      } else {
        failed.flush(null);
      }

      const retry = http.expectOne(`${listUrl}/${report.uuid}`);
      http.expectNone(() => true);
      expect(downloads.progress()).toBe(0);
      expect(downloads.queuing()).toBe(true);
      expect(statuses()).toEqual(['active', 'queued']);
      expect(downloads.files().map((file) => file.filename)).toEqual([
        report.filename,
        photo.filename,
      ]);
      expect(browser.saved).toEqual([]);

      retry.event({ type: HttpEventType.DownloadProgress, loaded: 150, total: 300 });
      expect(downloads.progress()).toBe(31);
      retry.flush(new Blob(['report']));
      expect(downloads.progress()).toBe(63);
      expect(statuses()).toEqual(['complete', 'active']);
      expect(browser.names).toEqual([report.filename]);
      vi.advanceTimersByTime(1_500);
      http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['photo']));

      expect(downloads.progress()).toBe(100);
      expect(downloads.queuing()).toBe(false);
      expect(browser.names).toEqual([report.filename, photo.filename]);
      expect(downloads.downloadedCount()).toBe(2);
      http.expectNone(() => true);
    },
  );

  it.each(['HTTP error', 'save error'])(
    'starts the next download immediately after a %s without reserving a save time',
    (failure) => {
      vi.useFakeTimers();
      loadFiles([report, photo]);
      downloads.downloadAll('sequential');
      const failed = http.expectOne(`${listUrl}/${report.uuid}`);
      failed.event({ type: HttpEventType.DownloadProgress, loaded: 150, total: 300 });
      if (failure === 'HTTP error') {
        failed.error(new ProgressEvent('error'));
        http.expectOne(`${listUrl}/${report.uuid}`).error(new ProgressEvent('error'));
      } else {
        failNextSave();
        failNextSave();
        failed.flush(new Blob(['report']));
      }

      expect(downloads.files().map((file) => file.uuid)).toEqual([
        report.uuid,
        photo.uuid,
      ]);
      expect(downloads.files()[0].status()).toBe('failed');
      expect(downloads.error()).toBeNull();
      expect(downloads.queuing()).toBe(true);
      expect(browser.saved).toEqual([]);

      expect(statuses()).toEqual(['failed', 'active']);
      http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['image']));
      expect(browser.names).toEqual([photo.filename]);
      expect(downloads.progress()).toBe(38);
      expect(downloads.queuing()).toBe(false);
      expect(downloads.downloadedCount()).toBe(1);
      expect(statuses()).toEqual(['failed', 'complete']);
    },
  );

  it('uses current event totals, falls back to listed sizes, and clamps progress', () => {
    loadFiles([report]);
    downloads.download(downloads.files()[0]);
    const request = http.expectOne(`${listUrl}/${report.uuid}`);
    request.event({ type: HttpEventType.DownloadProgress, loaded: 150, total: 600 });
    expect(downloads.progress()).toBe(25);
    request.event({ type: HttpEventType.DownloadProgress, loaded: 150 });
    expect(downloads.progress()).toBe(50);
    request.event({ type: HttpEventType.DownloadProgress, loaded: 225, total: 0 });
    expect(downloads.progress()).toBe(75);
    request.event({ type: HttpEventType.DownloadProgress, loaded: -10 });
    expect(downloads.progress()).toBe(0);
    request.event({ type: HttpEventType.DownloadProgress, loaded: 450 });
    expect(downloads.progress()).toBe(99);
    request.flush(new Blob(['report']));
    expect(downloads.progress()).toBe(100);
  });

  it('includes queued downloads in progress, ignores busy clicks and resets from idle', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.download(downloads.files()[0]);
    const imageRequest = http.expectOne(`${listUrl}/${photo.uuid}`);
    imageRequest.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    expect(downloads.progress()).toBe(50);
    downloads.download(downloads.files()[1]);
    expect(downloads.progress()).toBe(19);

    downloads.downloadAll();
    downloads.download(downloads.files()[0]);
    downloads.download(downloads.files()[1]);
    http.expectNone(() => true);
    expect(downloads.progress()).toBe(19);

    imageRequest.flush(new Blob(['image']));
    expect(downloads.progress()).toBe(38);
    vi.advanceTimersByTime(1_500);
    http.expectOne(`${listUrl}/${report.uuid}`).flush(new Blob(['report']));
    expect(downloads.progress()).toBe(100);

    downloads.download(downloads.files()[1]);
    expect(downloads.progress()).toBe(0);
    http.expectOne(`${listUrl}/${report.uuid}`).flush(new Blob(['report again']));
    expect(downloads.progress()).toBe(100);
    expect(browser.saved).toHaveLength(3);
  });

  it('registers every Download all transfer before synchronous responses can complete', () => {
    vi.useFakeTimers({ now: new Date().setMilliseconds(0) });
    loadFiles();
    const progressAtStart: number[] = [];
    const download = vi.spyOn(TestBed.inject(TransferApi), 'downloadFileEvents').mockImplementation(() => {
      progressAtStart.push(downloads.progress());
      return of(new HttpResponse({ body: new Blob(['file']) }));
    });

    downloads.downloadAll('sequential');

    expect(download).toHaveBeenCalledTimes(2);
    expect(progressAtStart).toEqual([0, 38]);
    expect(browser.names).toEqual([photo.filename]);
    expect(downloads.progress()).toBe(38);
    expect(downloads.queuing()).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(downloads.progress()).toBe(100);
    expect(downloads.queuing()).toBe(false);
    expect(browser.names).toEqual([photo.filename, report.filename]);
    http.expectNone(() => true);
  });

  it('queues a repeated download behind the entire active batch', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.downloadAll('sequential');
    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['image']));
    vi.advanceTimersByTime(1_500);
    const reportRequest = http.expectOne(`${listUrl}/${report.uuid}`);
    expect(downloads.progress()).toBe(38);

    downloads.download(downloads.files()[0]);
    expect(downloads.progress()).toBe(27);
    http.expectNone(() => true);
    reportRequest.flush(new Blob(['report']));
    expect(downloads.progress()).toBe(73);
    vi.advanceTimersByTime(1_500);
    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['image again']));
    expect(downloads.progress()).toBe(100);
    expect(browser.names).toEqual([
      photo.filename,
      report.filename,
      photo.filename,
    ]);
  });

  it('clears failed progress and replaces the failed contribution when retrying', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.download(downloads.files()[0]);
    downloads.download(downloads.files()[1]);
    const failed = http.expectOne(`${listUrl}/${photo.uuid}`);
    failed.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    expect(downloads.progress()).toBe(19);
    failed.error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    expect(downloads.progress()).toBe(0);
    vi.advanceTimersByTime(1_000);
    const active = http.expectOne(`${listUrl}/${report.uuid}`);
    active.event({ type: HttpEventType.DownloadProgress, loaded: 60, total: 300 });
    expect(downloads.progress()).toBe(13);

    downloads.download(downloads.files()[0]);
    http.expectNone(() => true);
    expect(downloads.progress()).toBe(13);
    expect(downloads.files()[0].status()).toBe('queued');
    active.flush(new Blob(['report']));
    vi.advanceTimersByTime(1_000);
    const retry = http.expectOne(`${listUrl}/${photo.uuid}`);
    retry.event({ type: HttpEventType.DownloadProgress, loaded: 80, total: 100 });
    expect(downloads.progress()).toBe(93);
    retry.error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    expect(downloads.progress()).toBe(63);
    expect(downloads.queuing()).toBe(false);

    downloads.download(downloads.files()[0]);
    expect(downloads.progress()).toBe(0);
    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['image']));
    expect(downloads.progress()).toBe(100);
    expect(browser.names).toEqual([report.filename, photo.filename]);
  });

  it('weights empty files equally and waits for their responses', () => {
    vi.useFakeTimers();
    loadFiles([
      { ...photo, size: 0 },
      { ...report, size: 0 },
    ]);
    downloads.downloadAll();
    const imageRequest = http.expectOne(`${listUrl}/${photo.uuid}`);
    imageRequest.event({ type: HttpEventType.DownloadProgress, loaded: 0, total: 0 });
    expect(downloads.progress()).toBe(0);
    imageRequest.flush(new Blob([]));
    expect(downloads.progress()).toBe(50);
    vi.advanceTimersByTime(1_500);
    const reportRequest = http.expectOne(`${listUrl}/${report.uuid}`);
    reportRequest.flush(new Blob([]));
    expect(downloads.progress()).toBe(100);
    expect(browser.saved).toHaveLength(2);
  });

  it.each([
    { disposition: null, filename: report.filename },
    { disposition: 'attachment; filename=report.pdf', filename: 'report.pdf' },
    { disposition: 'attachment; filename="report; final.pdf"', filename: 'report; final.pdf' },
    {
      disposition: 'attachment; filename="part; filename*=UTF-8\'\'other.pdf"',
      filename: 'part; filename*=UTF-8\'\'other.pdf',
    },
    { disposition: 'attachment; filename="report\\"s.pdf"', filename: 'report"s.pdf' },
    {
      disposition:
        'attachment; filename=report.pdf; filename*=UTF-8\'\'r%C3%A9sum%C3%A9%20%E5%8C%97.pdf',
      filename: report.filename,
    },
    { disposition: 'attachment; filename*=UTF-8\'en\'%F0%9F%98%80.txt', filename: '😀.txt' },
    { disposition: 'attachment; filename=plain.pdf; filename*=UTF-8\'\'%ZZ', filename: 'plain.pdf' },
    { disposition: 'attachment; filename*=UTF-8\'\'%ZZ', filename: report.filename },
    { disposition: 'attachment; filename=""', filename: report.filename },
  ])(
    'saves with the attachment filename or listed fallback: $disposition',
    ({ disposition, filename }) => {
      loadFiles([report]);
      downloads.download(downloads.files()[0]);
      const bytes = new Blob(['report'], { type: 'application/octet-stream' });
      http.expectOne(`${listUrl}/${report.uuid}`).flush(bytes, {
        headers: disposition ? { 'Content-Disposition': disposition } : {},
      });

      expect(browser.create).toHaveBeenCalledWith(bytes);
      expect(browser.saved).toEqual([{ filename, href: 'blob:download-1', connected: true }]);
      expect(document.querySelector('a[download]')).toBeNull();
    },
  );

  it('saves a zero-byte file', () => {
    loadFiles([{ ...report, size: 0 }]);
    downloads.download(downloads.files()[0]);
    const bytes = new Blob([]);
    http.expectOne(`${listUrl}/${report.uuid}`).flush(bytes);

    expect(browser.create).toHaveBeenCalledWith(bytes);
    expect(browser.saved).toHaveLength(1);
    expect(downloads.files()[0].status()).toBe('complete');
    expect(downloads.progress()).toBe(100);
  });

  it('keeps download failures local to a row and allows retry without reloading the list', () => {
    loadFiles();
    downloads.download(downloads.files()[0]);
    const error = new Blob([JSON.stringify({ message: 'File not found' })], {
      type: 'application/json',
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      http
        .expectOne(`${listUrl}/${photo.uuid}`)
        .flush(error, { status: 404, statusText: 'Not Found' });
    }

    expect(statuses()).toEqual(['failed', 'idle']);
    expect(downloads.error()).toBeNull();
    expect(browser.saved).toEqual([]);

    downloads.download(downloads.files()[0]);
    expect(downloads.files()[0].status()).toBe('active');
    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['image']));
    expect(browser.saved).toHaveLength(1);
    http.expectNone(listUrl);
  });

  it('treats a missing response body as a recoverable download failure', () => {
    loadFiles([report]);
    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${report.uuid}`).flush(null);
    http.expectOne(`${listUrl}/${report.uuid}`).flush(null);

    expect(downloads.files()[0].status()).toBe('failed');
    expect(downloads.progress()).toBe(0);
    expect(browser.create).not.toHaveBeenCalled();
  });

  it('retries a local save with the same bytes and releases the failed object URL', () => {
    loadFiles([report]);
    const bytes = new Blob(['report']);
    failNextSave();
    downloads.downloadAll();
    http.expectOne(`${listUrl}/${report.uuid}`).flush(bytes);
    http.expectNone(() => true);
    expect(browser.create.mock.calls).toEqual([[bytes], [bytes]]);
    expect(browser.revoke).toHaveBeenCalledExactlyOnceWith('blob:download-1');
    expect(document.querySelector('a[download]')).toBeNull();
    expect(browser.saved.map((item) => item.href)).toEqual(['blob:download-2']);
    expect(downloads.downloadedCount()).toBe(1);
  });

  it('does not retry a failed save if the request already used the retry', () => {
    loadFiles([report]);
    downloads.downloadAll();
    http.expectOne(`${listUrl}/${report.uuid}`).error(new ProgressEvent('error'));
    failNextSave();
    http.expectOne(`${listUrl}/${report.uuid}`).flush(new Blob(['report']));
    http.expectNone(() => true);
    expect(browser.create).toHaveBeenCalledOnce();
    expect(browser.saved).toEqual([]);
    expect(downloads.failedCount()).toBe(1);
  });

  it('keeps browser save failures retryable without reporting completion', () => {
    loadFiles([report]);
    downloads.download(downloads.files()[0]);
    failNextSave();
    failNextSave();
    http.expectOne(`${listUrl}/${report.uuid}`).flush(new Blob(['report']));

    expect(downloads.progress()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.files()[0].status()).toBe('failed');
    expect(browser.saved).toEqual([]);
    expect(downloads.downloadedCount()).toBe(0);

    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${report.uuid}`).flush(new Blob(['report']));
    expect(downloads.progress()).toBe(100);
    expect(browser.saved).toHaveLength(1);
    expect(downloads.files()[0].status()).toBe('complete');
  });

  it.each([false, true])(
    'cancels active downloads and queued files on destruction (retry: %s)',
    (retrying) => {
      vi.useFakeTimers();
      loadFiles(batchFiles);
      downloads.downloadAll('sequential');
      if (retrying) {
        http.expectOne(`${listUrl}/${batchFiles[0].uuid}`).error(new ProgressEvent('error'));
      }
      const request = http.expectOne(`${listUrl}/${batchFiles[0].uuid}`);
      request.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
      expect(downloads.progress()).toBeGreaterThan(0);
      expect(statuses().filter((status) => status === 'active')).toHaveLength(1);
      TestBed.resetTestingModule();

      expect(request.cancelled).toBe(true);
      expect(downloads.progress()).toBe(0);
      expect(downloads.queuing()).toBe(false);
      expect(downloads.downloadedCount()).toBe(0);
      expect(statuses()).toEqual(batchFiles.map(() => 'idle'));
      expect(browser.saved).toEqual([]);
      vi.advanceTimersByTime(1_000);
      http.expectNone(() => true);
    },
  );

  it('cancels a pending save and discards queued files when destroyed', () => {
    vi.useFakeTimers();
    loadFiles(batchFiles);
    downloads.downloadAll('sequential');
    http.expectOne(`${listUrl}/${batchFiles[0].uuid}`).flush(new Blob(['file']));
    http.expectOne(`${listUrl}/${batchFiles[1].uuid}`).flush(new Blob(['pending']));
    expect(downloads.files()[1].status()).toBe('active');
    vi.advanceTimersByTime(125);
    http.expectNone(() => true);
    TestBed.resetTestingModule();

    vi.advanceTimersByTime(2_000);
    http.expectNone(() => true);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.progress()).toBe(0);
    expect(browser.saved).toHaveLength(1);
    expect(statuses()).toEqual(batchFiles.map((_, index) => index === 0 ? 'complete' : 'idle'));
  });

  it('releases object URLs after the browser has had time to consume them', () => {
    vi.useFakeTimers();
    loadFiles([report]);
    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${report.uuid}`).flush(new Blob(['report']));

    expect(browser.revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(browser.revoke).toHaveBeenCalledExactlyOnceWith('blob:download-1');
    TestBed.resetTestingModule();
    expect(browser.revoke).toHaveBeenCalledOnce();
  });

  it('cancels requests and releases retained object URLs when destroyed', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${photo.uuid}`).flush(new Blob(['image']));
    downloads.download(downloads.files()[1]);
    const pending = http.expectOne(`${listUrl}/${report.uuid}`);
    TestBed.resetTestingModule();

    expect(pending.cancelled).toBe(true);
    expect(downloads.progress()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    expect(browser.revoke).toHaveBeenCalledExactlyOnceWith('blob:download-1');
    downloads.setSelected(downloads.files()[0], false);
    expect(downloads.files()[0].selected).toBe(true);
    downloads.download(downloads.files()[0]);
    downloads.downloadAll();
    downloads.retryFailed();
    vi.advanceTimersByTime(60_000);
    expect(browser.revoke).toHaveBeenCalledOnce();
    expect(downloads.progress()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    http.expectNone(() => true);
    expect(browser.saved).toHaveLength(1);
  });
});
