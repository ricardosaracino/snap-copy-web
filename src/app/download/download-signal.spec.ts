import { HttpEventType, HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { API_BASE_URL } from '../api/api-base-url';
import { FileResponse } from '../api/api.models';
import { StandardApi } from '../api/standard-api';
import { TransferApi } from '../api/transfer-api';
import { mockObjectUrls } from '../files/test/object-urls';
import { DownloadSignal, downloadSignal } from './download-signal';

describe('downloadSignal', () => {
  const uuid = 'group/one';
  const listUrl = '/api/v2/download/group%2Fone';
  const photo: FileResponse = {
    slug: 'cGhvdG8ucG5n',
    filename: 'photo.png',
    size: 100,
    expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
    thumbnailUrl: '/thumbnail/group%2Fone/cGhvdG8ucG5n',
    thumbnailLargeUrl: '/thumbnail/large/group%2Fone/cGhvdG8ucG5n',
  };
  const report: FileResponse = {
    slug: 'csOpc3Vtw6kg5YyXLnBkZg',
    filename: 'résumé 北.pdf',
    size: 300,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    thumbnailUrl: null,
    thumbnailLargeUrl: null,
  };
  const batchFiles = Array.from({ length: 6 }, (_, index) => ({
    ...report,
    slug: `file-${index}`,
    filename: `file-${index}.txt`,
    size: 100,
  }));
  let downloads: DownloadSignal;
  let http: HttpTestingController;
  let objectUrls: ReturnType<typeof mockObjectUrls>;
  let saved: { filename: string; href: string; connected: boolean }[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TransferApi, useExisting: StandardApi },
      ],
    });
    saved = [];
    let nextUrl = 0;
    objectUrls = mockObjectUrls(() => 'blob:download-' + ++nextUrl);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push({ filename: this.download, href: this.href, connected: this.isConnected });
    });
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
    http.expectOne(listUrl).flush({ files });
  }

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
    downloads.downloadAll();
    const active = http.expectOne(listUrl + '/' + photo.slug);
    vi.advanceTimersByTime(100);
    expect(downloads.expiredCount()).toBe(2);
    expect(downloads.selectedCount()).toBe(0);
    active.flush(new Blob(['photo']));
    vi.advanceTimersByTime(250);
    expect(saved.map((file) => file.filename)).toEqual([photo.filename]);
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
    http.expectOne(listUrl + '/' + photo.slug).error(new ProgressEvent('error'));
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
    request.flush({ files: [report, photo] });

    expect(downloads.files().map((file) => file.filename)).toEqual([
      report.filename,
      photo.filename,
    ]);
    expect(downloads.files()[1].slug).toBe(photo.slug);
    expect(downloads.files().map((file) => file.size)).toEqual([report.size, photo.size]);
    expect(downloads.files().map((file) => file.expiresAt)).toEqual([
      report.expiresAt,
      photo.expiresAt,
    ]);
    expect(downloads.files().map((file) => file.selected)).toEqual([true, true]);
    expect(downloads.selectedCount()).toBe(2);
    expect(downloads.files().map((file) => file.downloaded)).toEqual([false, false]);
    expect(downloads.files().map((file) => file.downloading)).toEqual([false, false]);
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
    http.expectOne(`${prefix}/download/group%2Fone`).flush({ files: [photo, report] });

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
    downloads.downloadAll();

    http.expectOne(`${listUrl}/${first.slug}`).error(new ProgressEvent('error'));
    expect(downloads.failedCount()).toBe(0);
    http.expectOne(`${listUrl}/${first.slug}`).error(new ProgressEvent('error'));
    expect(downloads.failedCount()).toBe(1);
    downloads.retryFailed();
    expect(downloads.failedCount()).toBe(1);
    http.expectNone(() => true);
    vi.advanceTimersByTime(250);
    http.expectOne(`${listUrl}/${second.slug}`).flush(new Blob(['second']));
    vi.advanceTimersByTime(250);
    http.expectOne(`${listUrl}/${third.slug}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${third.slug}`).error(new ProgressEvent('error'));
    expect(downloads.failedCount()).toBe(2);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.downloadedCount()).toBe(1);
    expect(downloads.files().map((file) => file.slug)).toEqual([
      third.slug,
      first.slug,
      second.slug,
    ]);

    downloads.retryFailed();
    expect(downloads.downloadedCount()).toBe(1);
    expect(downloads.failedCount()).toBe(0);
    expect(
      downloads.files().find((file) => file.slug === second.slug)?.downloaded,
    ).toBe(true);
    expect(downloads.queuing()).toBe(true);
    expect(downloads.progress()).toBe(0);
    downloads.retryFailed();
    http.expectOne(`${listUrl}/${third.slug}`).error(new ProgressEvent('error'));
    expect(downloads.failedCount()).toBe(0);
    http.expectOne(`${listUrl}/${third.slug}`).flush(new Blob(['third']));
    expect(downloads.progress()).toBe(50);
    vi.advanceTimersByTime(250);
    http.expectOne(`${listUrl}/${first.slug}`).flush(new Blob(['first']));

    expect(downloads.failedCount()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.progress()).toBe(100);
    expect(downloads.downloadedCount()).toBe(3);
    expect(saved.map((file) => file.filename)).toEqual([
      second.filename,
      third.filename,
      first.filename,
    ]);
    expect(downloads.files().every((file) => file.downloaded)).toBe(true);
    downloads.retryFailed();
    http.expectNone(() => true);
  });

  it('downloads a single-file list once', () => {
    loadFiles([report]);
    downloads.downloadAll();
    const request = http.expectOne(`${listUrl}/${report.slug}`);
    expect(downloads.queuing()).toBe(true);

    request.flush(new Blob(['report']));

    expect(saved.map((file) => file.filename)).toEqual([report.filename]);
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
    const firstRequest = http.expectOne(`${listUrl}/${photo.slug}`);
    firstRequest.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    expect(downloads.progress()).toBe(25);
    firstRequest.flush(new Blob(['photo']));
    expect(downloads.progress()).toBe(50);
    vi.advanceTimersByTime(250);
    http.expectOne(`${listUrl}/${last.slug}`).flush(new Blob(['last']));
    vi.advanceTimersByTime(250);

    expect(saved.map((file) => file.filename)).toEqual([photo.filename, last.filename]);
    expect(downloads.progress()).toBe(100);
    expect(downloads.downloadedCount()).toBe(2);
    expect(downloads.failedCount()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.files()[1]).toMatchObject({
      selected: false,
      downloaded: false,
      queued: false,
    });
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
    http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['photo']));
    expect(downloads.selectedCount()).toBe(1);
    expect(saved.map((entry) => entry.filename)).toEqual([photo.filename]);
    expect(downloads.progress()).toBe(100);
  });

  it('keeps selection fixed during requests and pauses between files', () => {
    vi.useFakeTimers();
    loadFiles([photo, report, batchFiles[0]]);
    const [first, second, ignored] = downloads.files();
    downloads.setSelected(ignored, false);
    downloads.downloadAll();
    downloads.setSelected(first, false);
    downloads.setSelected(second, false);
    downloads.setSelected(ignored, true);
    expect(downloads.files().map((file) => file.selected)).toEqual([true, true, false]);

    http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['photo']));
    downloads.setSelected(first, false);
    downloads.setSelected(second, false);
    downloads.setSelected(ignored, true);
    expect(downloads.files().map((file) => file.selected)).toEqual([true, true, false]);
    vi.advanceTimersByTime(250);
    http.expectOne(`${listUrl}/${report.slug}`).flush(new Blob(['report']));
    downloads.setSelected(first, false);
    downloads.setSelected(ignored, true);
    expect(downloads.files().map((file) => file.selected)).toEqual([false, true, true]);
    expect(saved.map((file) => file.filename)).toEqual([photo.filename, report.filename]);
    http.expectNone(() => true);
  });

  it('skips ignored failures on retry and restores them when selected again', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.downloadAll();
    http.expectOne(`${listUrl}/${photo.slug}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${photo.slug}`).error(new ProgressEvent('error'));
    vi.advanceTimersByTime(250);
    http.expectOne(`${listUrl}/${report.slug}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${report.slug}`).error(new ProgressEvent('error'));
    expect(downloads.failedCount()).toBe(2);

    const ignored = downloads.files().find((file) => file.slug === photo.slug)!;
    downloads.setSelected(ignored, false);
    expect(downloads.failedCount()).toBe(1);
    downloads.retryFailed();
    http.expectOne(`${listUrl}/${report.slug}`).flush(new Blob(['report']));
    vi.advanceTimersByTime(250);
    expect(downloads.failedCount()).toBe(0);
    expect(downloads.progress()).toBe(100);
    expect(saved.map((file) => file.filename)).toEqual([report.filename]);
    http.expectNone(() => true);

    downloads.setSelected(ignored, true);
    expect(downloads.failedCount()).toBe(1);
    downloads.retryFailed();
    http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['photo']));
    expect(downloads.failedCount()).toBe(0);
    expect(saved.map((file) => file.filename)).toEqual([report.filename, photo.filename]);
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
    http.expectOne(listUrl).flush({ files: [photo] });
    expect(downloads.files()).toHaveLength(1);
    expect(downloads.loading()).toBe(false);

    downloads.setSelected(downloads.files()[0], false);
    downloads.load();
    http.expectNone(() => true);
    expect(downloads.selectedCount()).toBe(0);
  });

  it('recovers from an unusable response without leaving the list loading', () => {
    createDownloads();
    http.expectOne(listUrl).flush({ files: [photo, photo] });
    expect(downloads.loading()).toBe(false);
    expect(downloads.files()).toEqual([]);
    expect(downloads.error()).toBeTruthy();

    downloads.load();
    http.expectOne(listUrl).flush({ files: [photo, report] });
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

  it('supports independent downloads and ignores duplicate clicks while a file is pending', () => {
    loadFiles();
    downloads.download(downloads.files()[0]);
    downloads.download(downloads.files()[0]);
    downloads.download(downloads.files()[1]);

    const imageRequest = http.expectOne(`${listUrl}/${photo.slug}`);
    const reportRequest = http.expectOne(`${listUrl}/${report.slug}`);
    expect(downloads.files().map((file) => file.queued)).toEqual([true, true]);
    expect(downloads.files().map((file) => file.downloading)).toEqual([true, true]);
    imageRequest.flush(new Blob(['image']));
    expect(downloads.files().map((file) => file.queued)).toEqual([false, true]);
    expect(downloads.files().map((file) => file.downloading)).toEqual([false, true]);
    reportRequest.flush(new Blob(['report']));
    expect(downloads.files().map((file) => file.queued)).toEqual([false, false]);
    expect(downloads.files().map((file) => file.downloading)).toEqual([false, false]);
    expect(saved.map((file) => file.filename)).toEqual([photo.filename, report.filename]);
  });

  it('blends file count and size and waits for final responses before reaching 100%', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.downloadAll();
    expect(downloads.progress()).toBe(0);
    expect(downloads.queuing()).toBe(true);
    const imageRequest = http.expectOne(`${listUrl}/${photo.slug}`);
    http.expectNone(`${listUrl}/${report.slug}`);
    imageRequest.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    expect(downloads.progress()).toBe(19);
    expect(saved).toEqual([]);

    imageRequest.flush(new Blob(['image']));
    expect(downloads.progress()).toBe(38);
    expect(downloads.queuing()).toBe(true);
    vi.advanceTimersByTime(250);
    const reportRequest = http.expectOne(`${listUrl}/${report.slug}`);
    reportRequest.event({ type: HttpEventType.DownloadProgress, loaded: 150, total: 300 });
    expect(downloads.progress()).toBe(69);
    reportRequest.event({ type: HttpEventType.DownloadProgress, loaded: 300, total: 300 });
    expect(downloads.progress()).toBe(99);
    expect(saved.map((file) => file.filename)).toEqual([photo.filename]);
    expect(downloads.files().map((file) => file.downloaded)).toEqual([true, false]);

    reportRequest.flush(new Blob(['report']));
    expect(downloads.progress()).toBe(100);
    expect(downloads.queuing()).toBe(false);
    expect(saved.map((file) => file.filename)).toEqual([photo.filename, report.filename]);
    expect(downloads.files().map((file) => file.downloaded)).toEqual([true, true]);
  });

  it('retains completed files when a batch retries an unsuccessful individual download', () => {
    loadFiles();
    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['photo']));
    expect(downloads.files().map((file) => file.downloaded)).toEqual([true, false]);

    downloads.download(downloads.files()[1]);
    expect(downloads.downloadedCount()).toBe(1);
    expect(downloads.files().map((file) => file.downloaded)).toEqual([true, false]);
    http.expectOne(`${listUrl}/${report.slug}`).flush(new Blob(['report']));
    expect(downloads.files().map((file) => file.downloaded)).toEqual([true, true]);

    downloads.download(downloads.files()[0]);
    expect(downloads.files().map((file) => file.downloaded)).toEqual([false, true]);
    http.expectOne(`${listUrl}/${photo.slug}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${photo.slug}`).error(new ProgressEvent('error'));
    expect(downloads.files()[0].failed).toBe(true);
    expect(downloads.files().map((file) => file.downloaded)).toEqual([false, true]);

    downloads.downloadAll();
    expect(downloads.files().map((file) => file.downloaded)).toEqual([false, true]);
    http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['photo again']));
    expect(downloads.queuing()).toBe(false);
    expect(downloads.files().map((file) => file.downloaded)).toEqual([true, true]);
    expect(saved.map((file) => file.filename)).toEqual([
      photo.filename,
      report.filename,
      photo.filename,
    ]);
    downloads.downloadAll();
    http.expectNone(() => true);
  });

  it('downloads top to bottom without reordering rows, pausing 250 ms between files', () => {
    vi.useFakeTimers();
    loadFiles(batchFiles);
    const displayedOrder = batchFiles.map((file) => file.filename);
    downloads.downloadAll();
    expect(downloads.files().every((file) => file.queued)).toBe(true);
    expect(downloads.files().map((file) => file.filename)).toEqual(displayedOrder);
    downloads.downloadAll();
    downloads.download(downloads.files()[3]);

    for (const [index, file] of batchFiles.entries()) {
      const request = http.expectOne(`${listUrl}/${file.slug}`);
      expect(
        downloads
          .files()
          .filter((entry) => entry.downloading)
          .map((entry) => entry.slug),
      ).toEqual([file.slug]);
      vi.advanceTimersByTime(1_000);
      http.expectNone(() => true);
      request.flush(new Blob(['file']));
      expect(saved).toHaveLength(index + 1);
      expect(downloads.files().map((file) => file.filename)).toEqual(displayedOrder);
      expect(downloads.files().some((entry) => entry.downloading)).toBe(false);
      http.expectNone(() => true);

      if (index < batchFiles.length - 1) {
        expect(downloads.queuing()).toBe(true);
        vi.advanceTimersByTime(249);
        expect(downloads.files().some((entry) => entry.downloading)).toBe(false);
        http.expectNone(() => true);
        vi.advanceTimersByTime(1);
      }
    }
    expect(saved.map((file) => file.filename)).toEqual(displayedOrder);
    expect(downloads.progress()).toBe(100);
    expect(downloads.queuing()).toBe(false);
  });

  it('preserves the active batch order when a failed row moves to the top', () => {
    vi.useFakeTimers();
    const [first, second, third, fourth] = batchFiles;
    loadFiles([first, second, third, fourth]);
    downloads.downloadAll();
    http.expectOne(`${listUrl}/${first.slug}`).flush(new Blob(['first']));
    vi.advanceTimersByTime(250);
    http.expectOne(`${listUrl}/${second.slug}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${second.slug}`).error(new ProgressEvent('error'));

    expect(downloads.files().map((file) => file.slug)).toEqual([
      second.slug,
      first.slug,
      third.slug,
      fourth.slug,
    ]);
    http.expectNone(() => true);
    vi.advanceTimersByTime(250);
    http.expectOne(`${listUrl}/${third.slug}`).flush(new Blob(['third']));
    vi.advanceTimersByTime(250);
    http.expectOne(`${listUrl}/${fourth.slug}`).flush(new Blob(['fourth']));

    expect(saved.map((file) => file.filename)).toEqual([
      first.filename,
      third.filename,
      fourth.filename,
    ]);
    expect(downloads.failedCount()).toBe(1);
    expect(downloads.downloadedCount()).toBe(3);
    expect(downloads.queuing()).toBe(false);
    http.expectNone(() => true);
  });

  it.each(['HTTP error', 'missing body', 'save error'])(
    'retries a %s immediately without advancing the queue or reporting failure',
    (failure) => {
      vi.useFakeTimers();
      loadFiles([report, photo]);
      downloads.downloadAll();
      const failed = http.expectOne(`${listUrl}/${report.slug}`);
      failed.event({ type: HttpEventType.DownloadProgress, loaded: 150, total: 300 });
      expect(downloads.progress()).toBe(31);

      if (failure === 'HTTP error') {
        failed.error(new ProgressEvent('error'));
      } else if (failure === 'missing body') {
        failed.flush(null);
      } else {
        vi.mocked(HTMLAnchorElement.prototype.click).mockImplementationOnce(() => {
          throw new Error('Could not save the file.');
        });
        failed.flush(new Blob(['report']));
        expect(objectUrls.revoke).toHaveBeenCalledExactlyOnceWith('blob:download-1');
        expect(document.querySelector('a[download]')).toBeNull();
      }

      const retry = http.expectOne(`${listUrl}/${report.slug}`);
      http.expectNone(() => true);
      expect(downloads.progress()).toBe(0);
      expect(downloads.queuing()).toBe(true);
      expect(downloads.files().every((file) => !file.failed)).toBe(true);
      expect(downloads.files().map((file) => file.downloading)).toEqual([true, false]);
      expect(downloads.files().map((file) => file.filename)).toEqual([
        report.filename,
        photo.filename,
      ]);
      expect(saved).toEqual([]);

      retry.event({ type: HttpEventType.DownloadProgress, loaded: 150, total: 300 });
      expect(downloads.progress()).toBe(31);
      retry.flush(new Blob(['report']));
      expect(downloads.progress()).toBe(63);
      expect(downloads.files().some((file) => file.downloading)).toBe(false);
      expect(saved.map((file) => file.filename)).toEqual([report.filename]);
      vi.advanceTimersByTime(250);
      http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['photo']));

      expect(downloads.progress()).toBe(100);
      expect(downloads.queuing()).toBe(false);
      expect(saved.map((file) => file.filename)).toEqual([report.filename, photo.filename]);
      expect(downloads.downloadedCount()).toBe(2);
      http.expectNone(() => true);
    },
  );

  it.each(['HTTP error', 'save error'])(
    'waits 250 ms after a %s before starting the next download',
    (failure) => {
      vi.useFakeTimers();
      loadFiles([report, photo]);
      downloads.downloadAll();
      for (let attempt = 0; attempt < 2; attempt++) {
        const failed = http.expectOne(`${listUrl}/${report.slug}`);
        failed.event({ type: HttpEventType.DownloadProgress, loaded: 150, total: 300 });
        if (failure === 'HTTP error') {
          failed.error(new ProgressEvent('error'));
        } else {
          vi.mocked(HTMLAnchorElement.prototype.click).mockImplementationOnce(() => {
            throw new Error('Could not save the file.');
          });
          failed.flush(new Blob(['report']));
        }
      }

      expect(downloads.files().map((file) => file.slug)).toEqual([
        report.slug,
        photo.slug,
      ]);
      expect(downloads.files()[0].failed).toBe(true);
      expect(downloads.files()[0].queued).toBe(false);
      expect(downloads.files().some((file) => file.downloading)).toBe(false);
      expect(downloads.error()).toBeNull();
      expect(downloads.queuing()).toBe(true);
      expect(saved).toEqual([]);
      vi.advanceTimersByTime(249);
      http.expectNone(() => true);
      vi.advanceTimersByTime(1);

      expect(downloads.files().map((file) => file.downloading)).toEqual([false, true]);
      http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['image']));
      expect(saved.map((file) => file.filename)).toEqual([photo.filename]);
      expect(downloads.progress()).toBe(38);
      expect(downloads.queuing()).toBe(false);
      expect(downloads.downloadedCount()).toBe(1);
      expect(downloads.files().some((file) => file.downloading)).toBe(false);
    },
  );

  it('uses current event totals, falls back to listed sizes, and clamps progress', () => {
    loadFiles([report]);
    downloads.download(downloads.files()[0]);
    const request = http.expectOne(`${listUrl}/${report.slug}`);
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

  it('includes overlapping downloads, ignores busy clicks, and resets when starting from idle', () => {
    loadFiles();
    downloads.download(downloads.files()[0]);
    const imageRequest = http.expectOne(`${listUrl}/${photo.slug}`);
    imageRequest.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    expect(downloads.progress()).toBe(50);
    downloads.download(downloads.files()[1]);
    const reportRequest = http.expectOne(`${listUrl}/${report.slug}`);
    expect(downloads.progress()).toBe(19);

    downloads.downloadAll();
    downloads.download(downloads.files()[0]);
    downloads.download(downloads.files()[1]);
    http.expectNone(() => true);
    expect(downloads.progress()).toBe(19);

    imageRequest.flush(new Blob(['image']));
    expect(downloads.progress()).toBe(38);
    reportRequest.flush(new Blob(['report']));
    expect(downloads.progress()).toBe(100);

    downloads.download(downloads.files()[1]);
    expect(downloads.progress()).toBe(0);
    http.expectOne(`${listUrl}/${report.slug}`).flush(new Blob(['report again']));
    expect(downloads.progress()).toBe(100);
    expect(saved).toHaveLength(3);
  });

  it('registers every Download all transfer before synchronous responses can complete', () => {
    vi.useFakeTimers();
    loadFiles();
    const progressAtStart: number[] = [];
    const download = vi.spyOn(TestBed.inject(TransferApi), 'downloadFileEvents').mockImplementation(() => {
      progressAtStart.push(downloads.progress());
      return of(new HttpResponse({ body: new Blob(['file']) }));
    });

    downloads.downloadAll();

    expect(download).toHaveBeenCalledOnce();
    expect(downloads.progress()).toBe(38);
    expect(downloads.queuing()).toBe(true);
    vi.advanceTimersByTime(250);
    expect(download).toHaveBeenCalledTimes(2);
    expect(progressAtStart).toEqual([0, 38]);
    expect(downloads.progress()).toBe(100);
    expect(downloads.queuing()).toBe(false);
    expect(saved.map((file) => file.filename)).toEqual([photo.filename, report.filename]);
    http.expectNone(() => true);
  });

  it('counts a repeated successful download as a new transfer while others are active', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.downloadAll();
    http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['image']));
    vi.advanceTimersByTime(250);
    const reportRequest = http.expectOne(`${listUrl}/${report.slug}`);
    expect(downloads.progress()).toBe(38);

    downloads.download(downloads.files()[0]);
    expect(downloads.progress()).toBe(27);
    http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['image again']));
    expect(downloads.progress()).toBe(53);
    reportRequest.flush(new Blob(['report']));
    expect(downloads.progress()).toBe(100);
    expect(saved).toHaveLength(3);
  });

  it('clears failed progress and replaces the failed contribution when retrying', () => {
    loadFiles();
    downloads.download(downloads.files()[0]);
    downloads.download(downloads.files()[1]);
    const failed = http.expectOne(`${listUrl}/${photo.slug}`);
    const active = http.expectOne(`${listUrl}/${report.slug}`);
    failed.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    active.event({ type: HttpEventType.DownloadProgress, loaded: 60, total: 300 });
    expect(downloads.progress()).toBe(31);
    failed.error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${photo.slug}`).error(new ProgressEvent('error'));
    expect(downloads.progress()).toBe(13);

    downloads.download(downloads.files()[0]);
    const retry = http.expectOne(`${listUrl}/${photo.slug}`);
    expect(downloads.progress()).toBe(13);
    expect(downloads.files()[0].failed).toBe(false);
    retry.event({ type: HttpEventType.DownloadProgress, loaded: 80, total: 100 });
    expect(downloads.progress()).toBe(43);
    retry.error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${photo.slug}`).error(new ProgressEvent('error'));
    active.flush(new Blob(['report']));
    expect(downloads.progress()).toBe(63);
    expect(downloads.queuing()).toBe(false);

    downloads.download(downloads.files()[0]);
    expect(downloads.progress()).toBe(0);
    http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['image']));
    expect(downloads.progress()).toBe(100);
    expect(saved.map((file) => file.filename)).toEqual([report.filename, photo.filename]);
  });

  it('weights empty files equally and waits for their responses', () => {
    vi.useFakeTimers();
    loadFiles([
      { ...photo, size: 0 },
      { ...report, size: 0 },
    ]);
    downloads.downloadAll();
    const imageRequest = http.expectOne(`${listUrl}/${photo.slug}`);
    imageRequest.event({ type: HttpEventType.DownloadProgress, loaded: 0, total: 0 });
    expect(downloads.progress()).toBe(0);
    imageRequest.flush(new Blob([]));
    expect(downloads.progress()).toBe(50);
    vi.advanceTimersByTime(250);
    const reportRequest = http.expectOne(`${listUrl}/${report.slug}`);
    reportRequest.flush(new Blob([]));
    expect(downloads.progress()).toBe(100);
    expect(saved).toHaveLength(2);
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
      http.expectOne(`${listUrl}/${report.slug}`).flush(bytes, {
        headers: disposition ? { 'Content-Disposition': disposition } : {},
      });

      expect(objectUrls.create).toHaveBeenCalledWith(bytes);
      expect(saved).toEqual([{ filename, href: 'blob:download-1', connected: true }]);
      expect(document.querySelector('a[download]')).toBeNull();
    },
  );

  it('saves a zero-byte file', () => {
    loadFiles([{ ...report, size: 0 }]);
    downloads.download(downloads.files()[0]);
    const bytes = new Blob([]);
    http.expectOne(`${listUrl}/${report.slug}`).flush(bytes);

    expect(objectUrls.create).toHaveBeenCalledWith(bytes);
    expect(saved).toHaveLength(1);
    expect(downloads.files()[0].failed).toBe(false);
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
        .expectOne(`${listUrl}/${photo.slug}`)
        .flush(error, { status: 404, statusText: 'Not Found' });
    }

    expect(downloads.files()[0].queued).toBe(false);
    expect(downloads.files()[0].failed).toBe(true);
    expect(downloads.files()[1].failed).toBe(false);
    expect(downloads.error()).toBeNull();
    expect(saved).toEqual([]);

    downloads.download(downloads.files()[0]);
    expect(downloads.files()[0].failed).toBe(false);
    http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['image']));
    expect(saved).toHaveLength(1);
    http.expectNone(listUrl);
  });

  it('treats a missing response body as a recoverable download failure', () => {
    loadFiles([report]);
    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${report.slug}`).flush(null);
    http.expectOne(`${listUrl}/${report.slug}`).flush(null);

    expect(downloads.files()[0].queued).toBe(false);
    expect(downloads.files()[0].downloaded).toBe(false);
    expect(downloads.files()[0].failed).toBe(true);
    expect(downloads.progress()).toBe(0);
    expect(objectUrls.create).not.toHaveBeenCalled();
  });

  it('keeps browser save failures retryable without reporting completion', () => {
    loadFiles([report]);
    downloads.download(downloads.files()[0]);
    for (let attempt = 0; attempt < 2; attempt++) {
      vi.mocked(HTMLAnchorElement.prototype.click).mockImplementationOnce(() => {
        throw new Error('Could not save the file.');
      });
      http.expectOne(`${listUrl}/${report.slug}`).flush(new Blob(['report']));
    }

    expect(downloads.progress()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.files()[0].downloaded).toBe(false);
    expect(downloads.files()[0].failed).toBe(true);
    expect(saved).toEqual([]);
    expect(downloads.downloadedCount()).toBe(0);

    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${report.slug}`).flush(new Blob(['report']));
    expect(downloads.progress()).toBe(100);
    expect(saved).toHaveLength(1);
    expect(downloads.files()[0].downloaded).toBe(true);
  });

  it.each([false, true])(
    'cancels active downloads and queued files on destruction (retry: %s)',
    (retrying) => {
      vi.useFakeTimers();
      loadFiles(batchFiles);
      downloads.downloadAll();
      if (retrying) {
        http.expectOne(`${listUrl}/${batchFiles[0].slug}`).error(new ProgressEvent('error'));
      }
      const request = http.expectOne(`${listUrl}/${batchFiles[0].slug}`);
      request.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
      expect(downloads.progress()).toBeGreaterThan(0);
      expect(downloads.files().filter((file) => file.downloading)).toHaveLength(1);
      TestBed.resetTestingModule();

      expect(request.cancelled).toBe(true);
      expect(downloads.progress()).toBe(0);
      expect(downloads.queuing()).toBe(false);
      expect(downloads.downloadedCount()).toBe(0);
      expect(downloads.files().some((file) => file.downloading)).toBe(false);
      expect(saved).toEqual([]);
      vi.advanceTimersByTime(1_000);
      http.expectNone(() => true);
    },
  );

  it('cancels the pause and discards queued files when destroyed', () => {
    vi.useFakeTimers();
    loadFiles(batchFiles);
    downloads.downloadAll();
    http.expectOne(`${listUrl}/${batchFiles[0].slug}`).flush(new Blob(['file']));
    expect(downloads.files().some((file) => file.downloading)).toBe(false);
    vi.advanceTimersByTime(125);
    http.expectNone(() => true);
    TestBed.resetTestingModule();

    vi.advanceTimersByTime(1_000);
    http.expectNone(() => true);
    expect(downloads.queuing()).toBe(false);
    expect(downloads.progress()).toBe(0);
    expect(saved).toHaveLength(1);
    expect(downloads.files().some((file) => file.downloading)).toBe(false);
  });

  it('releases object URLs after the browser has had time to consume them', () => {
    vi.useFakeTimers();
    loadFiles([report]);
    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${report.slug}`).flush(new Blob(['report']));

    expect(objectUrls.revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(objectUrls.revoke).toHaveBeenCalledExactlyOnceWith('blob:download-1');
    TestBed.resetTestingModule();
    expect(objectUrls.revoke).toHaveBeenCalledOnce();
  });

  it('cancels requests and releases retained object URLs when destroyed', () => {
    vi.useFakeTimers();
    loadFiles();
    downloads.download(downloads.files()[0]);
    http.expectOne(`${listUrl}/${photo.slug}`).flush(new Blob(['image']));
    downloads.download(downloads.files()[1]);
    const pending = http.expectOne(`${listUrl}/${report.slug}`);
    TestBed.resetTestingModule();

    expect(pending.cancelled).toBe(true);
    expect(downloads.progress()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    expect(objectUrls.revoke).toHaveBeenCalledExactlyOnceWith('blob:download-1');
    downloads.setSelected(downloads.files()[0], false);
    expect(downloads.files()[0].selected).toBe(true);
    downloads.download(downloads.files()[0]);
    downloads.downloadAll();
    downloads.retryFailed();
    vi.advanceTimersByTime(60_000);
    expect(objectUrls.revoke).toHaveBeenCalledOnce();
    expect(downloads.progress()).toBe(0);
    expect(downloads.queuing()).toBe(false);
    http.expectNone(() => true);
    expect(saved).toHaveLength(1);
  });
});
