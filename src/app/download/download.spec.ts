import { HttpEventType } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import NoSleepApp from 'no-sleep-app';
import { of, Subject } from 'rxjs';
import { FileResponse } from '../api/api.models';
import { fileUuid } from '../api/test/sender';
import { appConfig } from '../app.config';
import { confirmationButton, confirmationDialog } from '../dialogs/test/dialog';
import { TransferEvents } from '../transfer/transfer-events';
import { Download } from './download';
import { mockBrowserDownloads } from './test/browser-download';

vi.mock('no-sleep-app', () => ({
  default: vi.fn(
    class {
      enable = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
      disable = vi.fn();
    },
  ),
}));

describe('Download', () => {
  const listUrl = '/api/v2/download/00000000-0000-4000-8000-000000000001';
  const photo: FileResponse = {
    uuid: fileUuid(1),
    filename: 'photo.png',
    burn: false,
    size: 16384,
    expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
    thumbnailUrl: '/thumbnail/00000000-0000-4000-8000-000000000001/' + fileUuid(1),
    thumbnailLargeUrl: '/thumbnail/large/00000000-0000-4000-8000-000000000001/' + fileUuid(1),
  };
  const report: FileResponse = {
    uuid: fileUuid(2),
    filename: 'résumé 北.pdf',
    burn: false,
    size: 0,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    thumbnailUrl: null,
    thumbnailLargeUrl: null,
  };
  let fixture: ComponentFixture<Download>;
  let element: HTMLElement;
  let http: HttpTestingController;
  let browser: ReturnType<typeof mockBrowserDownloads>;
  let updates: Subject<void>;

  beforeEach(async () => {
    const paramMap = convertToParamMap({ uuid: '00000000-0000-4000-8000-000000000001' });
    vi.mocked(NoSleepApp).mockClear();
    browser = mockBrowserDownloads();
    updates = new Subject<void>();
    await TestBed.configureTestingModule({
      imports: [Download],
      providers: [
        { provide: TransferEvents, useValue: { refreshes: () => updates } },
        ...appConfig.providers,
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap }, paramMap: of(paramMap) },
        },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Download);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  afterEach(() => {
    try {
      http.verify();
    } finally {
      fixture.destroy();
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  async function showFiles(files: FileResponse[] = [photo, report]): Promise<void> {
    http.expectOne(listUrl).flush({ files });
    await fixture.whenStable();
  }

  function flushBrowserDownload(file: FileResponse, request = http.expectOne(listUrl + '/' + file.uuid)) {
    const bytes = new Blob([new Uint8Array(file.size)]);
    const token = 'd'.repeat(43);
    const headers: Record<string, string> = { 'X-Snap-Copy-Claim': token };
    if (file.burn) {
      headers['X-Snap-Copy-Burn'] = '1';
    }
    request.flush(bytes, { headers });
    confirmDownload(file, token);
    return bytes;
  }

  function confirmDownload(file: FileResponse, token: string) {
    const confirm = http.expectOne({
      method: 'POST', url: '/api/v2/transfer/00000000-0000-4000-8000-000000000001/claim/' + file.uuid + '/confirm',
    });
    expect(confirm.request.headers.get('X-Snap-Copy-Claim')).toBe(token);
    confirm.flush({ burned: file.burn });
  }

  function downloadButton(filename: string): HTMLButtonElement {
    const button = Array.from(element.querySelectorAll('button')).find(
      (candidate) => candidate.getAttribute('aria-label') === `Download ${filename}`,
    );
    expect(button).toBeDefined();
    return button!;
  }

  function selectionCheckbox(filename: string): HTMLInputElement {
    const checkbox = downloadButton(filename)
      .closest('li')
      ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox).not.toBeNull();
    expect(checkbox?.getAttribute('aria-label')).toBe(`Include ${filename} in downloads`);
    return checkbox!;
  }

  function expectFileStatus(filename: string, label: string, color: string): void {
    const status = downloadButton(filename)
      .closest('li')
      ?.querySelector(`app-transfer-status p-badge.${color}`);
    expect(status?.textContent?.trim()).toBe(label);
  }

  it('uses the server clock and checks Standard access exactly once when the tab wakes', () => {
    vi.useFakeTimers();
    const server = Date.UTC(2025, 0, 1);
    const expiresAt = new Date(server + 5000).toISOString();
    http.expectOne(listUrl).flush(
      { files: [{ ...photo, expiresAt }] },
      {
        headers: {
          Date: new Date(server).toUTCString(),
          'Transfer-Expires-At': new Date(server + 10_000).toISOString(),
        },
      },
    );
    fixture.detectChanges();
    expect(downloadButton(photo.filename).disabled).toBe(false);
    vi.advanceTimersByTime(5000);
    fixture.detectChanges();
    expect(downloadButton(photo.filename).disabled).toBe(true);
    vi.setSystemTime(Date.now() + 6000);
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    const check = http.expectOne({ method: 'HEAD', url: '/api/v2/transfer/00000000-0000-4000-8000-000000000001' });
    expect(check.request.headers.has('Authorization')).toBe(false);
    check.flush(null, { status: 404, statusText: 'Expired' });
    fixture.detectChanges();
    expect(element.textContent).toContain('This transfer has expired.');
    expect(element.querySelector('li')).toBeNull();
    const retry = retryListButton()!;
    expectPrimaryRetry(retry);
    expect(retry.disabled).toBe(true);
    retry.click();
    http.expectNone(listUrl);
  });

  it('keeps Retry download enabled when the access check fails temporarily', () => {
    vi.useFakeTimers();
    http.expectOne(listUrl).flush({ files: [photo] }, {
      headers: { 'Transfer-Expires-At': new Date(Date.now() + 5000).toISOString() },
    });
    vi.advanceTimersByTime(5000);
    http.expectOne({ method: 'HEAD', url: '/api/v2/transfer/00000000-0000-4000-8000-000000000001' })
      .flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(element.textContent).toContain('Could not verify access to this transfer.');
    const retry = retryListButton()!;
    expect(retry.disabled).toBe(false);
    retry.click();
    http.expectOne(listUrl).flush({ files: [photo] });
    fixture.detectChanges();
    expect(retryListButton()).toBeNull();
    expect(downloadButton(photo.filename).disabled).toBe(false);
  });

  it('marks expired files and removes their previews and controls from the selection', () => {
    vi.useFakeTimers();
    const expiresAt = new Date(Date.now() + 1000).toISOString();
    http.expectOne(listUrl).flush({ files: [{ ...photo, expiresAt }, report] });
    fixture.detectChanges();
    expect(selectionCheckbox(photo.filename).checked).toBe(true);
    vi.advanceTimersByTime(1000);
    fixture.detectChanges();
    expectFileStatus(photo.filename, 'Expired', 'text-surface-300');
    expect(selectionCheckbox(photo.filename).checked).toBe(false);
    expect(selectionCheckbox(photo.filename).disabled).toBe(true);
    expect(downloadButton(photo.filename).disabled).toBe(true);
    expect(downloadButton(photo.filename).closest('li')?.querySelector('img')).toBeNull();
    expect(downloadButton(report.filename).disabled).toBe(false);
    expect(element.textContent).toContain('1 expired');
    expect(element.textContent).not.toContain('1 ignored');
    updates.next();
    fixture.detectChanges();
    http.expectOne(listUrl).flush({ files: [report] });
    fixture.detectChanges();
    expect(element.textContent).not.toContain(photo.filename);
    expect(element.textContent).not.toContain('Deleted');
  });

  it.each([undefined, 'invalid'])('marks only the file with an unusable deadline (%s) expired', async (expiresAt) => {
    http.expectOne(listUrl).flush({ files: [{ ...photo, expiresAt }, report] });
    await fixture.whenStable();
    expectFileStatus(photo.filename, 'Expired', 'text-surface-300');
    expect(selectionCheckbox(photo.filename).checked).toBe(false);
    expect(downloadButton(photo.filename).disabled).toBe(true);
    expect(downloadButton(photo.filename).closest('li')?.querySelector('img, time')).toBeNull();
    expect(downloadButton(report.filename).disabled).toBe(false);
    expect(element.textContent).toContain('1 expired');
  });

  function expectExpiry(
    file: FileResponse,
    container: HTMLElement = downloadButton(file.filename).closest('li')!,
  ): void {
    const localTime = new Date(file.expiresAt).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    expect(container.querySelector('time')?.dateTime).toBe(file.expiresAt);
    expect(container.textContent?.replace(/\s+/g, ' ')).toContain(`Expires ${localTime}`);
  }

  function expectDownloading(filename: string, downloading: boolean): void {
    const button = downloadButton(filename);
    expect(button.querySelector('.p-button-loading-icon') !== null).toBe(downloading);
    expect(button.querySelector('.pi-download') !== null).toBe(!downloading);
    expect(button.closest('li')?.getAttribute('aria-busy')).toBe(String(downloading));
    if (downloading) {
      expect(button.closest('section')?.getAttribute('aria-busy')).toBe('true');
    }
  }

  function progressBar(): HTMLElement {
    const bar = element.querySelector<HTMLElement>(
      '[role="progressbar"][aria-label="Overall download progress"]',
    );
    expect(bar).not.toBeNull();
    return bar!;
  }

  function downloadAllButton(): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>(
      'button[aria-label="Download selected files"]',
    )!;
  }

  function sequentialButton(): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>(
      'button[aria-label="Download selected files sequentially"]',
    )!;
  }

  function retryButton(): HTMLButtonElement | null {
    return element.querySelector<HTMLButtonElement>('button[title="Retry failed files"]');
  }

  function retryListButton(): HTMLButtonElement | null {
    return element.querySelector<HTMLButtonElement>('button[title="Retry loading files"]');
  }

  function expectPrimaryRetry(button: HTMLButtonElement): void {
    expect(button.textContent.trim()).toBe('Retry download');
    expect(button.getAttribute('aria-label')).toBe('Retry download');
    expect(button.querySelector('.pi-refresh')?.getAttribute('aria-hidden')).toBe('true');
    expect(button.classList).not.toContain('p-button-outlined');
    expect(button.classList).not.toContain('p-button-secondary');
  }

  function completionDialog(): HTMLElement | null {
    return document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
  }

  function expectDownloadSuccess(): void {
    expect(statusMessage()?.classList).toContain('text-green-400');
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(completionDialog()).toBeNull();
  }

  function expectDownloadFailure(): void {
    const error = element.querySelector('p-card p-message[role="alert"]');
    expect(error?.textContent?.trim()).toBe(
      'Some files could not be downloaded. Select Retry download.',
    );
    expect(error?.classList.contains('bg-surface-800')).toBe(true);
    expect(error?.classList.contains('text-red-400')).toBe(true);
    expect(completionDialog()).toBeNull();
  }

  function statusMessage(): HTMLElement | null {
    return element.querySelector('app-transfer-message [role="status"]');
  }

  function expectStatus(text: string): void {
    const status = statusMessage();
    expect(status?.textContent?.replace(/\s+/g, ' ').trim()).toBe(text);
    expect(status?.classList.contains('p-message-secondary')).toBe(true);
  }

  function sleepInstance(index = 0): NoSleepApp {
    return vi.mocked(NoSleepApp).mock.results[index].value;
  }

  it('announces loading and renders a list with previews, names, and labeled downloads', async () => {
    const card = element.querySelector('p-card');
    expect(card).not.toBeNull();
    expect(card?.querySelector('[role="status"]')?.textContent).toContain('Loading files');
    expect(element.textContent).not.toContain('Check that the download URL is correct.');
    expect(card?.querySelector('ul')).toBeNull();
    expect(element.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(statusMessage()).toBeNull();
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(element.textContent).not.toContain('No files to download');
    expect(element.querySelector('section')?.getAttribute('aria-label')).toBe('Downloads');
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    const loadingBar = element.querySelector<HTMLElement>(
      '[role="progressbar"][aria-label="Loading files"]',
    );
    expect(loadingBar?.classList.contains('p-progressbar-indeterminate')).toBe(true);
    expect(loadingBar?.getAttribute('aria-valuenow')).toBeNull();
    expect(element.querySelectorAll('[role="progressbar"]')).toHaveLength(1);
    await showFiles();

    expect(element.querySelector('[role="progressbar"]')).toBeNull();
    expect(element.querySelector('p-card')).toBe(card);
    expect(card?.querySelector('ul[aria-label="Downloadable files"]')).not.toBeNull();
    expect(card?.textContent).not.toContain('Loading files');
    expectStatus('0 of 2 files saved · 0 failed');
    const status = statusMessage()!;
    expect(status.classList).toContain('text-orange-400');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('aria-atomic')).toBe('true');
    expect(status.querySelector('button')).toBeNull();
    expect(downloadAllButton().textContent?.trim()).toBe('Download');
    expect(downloadAllButton().title).toBe('Download selected files');
    expect(downloadAllButton().querySelector('.pi-download')?.getAttribute('aria-hidden')).toBe('true');
    expect(
      downloadAllButton().compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(
      status.compareDocumentPosition(element.querySelector('ul')!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    const rows = element.querySelectorAll('li');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain(photo.filename);
    expect(rows[0].textContent).toMatch(/16 KB\s+·\s+Expires/);
    expectExpiry(photo);
    expect(rows[1].textContent).toContain(report.filename);
    expect(rows[1].textContent).toMatch(/0 B\s+·\s+Expires/);
    expectExpiry(report);
    const image = rows[0].querySelector('img');
    expect(image?.getAttribute('src')).toBe(`/api/v2${photo.thumbnailUrl}`);
    expect(image?.getAttribute('loading')).toBe('lazy');
    expect(rows[1].querySelector('img')).toBeNull();
    expect(rows[1].querySelector('.pi-file')).not.toBeNull();
    expect(downloadButton(photo.filename).disabled).toBe(false);
    expect(downloadButton(report.filename).disabled).toBe(false);
    expect(selectionCheckbox(photo.filename).checked).toBe(true);
    expect(selectionCheckbox(report.filename).checked).toBe(true);
    expect(selectionCheckbox(photo.filename).disabled).toBe(false);
    expect(selectionCheckbox(report.filename).disabled).toBe(false);
    expectFileStatus(photo.filename, 'Pending', 'text-orange-400');
    expectFileStatus(report.filename, 'Pending', 'text-orange-400');
    expectDownloading(photo.filename, false);
    expectDownloading(report.filename, false);
    expect(retryButton()).toBeNull();
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expect(element.textContent).not.toContain('Done');
    http.expectNone(() => true);
  });

  it('shows the read-only burn setting beside each file status', async () => {
    await showFiles([photo, { ...report, burn: true }]);

    const flames = element.querySelectorAll<HTMLElement>('li app-transfer-status + app-transfer-icon');
    expect(flames).toHaveLength(2);
    for (const [index, state] of ['off', 'on'].entries()) {
      const flame = flames[index];
      expect(flame.getAttribute('role')).toBe('img');
      expect(flame.getAttribute('aria-label')).toBe(`Burn after download is ${state}`);
      expect(flame.title).toBe(flame.getAttribute('aria-label'));
      expect(flame.classList).toContain(state === 'on' ? 'text-orange-400' : 'text-surface-400');
      expect(flame.tabIndex).toBe(-1);
    }
  });

  it('only shows Download in the toolbar for a single file regardless of selection', async () => {
    await showFiles([report]);
    const toolbar = element.querySelector('.p-card-header')!;
    expect(Array.from(toolbar.querySelectorAll('button'))).toEqual([downloadAllButton()]);
    selectionCheckbox(report.filename).click();
    await fixture.whenStable();
    expect(downloadAllButton().disabled).toBe(true);
    expect(toolbar.querySelector('app-share-dialog')).toBeNull();
    expect(selectionCheckbox(report.filename).checked).toBe(false);
    http.expectNone(() => true);
  });

  it('marks unchecked files ignored and restores pending status when checked again', async () => {
    await showFiles();
    const checkbox = selectionCheckbox(photo.filename);
    const icon = checkbox.closest('label')!.querySelector('.pi')!;
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.classList.contains('pi-check-circle')).toBe(true);

    checkbox.click();
    await fixture.whenStable();

    expect(checkbox.checked).toBe(false);
    expect(icon.classList.contains('pi-circle-off')).toBe(true);
    expect(icon.classList.contains('pi-check-circle')).toBe(false);
    expectFileStatus(photo.filename, 'Ignored', 'text-surface-300');
    expectExpiry(photo);
    expectFileStatus(report.filename, 'Pending', 'text-orange-400');
    expect(downloadButton(photo.filename).disabled).toBe(true);
    expect(downloadButton(report.filename).disabled).toBe(false);
    expect(downloadAllButton().disabled).toBe(false);
    expectStatus('0 of 1 file saved · 0 failed · 1 ignored');
    downloadButton(photo.filename).click();
    http.expectNone(() => true);

    checkbox.click();
    await fixture.whenStable();
    expect(checkbox.checked).toBe(true);
    expect(icon.classList.contains('pi-check-circle')).toBe(true);
    expect(icon.classList.contains('pi-circle-off')).toBe(false);
    expectFileStatus(photo.filename, 'Pending', 'text-orange-400');
    expect(downloadButton(photo.filename).disabled).toBe(false);
    expectStatus('0 of 2 files saved · 0 failed');
    http.expectNone(() => true);
  });

  it('disables batch downloads when all files are ignored without starting download history', async () => {
    await showFiles([photo]);
    const checkbox = selectionCheckbox(photo.filename);
    checkbox.click();
    await fixture.whenStable();
    expect(downloadAllButton().disabled).toBe(true);
    expectStatus('0 of 0 files saved · 0 failed · 1 ignored');
    expect(statusMessage()?.classList).toContain('text-orange-400');
    downloadAllButton().click();
    expect(NoSleepApp).not.toHaveBeenCalled();
    http.expectNone(() => true);

    checkbox.click();
    await fixture.whenStable();
    expect(downloadAllButton().disabled).toBe(false);
    downloadAllButton().click();
    expect(document.querySelector('[role="alertdialog"][aria-modal="true"]')).toBeNull();
    flushBrowserDownload(photo);
    await fixture.whenStable();
    expectDownloadSuccess();
  });

  it('does not repeat a download after a refresh replaces the confirmed file', async () => {
    await showFiles([photo]);
    downloadAllButton().click();
    flushBrowserDownload(photo);
    await fixture.whenStable();

    downloadAllButton().click();
    await fixture.whenStable();
    expect(confirmationDialog().textContent).toContain('Download selected files again?');
    const downloads = fixture.componentInstance['downloads'];
    downloads.refresh();
    await showFiles([photo]);
    expect(confirmationDialog().textContent).toContain('Download selected files again?');

    downloads.refresh();
    await showFiles([{ ...photo, uuid: fileUuid(5) }, report]);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.activeElement).toBe(downloadAllButton());
    expect(browser.names).toEqual([photo.filename]);
    expectFileStatus(photo.filename, 'Pending', 'text-orange-400');
    http.expectNone(() => true);
  });

  it('downloads only the remaining checked files after an individual download', async () => {
    await showFiles();
    downloadButton(photo.filename).click();
    flushBrowserDownload(photo);
    await fixture.whenStable();

    selectionCheckbox(report.filename).click();
    await fixture.whenStable();
    expect(downloadAllButton().getAttribute('aria-haspopup')).toBe('dialog');
    downloadAllButton().click();
    await fixture.whenStable();
    confirmationButton('Cancel').click();
    await fixture.whenStable();
    expect(NoSleepApp).not.toHaveBeenCalled();
    http.expectNone(() => true);

    selectionCheckbox(report.filename).click();
    await fixture.whenStable();
    expect(downloadAllButton().hasAttribute('aria-haspopup')).toBe(false);
    downloadAllButton().click();
    const remaining = http.expectOne(`${listUrl}/${report.uuid}`);
    await fixture.whenStable();
    expectFileStatus(photo.filename, 'Saved', 'text-green-400');
    expectStatus('1 of 2 files saved · 0 failed');
    remaining.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('50');
    flushBrowserDownload(report, remaining);
    await fixture.whenStable();

    expect(browser.names).toEqual([photo.filename, report.filename]);
    expectStatus('2 of 2 files saved · 0 failed');
    expect(downloadAllButton().getAttribute('aria-haspopup')).toBe('dialog');
    http.expectNone(() => true);
  });

  it('downloads only checked files and confirms the selected count for repeat batches', async () => {
    await showFiles();
    expect(downloadAllButton().hasAttribute('aria-haspopup')).toBe(false);
    selectionCheckbox(report.filename).click();
    await fixture.whenStable();
    downloadAllButton().click();
    const request = http.expectOne(`${listUrl}/${photo.uuid}`);
    await fixture.whenStable();
    expect(selectionCheckbox(photo.filename).disabled).toBe(true);
    expect(selectionCheckbox(report.filename).disabled).toBe(true);
    selectionCheckbox(report.filename).click();
    expect(selectionCheckbox(report.filename).checked).toBe(false);
    flushBrowserDownload(photo, request);
    await fixture.whenStable();

    expect(browser.names).toEqual([photo.filename]);
    expectFileStatus(photo.filename, 'Saved', 'text-green-400');
    expectFileStatus(report.filename, 'Ignored', 'text-surface-300');
    expectStatus('1 of 1 file saved · 0 failed · 1 ignored');
    expectDownloadSuccess();
    expect(selectionCheckbox(photo.filename).disabled).toBe(false);
    expect(selectionCheckbox(report.filename).disabled).toBe(false);
    expect(downloadAllButton().getAttribute('aria-haspopup')).toBe('dialog');
    downloadAllButton().click();
    await fixture.whenStable();
    expect(confirmationDialog().textContent).toContain('Download selected files again?');
    expect(confirmationDialog().textContent).toContain(
      'This will download 1 selected file again, including files already saved.',
    );
    confirmationButton('Download again').click();
    flushBrowserDownload(photo);
    await fixture.whenStable();
    expect(browser.names).toEqual([photo.filename, photo.filename]);
    http.expectNone(() => true);

    selectionCheckbox(photo.filename).click();
    await fixture.whenStable();
    expectFileStatus(photo.filename, 'Ignored', 'text-surface-300');
    expectStatus('0 of 0 files saved · 0 failed · 2 ignored');
    selectionCheckbox(photo.filename).click();
    await fixture.whenStable();
    expectFileStatus(photo.filename, 'Saved', 'text-green-400');
    expectStatus('1 of 1 file saved · 0 failed · 1 ignored');
  });

  it('excludes ignored failures from retry controls and restores the failure when checked again', async () => {
    await showFiles();
    downloadButton(photo.filename).click();
    const first = http.expectOne(`${listUrl}/${photo.uuid}`);
    await fixture.whenStable();
    expect(selectionCheckbox(photo.filename).disabled).toBe(true);
    expect(selectionCheckbox(report.filename).disabled).toBe(true);
    first.error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(retryButton()).not.toBeNull();
    expectDownloadFailure();

    selectionCheckbox(photo.filename).click();
    await fixture.whenStable();
    expectFileStatus(photo.filename, 'Ignored', 'text-surface-300');
    expect(
      downloadButton(photo.filename).closest('li')?.querySelector('[role="alert"]'),
    ).toBeNull();
    expect(retryButton()).toBeNull();
    expect(element.querySelector('app-transfer-message [role="alert"]')).toBeNull();
    expectStatus('0 of 1 file saved · 0 failed · 1 ignored');

    downloadAllButton().click();
    flushBrowserDownload(report);
    await fixture.whenStable();
    expectDownloadSuccess();
    expect(browser.names).toEqual([report.filename]);

    selectionCheckbox(photo.filename).click();
    await fixture.whenStable();
    expectFileStatus(photo.filename, 'Failed', 'text-red-400');
    expectStatus('1 of 2 files saved · 1 failed');
    expectPrimaryRetry(retryButton()!);
    retryButton()!.click();
    flushBrowserDownload(photo);
    await fixture.whenStable();
    expectDownloadSuccess();
    expect(browser.names).toEqual([report.filename, photo.filename]);
    expectStatus('2 of 2 files saved · 0 failed');
  });

  it.each([
    { size: 0, label: '0 B' },
    { size: 1, label: '1 B' },
    { size: 1023, label: '1023 B' },
    { size: 1024, label: '1 KB' },
    { size: 1535, label: '1 KB' },
    { size: 1536, label: '2 KB' },
    { size: 1024 ** 2, label: '1 MB' },
    { size: 5 * 1024 ** 3, label: '5 GB' },
  ])('displays $size bytes as $label', async ({ size, label }) => {
    await showFiles([{ ...report, size }]);

    expect(element.querySelector('li')?.textContent).toContain(label);
  });

  it('keeps the download instructions in the header and left-aligns empty guidance at the top of the card', async () => {
    const card = element.querySelector('p-card');
    const instructions = element.querySelector('header p')?.textContent;
    expect(instructions).toContain('Uncheck files to skip them.');
    expect(instructions).toContain('The sender can see which files you download.');
    await showFiles([]);

    expect(element.querySelector('header p')?.textContent).toBe(instructions);
    expect(element.querySelector('p-card')).toBe(card);
    expect(card?.querySelector('ul')).toBeNull();
    const message = card?.querySelector('[role="status"]');
    expect(message?.parentElement?.classList).toContain('text-left');
    expect(message?.parentElement?.classList).not.toContain('my-auto');
    expect(message?.textContent?.trim()).toBe('No files to download.');
    expect(card?.textContent).toContain('Check that the download URL is correct.');
    expect(card?.textContent).toContain('Ask the sender to share the files again.');
    expect(element.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(statusMessage()).toBeNull();
    expect(element.textContent).not.toContain('Loading files');
    expect(element.querySelector('[role="progressbar"]')).toBeNull();
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(element.querySelector('button')).toBeNull();
    expect(NoSleepApp).not.toHaveBeenCalled();
    expect(completionDialog()).toBeNull();
  });

  it('explains a missing listing and clears the guidance when Retry finds the files', async () => {
    http.expectOne(listUrl).flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    const guidance =
      'Check that the download URL is correct. The files may have expired or been removed.';
    expect(element.querySelector('header')?.textContent).not.toContain(guidance);
    expect(element.querySelector('p-card')?.textContent?.replace(/\s+/g, ' ')).toContain(guidance);
    expectPrimaryRetry(retryListButton()!);
    retryListButton()!.click();
    await showFiles();
    expect(element.textContent).not.toContain(guidance);
  });

  it('shows Retry above a listing error and reloads only when selected', async () => {
    const card = element.querySelector('p-card');
    http.expectOne(listUrl).flush({}, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(element.querySelector('p-card')).toBe(card);
    expect(card?.querySelector('ul')).toBeNull();
    const error = card?.querySelector('p-message[role="alert"]');
    expect(error?.textContent?.trim()).toBe('Could not load the file list.');
    expect(error?.classList.contains('bg-surface-800')).toBe(true);
    expect(error?.classList.contains('text-red-400')).toBe(true);
    expect(element.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(element.querySelector('[role="status"]')).toBeNull();
    expect(element.querySelector('[role="progressbar"]')).toBeNull();
    expect(element.textContent).not.toContain('No files to download');
    http.expectNone(() => true);

    const retry = retryListButton()!;
    expectPrimaryRetry(retry);
    expect(retry.compareDocumentPosition(error!) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(card!.querySelectorAll('button')).toHaveLength(1);
    retry.click();
    await fixture.whenStable();
    expect(card?.querySelector('[role="alert"]')).toBeNull();
    expect(card?.querySelector('[role="status"]')?.textContent).toContain('Loading files');
    expect(card?.querySelector('button')).toBeNull();
    await showFiles();
    expect(element.querySelector('p-card')).toBe(card);
    expect(downloadButton(photo.filename).disabled).toBe(false);
    expectStatus('0 of 2 files saved · 0 failed');
  });

  it('previews the large thumbnail on hover without selecting or downloading the file', async () => {
    await showFiles();
    selectionCheckbox(photo.filename).click();
    await fixture.whenStable();
    const row = downloadButton(photo.filename).closest('li')!;
    const imagePreview = row.querySelector('app-file-preview')!;
    const thumbnail = imagePreview.querySelector('img')!;
    expect(imagePreview.querySelector('figure')).toBeNull();
    expect(imagePreview.querySelector('button')).toBeNull();

    vi.useFakeTimers();
    thumbnail.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    const preview = imagePreview.querySelector('figure')!;
    expect(preview.querySelector('img')?.getAttribute('src')).toBe(
      `/api/v2${photo.thumbnailLargeUrl}`,
    );
    const caption = preview.querySelector('figcaption')!;
    expect(caption.textContent).toContain(photo.filename);
    expect(caption.textContent).toMatch(/16 KB\s+·\s+Expires/);
    expectExpiry(photo, caption);
    expectFileStatus(photo.filename, 'Ignored', 'text-surface-300');
    expect(selectionCheckbox(photo.filename).checked).toBe(false);
    http.expectNone(() => true);
  });

  it('shows only the latest preview when keyboard focus and hover are on different files', async () => {
    await showFiles([photo, { ...photo, filename: 'sunset.png', uuid: fileUuid(3) }]);
    const [first, second] = element.querySelectorAll('app-file-preview');
    const firstThumbnail = first.querySelector('img')!;
    const secondThumbnail = second.querySelector('img')!;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    firstThumbnail.focus();
    await fixture.whenStable();
    expect(first.querySelector('figure')).not.toBeNull();

    vi.useFakeTimers();
    secondThumbnail.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    vi.advanceTimersByTime(99);
    fixture.detectChanges();
    expect(first.querySelector('figure')).not.toBeNull();
    expect(second.querySelector('figure')).toBeNull();
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(first.querySelector('figure')).toBeNull();
    expect(second.querySelector('figcaption')?.textContent).toContain('sunset.png');

    firstThumbnail.blur();
    fixture.detectChanges();
    expect(second.querySelector('figure')).not.toBeNull();
  });

  it('replaces a failed thumbnail with a file icon while leaving the download available', async () => {
    await showFiles([photo]);
    element.querySelector('img')!.dispatchEvent(new Event('error'));
    await fixture.whenStable();

    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('.pi-file')).not.toBeNull();
    expect(downloadButton(photo.filename).disabled).toBe(false);
    expectFileStatus(photo.filename, 'Pending', 'text-orange-400');
    expect(element.querySelector('[role="alert"]')).toBeNull();

    downloadButton(photo.filename).click();
    flushBrowserDownload(photo);
    await fixture.whenStable();
    expect(browser.names).toEqual([photo.filename]);
    expect(element.querySelector('.pi-file')).not.toBeNull();
    expectFileStatus(photo.filename, 'Saved', 'text-green-400');
  });

  it('tracks completion across separate downloads and resets only the file being downloaded again', async () => {
    await showFiles();
    downloadButton(report.filename).click();
    const request = http.expectOne(`${listUrl}/${report.uuid}`);
    await fixture.whenStable();

    expect(downloadButton(report.filename).disabled).toBe(true);
    expect(downloadButton(photo.filename).disabled).toBe(true);
    expectFileStatus(report.filename, 'Pending', 'text-orange-400');
    expectDownloading(report.filename, true);
    expectDownloading(photo.filename, false);
    const bytes = flushBrowserDownload(report, request);
    await fixture.whenStable();

    expect(browser.create).toHaveBeenCalledWith(bytes);
    expect(browser.names).toEqual([report.filename]);
    expect(downloadButton(report.filename).disabled).toBe(false);
    expect(downloadButton(photo.filename).disabled).toBe(false);
    expectFileStatus(report.filename, 'Saved', 'text-green-400');
    expectFileStatus(photo.filename, 'Pending', 'text-orange-400');
    expectDownloading(report.filename, false);
    expectDownloading(photo.filename, false);
    expect(NoSleepApp).not.toHaveBeenCalled();
    expect(completionDialog()).toBeNull();
    expectStatus('1 of 2 files saved · 0 failed');
    http.expectNone(listUrl);

    downloadButton(photo.filename).click();
    await fixture.whenStable();
    expectStatus('1 of 2 files saved · 0 failed');
    flushBrowserDownload(photo);
    await fixture.whenStable();
    expectStatus('2 of 2 files saved · 0 failed');

    downloadButton(report.filename).click();
    await fixture.whenStable();
    expectStatus('1 of 2 files saved · 0 failed');
    flushBrowserDownload(report);
    await fixture.whenStable();
    expectStatus('2 of 2 files saved · 0 failed');
  });

  it('keeps the summary padded when burning the last file clears the toolbar', async () => {
    const burn = { ...report, burn: true };
    await showFiles([burn]);
    const header = element.querySelector('.p-card-header')!;
    expect(header.matches(':empty')).toBe(false);
    vi.useFakeTimers();
    downloadAllButton().click();
    const token = 'd'.repeat(43);
    http.expectOne(listUrl + '/' + burn.uuid).flush(new Blob(), {
      headers: { 'X-Snap-Copy-Claim': token, 'X-Snap-Copy-Burn': '1' },
    });
    fixture.detectChanges();
    expectFileStatus(burn.filename, 'Burning', 'text-orange-400');
    confirmDownload(burn, token);
    fixture.detectChanges();
    expect(header.matches(':empty')).toBe(true);
    expect(header.classList).toContain('peer');
    expect(element.querySelector('.p-card-body')?.classList).toContain('peer-empty:pt-5');
    expect(element.textContent).toContain('1 of 1 file saved');
    expect(element.textContent).toContain('1 burned');
    expect(downloadButton(burn.filename).disabled).toBe(true);
    expect(selectionCheckbox(burn.filename).disabled).toBe(true);
    vi.advanceTimersByTime(999);
    fixture.detectChanges();
    expectFileStatus(burn.filename, 'Burned', 'text-red-400');
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(element.textContent).not.toContain(burn.filename);
    expect(element.textContent).toContain('1 burned');
  });

  it('warns before a burn download and confirms both parallel downloads without folder access', async () => {
    const picker = vi.fn();
    vi.stubGlobal('showDirectoryPicker', picker);
    const burn = { ...photo, burn: true };
    await showFiles([burn, report]);
    const instructions = element.querySelector('header p')?.textContent;
    expect(instructions).toContain('even if you cancel the save');
    downloadAllButton().click();
    flushBrowserDownload(report);
    flushBrowserDownload(burn);
    await fixture.whenStable();
    expect(browser.names).toEqual([report.filename, photo.filename]);
    expect(picker).not.toHaveBeenCalled();
    expect(element.textContent).toContain('1 burned');
    expectFileStatus(photo.filename, 'Burned', 'text-red-400');
    expect(downloadButton(photo.filename).closest('li')?.querySelector('img')).toBeNull();
    expect(downloadButton(report.filename).disabled).toBe(false);
    expect(element.querySelector('header p')?.textContent).toBe(instructions);
  });

  it('keeps the chosen action through repeat confirmation', async () => {
    const picker = vi.fn();
    vi.stubGlobal('showDirectoryPicker', picker);
    await showFiles();
    const parallel = downloadAllButton();
    const sequential = sequentialButton();
    expect(sequential.compareDocumentPosition(parallel) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(sequential.textContent?.trim()).toBe('Sequential');
    expect(sequential.title).toBe('Download selected files sequentially');
    const icon = sequential.querySelector('svg.p-button-icon');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.getAttribute('stroke')).toBe('currentColor');
    expect(sequential.classList).not.toContain('p-button-secondary');
    expect(element.textContent).toContain('in parallel');
    parallel.click();
    await fixture.whenStable();
    expect(parallel.disabled).toBe(true);
    expect(sequential.disabled).toBe(true);
    expect(parallel.querySelector('.p-button-loading-icon')).not.toBeNull();
    expect(sequential.querySelector('.p-button-loading-icon')).toBeNull();
    sequential.click();
    const first = http.expectOne(`${listUrl}/${photo.uuid}`);
    flushBrowserDownload(report);
    await fixture.whenStable();
    expect(browser.names).toEqual([report.filename]);
    expect(sequential.disabled).toBe(true);
    flushBrowserDownload(photo, first);
    await fixture.whenStable();
    expect(sequential.disabled).toBe(false);
    expect(browser.names).toEqual([report.filename, photo.filename]);
    expect(sequential.getAttribute('aria-haspopup')).toBe('dialog');
    sequential.click();
    await fixture.whenStable();
    confirmationButton('Download again').click();
    await fixture.whenStable();
    expect(picker).not.toHaveBeenCalled();
    expect(parallel.disabled).toBe(true);
    expect(sequential.querySelector('.p-button-loading-icon')).not.toBeNull();
    http.expectNone(listUrl + '/' + report.uuid);
    const pending = http.expectOne(listUrl + '/' + photo.uuid);
    fixture.destroy();
    expect(pending.cancelled).toBe(true);
  });

  it('shows deleted rows briefly without keeping them in the selection or restarting the delay', async () => {
    await showFiles();
    vi.useFakeTimers();
    selectionCheckbox(photo.filename).click();
    updates.next();
    fixture.detectChanges();
    http.expectOne(listUrl).flush({ files: [report] });
    fixture.detectChanges();
    expectFileStatus(photo.filename, 'Deleted', 'text-red-400');
    expect(downloadButton(photo.filename).disabled).toBe(true);
    expect(selectionCheckbox(photo.filename).disabled).toBe(true);
    expect(downloadButton(photo.filename).closest('li')?.querySelector('img')).toBeNull();
    expect(downloadButton(report.filename).disabled).toBe(false);
    expect(element.textContent).toContain('0 of 1 file saved');
    expect(element.textContent).not.toContain('ignored');

    vi.advanceTimersByTime(500);
    updates.next();
    fixture.detectChanges();
    http.expectOne(listUrl).flush({ files: [] });
    fixture.detectChanges();
    expectFileStatus(report.filename, 'Deleted', 'text-red-400');
    expect(element.textContent).not.toContain('No files to download');
    expect(element.querySelector('app-transfer-summary')).toBeNull();

    vi.advanceTimersByTime(500);
    fixture.detectChanges();
    expect(element.textContent).not.toContain(photo.filename);
    expectFileStatus(report.filename, 'Deleted', 'text-red-400');
    vi.advanceTimersByTime(500);
    fixture.detectChanges();
    expect(element.textContent).not.toContain(report.filename);
    expect(element.textContent).toContain('No files to download');
  });

  it('updates the flame in the background without showing download progress or blocking selection', async () => {
    await showFiles();
    updates.next();
    await fixture.whenStable();
    const refresh = http.expectOne(listUrl);
    expect(element.querySelector('[role="progressbar"]')).toBeNull();
    expect(downloadButton(photo.filename).disabled).toBe(false);
    selectionCheckbox(photo.filename).click();
    refresh.flush({ files: [{ ...photo, burn: true }, report] });
    await fixture.whenStable();
    expect(selectionCheckbox(photo.filename).checked).toBe(false);
    expect(element.querySelector('[aria-label="Burn after download is on"]')).not.toBeNull();
    expect(element.querySelector('[role="progressbar"]')).toBeNull();
  });

  it('does not replace a running download with a stale live listing', async () => {
    await showFiles();
    updates.next();
    await fixture.whenStable();
    const refresh = http.expectOne(listUrl);
    downloadButton(photo.filename).click();
    const pending = http.expectOne(listUrl + '/' + photo.uuid);
    const newest = { files: [photo, { ...report, burn: true }] };
    refresh.flush(newest);
    await fixture.whenStable();
    expect(pending.cancelled).toBe(false);
    expect(progressBar()).not.toBeNull();
    http.expectNone(listUrl);
    flushBrowserDownload(photo, pending);
    await fixture.whenStable();
    http.expectOne(listUrl).flush(newest);
    await fixture.whenStable();
    expect(element.textContent).toContain('1 of 2 files saved');
    expect(element.querySelector('[aria-label="Burn after download is on"]')).not.toBeNull();
  });

  it('downloads top to bottom with blended progress while preserving the displayed order', async () => {
    const image = { ...photo, size: 100 };
    const documentFile = { ...report, size: 300 };
    await showFiles([image, documentFile]);
    const rowNames = () =>
      Array.from(element.querySelectorAll('li')).map((row) =>
        row.querySelector('p')?.textContent?.trim(),
      );
    expect(rowNames()).toEqual([photo.filename, report.filename]);
    vi.useFakeTimers({ now: new Date().setMilliseconds(500) });
    expect(element.querySelector('[aria-label="Overall download progress"]')).toBeNull();
    const all = sequentialButton();
    all.click();
    const imageRequest = http.expectOne(`${listUrl}/${photo.uuid}`);
    http.expectNone(`${listUrl}/${report.uuid}`);
    fixture.detectChanges();

    expect(rowNames()).toEqual([photo.filename, report.filename]);
    expect(all.disabled).toBe(true);
    expect(downloadAllButton().disabled).toBe(true);
    expect(downloadAllButton().querySelector('.p-button-loading-icon')).toBeNull();
    expect(all.querySelector('.p-button-loading-icon')).not.toBeNull();
    expect(all.querySelector('svg[stroke="currentColor"]')).toBeNull();
    expectFileStatus(photo.filename, 'Pending', 'text-orange-400');
    expectFileStatus(report.filename, 'Pending', 'text-orange-400');
    expectDownloading(photo.filename, true);
    expectDownloading(report.filename, false);
    expect(downloadButton(photo.filename).disabled).toBe(true);
    expect(downloadButton(report.filename).disabled).toBe(true);
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expect(progressBar().classList.contains('p-progressbar-determinate')).toBe(true);
    expect(element.querySelectorAll('[role="progressbar"]')).toHaveLength(1);
    all.click();
    http.expectNone(() => true);

    imageRequest.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    fixture.detectChanges();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('19');
    expect(progressBar().querySelector<HTMLElement>('.p-progressbar-value')?.style.width).toBe(
      '19%',
    );
    expect(browser.names).toEqual([]);

    flushBrowserDownload(image, imageRequest);
    fixture.detectChanges();
    expect(rowNames()).toEqual([photo.filename, report.filename]);
    expect(progressBar().getAttribute('aria-valuenow')).toBe('38');
    expectStatus('1 of 2 files saved · 0 failed');
    expect(downloadButton(photo.filename).disabled).toBe(true);
    expectFileStatus(report.filename, 'Pending', 'text-orange-400');
    expectFileStatus(photo.filename, 'Saved', 'text-green-400');
    expectDownloading(report.filename, true);
    expectDownloading(photo.filename, false);
    expect(all.disabled).toBe(true);
    expect(element.querySelectorAll('li .p-button-loading-icon')).toHaveLength(1);
    expect(all.querySelector('.p-button-loading-icon')).not.toBeNull();
    const reportRequest = http.expectOne(`${listUrl}/${report.uuid}`);
    reportRequest.event({ type: HttpEventType.DownloadProgress, loaded: 150, total: 300 });
    fixture.detectChanges();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('69');
    expectDownloading(photo.filename, false);
    expectDownloading(report.filename, true);

    reportRequest.event({ type: HttpEventType.DownloadProgress, loaded: 300, total: 300 });
    fixture.detectChanges();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('99');
    expect(browser.names).toEqual([photo.filename]);
    expectFileStatus(report.filename, 'Pending', 'text-orange-400');
    expectDownloading(report.filename, true);
    expect(completionDialog()).toBeNull();
    expect(sleepInstance().disable).not.toHaveBeenCalled();
    expectStatus('1 of 2 files saved · 0 failed');
    const token = 'e'.repeat(43);
    reportRequest.flush(new Blob([new Uint8Array(documentFile.size)]), {
      headers: { 'X-Snap-Copy-Claim': token },
    });
    vi.advanceTimersByTime(499);
    expect(browser.names).toEqual([photo.filename]);
    http.expectNone(() => true);
    vi.advanceTimersByTime(1);
    confirmDownload(documentFile, token);
    fixture.detectChanges();

    expect(element.querySelector('[aria-label="Overall download progress"]')).toBeNull();
    expect(all.disabled).toBe(false);
    expect(browser.names).toEqual([photo.filename, report.filename]);
    expect(rowNames()).toEqual([photo.filename, report.filename]);
    expectFileStatus(photo.filename, 'Saved', 'text-green-400');
    expectFileStatus(report.filename, 'Saved', 'text-green-400');
    expectDownloading(photo.filename, false);
    expectDownloading(report.filename, false);

    expectDownloadSuccess();
    expectStatus('2 of 2 files saved · 0 failed');
    expect(sleepInstance().enable).toHaveBeenCalledOnce();
    expect(sleepInstance().disable).toHaveBeenCalled();
    downloadButton(photo.filename).click();
    fixture.detectChanges();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expectFileStatus(photo.filename, 'Pending', 'text-orange-400');
    expectFileStatus(report.filename, 'Saved', 'text-green-400');
    expectDownloading(photo.filename, true);
    expectDownloading(report.filename, false);
    flushBrowserDownload(image);
    fixture.detectChanges();
    expect(element.querySelector('[aria-label="Overall download progress"]')).toBeNull();
    expectFileStatus(photo.filename, 'Saved', 'text-green-400');
    expectDownloading(photo.filename, false);
  });

  it('moves a failed download to the top only after its automatic retry also fails', async () => {
    await showFiles([report, photo]);
    downloadButton(photo.filename).click();
    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    await fixture.whenStable();

    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(element.querySelectorAll('li')[0].textContent).toContain(report.filename);
    expect(downloadButton(photo.filename).disabled).toBe(true);
    expectFileStatus(photo.filename, 'Pending', 'text-orange-400');
    expectDownloading(photo.filename, true);
    expectDownloading(report.filename, false);
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');

    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    await fixture.whenStable();

    expect(element.querySelectorAll('li')[0].textContent).toContain(photo.filename);
    expect(element.querySelector('li [role="alert"]')).toBeNull();
    expect(element.textContent).not.toContain('Could not download this file');
    expectExpiry(photo);
    expect(downloadButton(photo.filename).disabled).toBe(false);
    expectFileStatus(photo.filename, 'Failed', 'text-red-400');
    expectFileStatus(report.filename, 'Pending', 'text-orange-400');
    expectDownloading(photo.filename, false);
    expectDownloading(report.filename, false);
    expect(element.querySelector('[aria-label="Overall download progress"]')).toBeNull();

    downloadButton(photo.filename).click();
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expectFileStatus(photo.filename, 'Pending', 'text-orange-400');
    expectDownloading(photo.filename, true);
    flushBrowserDownload(photo);
    await fixture.whenStable();

    expect(browser.names).toEqual([photo.filename]);
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expectFileStatus(photo.filename, 'Saved', 'text-green-400');
    expectExpiry(photo);
    expectDownloading(photo.filename, false);
    http.expectNone(listUrl);
  });

  it('shows Retry to the left of Download and retries failed files from top to bottom', async () => {
    const notes: FileResponse = {
      ...report,
      uuid: fileUuid(4),
      filename: 'notes.txt',
    };
    await showFiles([photo, report, notes]);
    vi.useFakeTimers();
    const all = sequentialButton();
    all.click();
    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    fixture.detectChanges();
    expect(retryButton()).toBeNull();
    http.expectOne(`${listUrl}/${photo.uuid}`).error(new ProgressEvent('error'));
    fixture.detectChanges();

    expectPrimaryRetry(retryButton()!);
    expect(retryButton()?.hasAttribute('aria-haspopup')).toBe(false);
    expect(element.querySelector('.p-card-header button')).toBe(retryButton());
    expectStatus('0 of 3 files saved · 1 failed');
    expect(statusMessage()?.classList).toContain('text-red-400');
    expect(retryButton()?.disabled).toBe(true);
    expect(retryButton()!.compareDocumentPosition(all) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
      0,
    );
    retryButton()!.click();
    flushBrowserDownload(report);
    vi.advanceTimersByTime(1_000);
    http.expectOne(`${listUrl}/${notes.uuid}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${notes.uuid}`).error(new ProgressEvent('error'));
    fixture.detectChanges();

    expectPrimaryRetry(retryButton()!);
    expect(retryButton()?.disabled).toBe(false);
    expectDownloadFailure();
    expectStatus('1 of 3 files saved · 2 failed');
    expectFileStatus(report.filename, 'Saved', 'text-green-400');
    expectFileStatus(photo.filename, 'Failed', 'text-red-400');
    expectFileStatus(notes.filename, 'Failed', 'text-red-400');
    expect(element.querySelectorAll('li')[0].textContent).toContain(notes.filename);
    expect(element.querySelectorAll('li')[1].textContent).toContain(photo.filename);
    retryButton()!.click();
    fixture.detectChanges();
    expect(retryButton()).toBeNull();
    expect(element.querySelector('app-transfer-message [role="alert"]')).toBeNull();
    expect(document.querySelector('[role="alertdialog"][aria-modal="true"]')).toBeNull();
    expect(all.disabled).toBe(true);
    expectFileStatus(report.filename, 'Saved', 'text-green-400');
    expectFileStatus(photo.filename, 'Pending', 'text-orange-400');
    expectFileStatus(notes.filename, 'Pending', 'text-orange-400');
    expectDownloading(report.filename, false);
    expectDownloading(photo.filename, false);
    expectDownloading(notes.filename, true);
    expectStatus('1 of 3 files saved · 0 failed');
    expect(statusMessage()?.classList).toContain('text-orange-400');
    expect(statusMessage()?.classList).not.toContain('text-red-400');
    flushBrowserDownload(notes);
    vi.advanceTimersByTime(1_500);
    fixture.detectChanges();
    expectDownloading(notes.filename, false);
    expectDownloading(photo.filename, true);
    expectStatus('2 of 3 files saved · 0 failed');
    flushBrowserDownload(photo);
    fixture.detectChanges();

    expect(retryButton()).toBeNull();
    expect(all.disabled).toBe(false);
    expect(browser.names).toEqual([report.filename, notes.filename, photo.filename]);
    expectDownloadSuccess();
    expectStatus('3 of 3 files saved · 0 failed');
    expectFileStatus(report.filename, 'Saved', 'text-green-400');
    expectFileStatus(photo.filename, 'Saved', 'text-green-400');
    expectFileStatus(notes.filename, 'Saved', 'text-green-400');
    expect(NoSleepApp).toHaveBeenCalledTimes(2);
    expect(sleepInstance(1).enable).toHaveBeenCalledOnce();
    expect(sleepInstance(1).disable).toHaveBeenCalled();
    http.expectNone(() => true);
  });

  it.each(['success', 'failure'] as const)(
    'confirms every later Download all click after an initial %s',
    async (outcome) => {
      await showFiles([report]);
      expect(sequentialButton()).toBeNull();
      const all = downloadAllButton();
      all.click();
      all.click();
      const first = http.expectOne(`${listUrl}/${report.uuid}`);
      expect(document.querySelector('[role="alertdialog"][aria-modal="true"]')).toBeNull();
      if (outcome === 'success') {
        flushBrowserDownload(report, first);
      } else {
        first.error(new ProgressEvent('error'));
        http.expectOne(`${listUrl}/${report.uuid}`).error(new ProgressEvent('error'));
      }
      await fixture.whenStable();

      if (outcome === 'success') {
        expectDownloadSuccess();
      } else {
        expectDownloadFailure();
      }
      all.click();
      await fixture.whenStable();
      expect(confirmationDialog().textContent).toContain('Download selected files again?');
      expect(confirmationDialog().textContent).toContain(
        'This will download 1 selected file again, including files already saved.',
      );
      http.expectNone(() => true);
      const accept = confirmationButton('Download again');
      expect(confirmationButton('Cancel').classList).toContain('p-button-secondary');
      expect(accept.classList).not.toContain('p-button-secondary');
      accept.click();
      const repeat = http.expectOne(`${listUrl}/${report.uuid}`);
      http.expectNone(() => true);
      await fixture.whenStable();
      expectStatus('0 of 1 file saved · 0 failed');
      flushBrowserDownload(report, repeat);
      await fixture.whenStable();

      expectDownloadSuccess();
      expectStatus('1 of 1 file saved · 0 failed');
      all.click();
      await fixture.whenStable();
      confirmationButton('Cancel').click();
      await fixture.whenStable();
      expect(document.querySelector('[role="alertdialog"][aria-modal="true"]')).toBeNull();
      expect(NoSleepApp).toHaveBeenCalledTimes(2);
      http.expectNone(() => true);
    },
  );

  it.each(['Cancel', 'Escape', 'Close'] as const)(
    'dismisses repeat-download confirmation with %s and returns focus to Download',
    async (action) => {
      await showFiles([report]);
      const all = downloadAllButton();
      all.click();
      flushBrowserDownload(report);
      await fixture.whenStable();
      all.focus();
      all.click();
      await fixture.whenStable();
      const cancel = confirmationButton('Cancel');
      await vi.waitFor(() => expect(document.activeElement).toBe(cancel));

      if (action === 'Cancel') {
        cancel.click();
      } else if (action === 'Escape') {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } else {
        confirmationDialog()
          .querySelector<HTMLButtonElement>('[aria-label="Cancel confirmation"]')!
          .click();
      }
      await fixture.whenStable();

      expect(document.querySelector('[role="alertdialog"][aria-modal="true"]')).toBeNull();
      expect(document.activeElement).toBe(all);
      http.expectNone(() => true);
      all.click();
      await fixture.whenStable();
      confirmationButton('Cancel').click();
      await fixture.whenStable();
      http.expectNone(() => true);
    },
  );

  it('asks before repeating a successful retry and resets completion for a new page', async () => {
    await showFiles([report]);
    downloadButton(report.filename).click();
    http.expectOne(`${listUrl}/${report.uuid}`).error(new ProgressEvent('error'));
    http.expectOne(`${listUrl}/${report.uuid}`).error(new ProgressEvent('error'));
    await fixture.whenStable();
    retryButton()!.click();
    flushBrowserDownload(report);
    await fixture.whenStable();
    expect(downloadAllButton().getAttribute('aria-haspopup')).toBe('dialog');
    downloadAllButton().click();
    await fixture.whenStable();
    http.expectNone(() => true);
    confirmationButton('Download again').click();
    flushBrowserDownload(report);
    await fixture.whenStable();
    fixture.destroy();
    fixture = TestBed.createComponent(Download);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await showFiles([report]);

    downloadAllButton().click();
    expect(document.querySelector('[role="alertdialog"][aria-modal="true"]')).toBeNull();
    flushBrowserDownload(report);
    http.expectNone(() => true);
  });

  it('fetches once for the page UUID across change detection cycles', async () => {
    await showFiles();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();

    http.expectNone(() => true);
    expect(element.querySelectorAll('li')).toHaveLength(2);
    expect(element.textContent).toContain(report.filename);
    expect(element.textContent).toContain(photo.filename);
  });

  it.each(['success', 'failure'] as const)(
    'keeps the %s status visible after completion without moving focus',
    async (outcome) => {
      await showFiles([report]);
      vi.useFakeTimers();
      const all = downloadAllButton();
      all.focus();
      all.click();
      const request = http.expectOne(`${listUrl}/${report.uuid}`);
      if (outcome === 'success') {
        flushBrowserDownload(report, request);
      } else {
        request.error(new ProgressEvent('error'));
        http.expectOne(`${listUrl}/${report.uuid}`).error(new ProgressEvent('error'));
      }
      fixture.detectChanges();
      if (outcome === 'success') {
        expectDownloadSuccess();
      } else {
        expectDownloadFailure();
      }
      expect(document.activeElement).toBe(all);
      expectStatus(
        outcome === 'success'
          ? '1 of 1 file saved · 0 failed'
          : '0 of 1 file saved · 1 failed',
      );
      const status = statusMessage();

      await vi.advanceTimersByTimeAsync(4000);
      fixture.detectChanges();

      expect(statusMessage()).toBe(status);
      expectStatus(
        outcome === 'success'
          ? '1 of 1 file saved · 0 failed'
          : '0 of 1 file saved · 1 failed',
      );
      expect(document.activeElement).toBe(all);
      if (outcome === 'success') {
        expectDownloadSuccess();
      } else {
        expectDownloadFailure();
      }
    },
  );

  it.each([false, true])(
    'selects sleep prevention based on native wake lock support (%s)',
    async (native) => {
      if (native) {
        vi.stubGlobal('navigator', { wakeLock: {} });
      }
      await showFiles([report]);
      downloadAllButton().click();
      expect(NoSleepApp).toHaveBeenCalledExactlyOnceWith({
        strategy: native ? 'wakeLock' : 'video',
      });
      expect(sleepInstance().enable).toHaveBeenCalledOnce();
      flushBrowserDownload(report);
      await fixture.whenStable();
      expect(sleepInstance().disable).toHaveBeenCalled();
    },
  );

  it('starts downloads even if sleep prevention throws before returning a promise', async () => {
    vi.mocked(NoSleepApp).mockImplementationOnce(
      class {
        enable(): Promise<void> {
          throw new Error('Video unavailable');
        }

        disable = vi.fn();
      },
    );
    await showFiles([report]);
    downloadAllButton().click();
    flushBrowserDownload(report);
    await fixture.whenStable();

    expectDownloadSuccess();
    expect(browser.names).toEqual([report.filename]);
    expect(sleepInstance().disable).toHaveBeenCalledOnce();
  });

  it('finishes downloads when sleep prevention is rejected', async () => {
    vi.mocked(NoSleepApp).mockImplementationOnce(
      class {
        enable = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('Wake lock denied'));
        disable = vi.fn();
      },
    );
    await showFiles([report]);
    downloadAllButton().click();
    await fixture.whenStable();
    flushBrowserDownload(report);
    await fixture.whenStable();

    expectDownloadSuccess();
    expect(browser.names).toEqual([report.filename]);
    expect(sleepInstance().disable).toHaveBeenCalled();
  });

  it.each(['finish', 'destroy'] as const)(
    'releases sleep prevention that resolves after %s',
    async (action) => {
      let resolveEnable!: () => void;
      const pending = new Promise<void>((resolve) => {
        resolveEnable = resolve;
      });
      vi.mocked(NoSleepApp).mockImplementationOnce(
        class {
          enable = vi.fn(() => pending);
          disable = vi.fn();
        },
      );
      await showFiles([report]);
      downloadAllButton().click();
      const request = http.expectOne(`${listUrl}/${report.uuid}`);
      const sleep = sleepInstance();
      if (action === 'finish') {
        flushBrowserDownload(report, request);
        await fixture.whenStable();
        expectDownloadSuccess();
      } else {
        fixture.destroy();
        expect(request.cancelled).toBe(true);
        expect(completionDialog()).toBeNull();
      }
      expect(sleep.disable).toHaveBeenCalledOnce();

      resolveEnable();
      await vi.waitFor(() => expect(sleep.disable).toHaveBeenCalledTimes(2));
    },
  );

  it('cancels an unfinished list request when the page is destroyed', () => {
    const request = http.expectOne(listUrl);
    fixture.destroy();
    expect(request.cancelled).toBe(true);
  });
});
