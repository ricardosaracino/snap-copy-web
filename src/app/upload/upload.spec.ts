import { Location } from '@angular/common';
import { HttpEventType, HttpHeaderResponse, HttpHeaders } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FileUpload } from '@openng/optimus-ui/fileupload';
import { Subject } from 'rxjs';
import { environmentFixture } from '../api/test/environment';
import { flushUpload, mockSender, senderGrant, uploadedName, uploadResponse } from '../api/test/sender';
import { TransferApi } from '../api/transfer-api';
import { appConfig } from '../app.config';
import {
  confirmationButton,
  confirmationDialog,
  dialogButton,
  mockClipboard,
} from '../dialogs/test/dialog';
import { EnvironmentSettings } from '../environment/environment-settings';
import { mockObjectUrls } from '../files/test/object-urls';
import { TransferEvents } from '../transfer/transfer-events';
import { Upload } from './upload';

const { uuidv4 } = vi.hoisted(() => ({ uuidv4: vi.fn<() => string>() }));

vi.mock('uuid', () =>
  vi.importActual<typeof import('uuid')>('uuid').then((api) => Object.assign({}, api, { v4: uuidv4 })),
);

describe('Upload', () => {
  const uuid = '00000000-0000-4000-8000-000000000001';
  const nextUuid = '00000000-0000-4000-8000-000000000002';
  let fixture: ComponentFixture<Upload>;
  let element: HTMLElement;
  let uploader: FileUpload;
  let http: HttpTestingController;
  const published = new Map<string, string>();

  beforeEach(async () => {
    published.clear();
    mockSender();
    uuidv4.mockReset().mockReturnValue(uuid);
    await TestBed.configureTestingModule({
      imports: [Upload],
      providers: [...appConfig.providers, provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    await createUpload();
  });

  afterEach(() => {
    try {
      http.verify();
    } finally {
      TestBed.resetTestingModule();
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  async function createUpload(): Promise<void> {
    fixture = TestBed.createComponent(Upload);
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
    uploader = fixture.debugElement.query(By.directive(FileUpload)).componentInstance as FileUpload;
  }

  function select(...files: File[]): void {
    const input = element.querySelector<HTMLInputElement>('input[type="file"]')!;
    const fileList: FileList = Object.assign([...files], {
      item: (index: number) => files[index] ?? null,
    });
    Object.defineProperty(input, 'files', { configurable: true, value: fileList });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function uploadSelections(...names: string[]) {
    const ids: string[] = [];
    for (const name of names) {
      select(new File(['a'], name));
      ids.push(flushUpload(http.expectOne('/api/v2/upload/' + uuid)).uuid);
      await fixture.whenStable();
    }
    return ids;
  }

  it('changes burn for all eligible files across consecutive selections', async () => {
    const ids = await uploadSelections('one.txt', 'two.txt');
    for (const enabled of [true, false]) {
      element.querySelector<HTMLButtonElement>('button[aria-label="Burn all"]')!.click();
      const update = http.expectOne('/api/v2/transfer/' + uuid + '/burn');
      expect(update.request.body).toEqual({ fileUuids: ids, enabled });
      update.flush(null);
      await fixture.whenStable();
      const toggles = element.querySelectorAll('[aria-label^="Burn after download"][aria-pressed="true"]');
      expect(toggles).toHaveLength(enabled ? 2 : 0);
    }
  });

  it('locks only the selected flame and serializes pending edits without blocking the toolbar', async () => {
    const ids = await uploadSelections('one.txt', 'two.txt');
    const burnUrl = '/api/v2/transfer/' + uuid + '/burn';
    const first = burnButton('one.txt');
    const second = burnButton('two.txt');
    first.click();
    const pending = http.expectOne(burnUrl);
    expect(pending.request.body).toEqual({ fileUuids: [ids[0]], enabled: true });
    await fixture.whenStable();
    expect(first.disabled).toBe(true);
    expect(second.disabled).toBe(false);
    expect(chooseButton().disabled).toBe(false);
    expect(deleteAllButton()?.disabled).toBe(false);
    expect(shareButton().disabled).toBe(false);
    expect(element.querySelector<HTMLButtonElement>('button[aria-label="Burn all"]')!.disabled).toBe(false);
    second.click();
    http.expectNone(burnUrl);
    pending.flush(null);
    const update = http.expectOne(burnUrl);
    expect(update.request.body).toEqual({ fileUuids: [ids[1]], enabled: true });
    update.flush(null, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    expect(first.disabled).toBe(false);
    expect(second.disabled).toBe(false);
    expect(first.getAttribute('aria-pressed')).toBe('true');
    expect(second.getAttribute('aria-pressed')).toBe('false');
    expectUploadErrors('Could not change burn settings. A download may already be in progress.');
  });

  function receiptChanges() {
    const changes = new Subject<void>();
    vi.spyOn(TestBed.inject(TransferEvents), 'refreshes').mockReturnValue(changes);
    return changes;
  }

  it('finishes in-flight receipt checks and queues just one more for a burst of changes', async () => {
    const changes = receiptChanges();
    select(new File(['a'], 'first.txt'));
    const file = flushUpload(http.expectOne('/api/v2/upload/' + uuid));
    await fixture.whenStable();
    const url = '/api/v2/transfer/' + uuid + '/status';
    const { expiresAt } = senderGrant();
    changes.next();
    const first = http.expectOne(url);
    changes.next();
    changes.next();
    changes.next();
    http.expectNone(url);
    expect(first.cancelled).toBe(false);
    first.flush({ expiresAt, files: [file], receipts: [] });
    const last = http.expectOne(url);
    last.flush({
      expiresAt,
      files: [file],
      receipts: [{ uuid: file.uuid, savedAt: expiresAt, burned: false }],
    });
    await fixture.whenStable();
    expectFileStatus('first.txt', 'Transferred', 'text-green-400');
    http.expectNone(url);
  });

  it('keeps queued changes on temporary failure and drops them when leaving the upload', async () => {
    const changes = receiptChanges();
    await uploadSelections('first.txt');
    const url = '/api/v2/transfer/' + uuid + '/status';
    changes.next();
    const first = http.expectOne(url);
    changes.next();
    first.flush(null, { status: 503, statusText: 'Unavailable' });
    const retry = http.expectOne(url);
    changes.next();
    fixture.destroy();
    expect(retry.cancelled).toBe(true);
    changes.next();
    http.expectNone(url);
  });

  it('removes multiple burned files in one update without moving the remaining row', async () => {
    const changes = receiptChanges();
    const [first, middle, last] = await uploadSelections('first.txt', 'middle.txt', 'last.txt');
    const { expiresAt } = senderGrant();
    vi.useFakeTimers();
    changes.next();
    http.expectOne('/api/v2/transfer/' + uuid + '/status').flush({
      expiresAt,
      files: [{ uuid: middle, filename: 'middle.txt', burn: false, size: 1, expiresAt, thumbnailUrl: null, thumbnailLargeUrl: null }],
      receipts: [first, last].map(uuid => ({ uuid, savedAt: expiresAt, burned: true })),
    });
    fixture.detectChanges();
    expect(displayedFileGroups()).toEqual([['last.txt', 'middle.txt', 'first.txt']]);
    expectFileStatus('first.txt', 'Burned', 'text-red-400');
    expectFileStatus('last.txt', 'Burned', 'text-red-400');
    expect(burnButton('middle.txt').disabled).toBe(false);
    expect(uploader.uploadedFiles.map(file => file.name)).toEqual(['middle.txt']);
    expect(element.textContent).toContain('2 transferred');
    expect(element.textContent).toContain('2 burned');
    vi.advanceTimersByTime(1_000);
    fixture.detectChanges();
    expect(displayedFileGroups()).toEqual([['middle.txt']]);
  });

  it('puts only the rotating token in the sender fragment and removes consumed files once', async () => {
    const changes = receiptChanges();
    const { recoveryToken, expiresAt } = senderGrant();
    const file = new File(['a'], 'sample.txt');
    select(file);
    const row = flushUpload(http.expectOne('/api/v2/upload/' + uuid));
    await fixture.whenStable();
    expect(TestBed.inject(Location).path()).toContain('/upload/' + uuid);
    expect(TestBed.inject(Location).path(true)).toBe('/upload/' + uuid + '#uploadToken=' + recoveryToken);
    expect(element.textContent).not.toContain(recoveryToken);
    element.querySelector<HTMLButtonElement>('button[aria-label="Burn all"]')!.click();
    const update = http.expectOne('/api/v2/transfer/' + uuid + '/burn');
    expect(update.request.body).toEqual({ fileUuids: [row.uuid], enabled: true });
    update.flush(null);
    vi.useFakeTimers();
    for (let attempt = 0; attempt < 2; attempt++) {
      changes.next();
      const status = http.expectOne('/api/v2/transfer/' + uuid + '/status');
      expect(status.request.headers.get('Authorization')).toBe('Bearer ' + 'b'.repeat(43));
      status.flush({ files: [], expiresAt, receipts: [{ uuid: row.uuid, burned: true, savedAt: expiresAt }] });
    }
    fixture.detectChanges();
    expect(element.textContent).toContain('1 transferred');
    expect(element.textContent).toContain('1 burned');
    expect(uploader.uploadedFiles).toHaveLength(0);
    expect(displayedFileGroups()).toEqual([[file.name]]);
    expectFileStatus(file.name, 'Burned', 'text-red-400');
    expect(burnButton(file.name).disabled).toBe(true);
    expect(removeButton(file.name).disabled).toBe(true);
    vi.advanceTimersByTime(1_000);
    fixture.detectChanges();
    expect(element.textContent).not.toContain(file.name);
    vi.useRealTimers();
    expect(element.textContent).not.toContain(uuid);
    expect(element.textContent).not.toContain('Recovery details');
    changes.next();
    const revoked = http.expectOne('/api/v2/transfer/' + uuid + '/status');
    changes.next();
    revoked.flush(null, { status: 401, statusText: 'Unauthorized' });
    changes.next();
    http.expectNone('/api/v2/transfer/' + uuid + '/status');
    await fixture.whenStable();
    expect(document.body.textContent).not.toContain(recoveryToken);
    expectUploadErrors('Sender status is unavailable.');
    expect(TestBed.inject(Location).path(true)).toBe('/upload/' + uuid);
  });

  function drop(...entries: (File | { folder: string })[]): void {
    const files = entries.map((entry) => ('folder' in entry ? new File([], entry.folder) : entry));
    const items = entries.map((entry) => ({
      kind: 'file',
      webkitGetAsEntry: () => ({ isDirectory: 'folder' in entry }),
    }));
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files, items, types: ['Files'] } });
    element.querySelector('.p-fileupload-content')!.dispatchEvent(event);
  }

  function shareButton(): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>('button[title="Standard share"]')!;
  }

  function deleteAllButton(): HTMLButtonElement | null {
    return element.querySelector<HTMLButtonElement>('button[aria-label="Delete all files"]');
  }

  async function confirmDeletion(
    trigger: HTMLButtonElement,
    action: 'Delete' | 'Remove' | 'Delete all',
  ): Promise<void> {
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    trigger.click();
    await fixture.whenStable();
    confirmationButton(action).click();
  }

  function queueButton(): HTMLButtonElement | null {
    const buttons = element.querySelectorAll<HTMLButtonElement>('.p-fileupload-header button');
    return Array.from(buttons).find(
      (button) => ['Pause', 'Resume'].includes(button.textContent.trim()),
    ) ?? null;
  }

  function statusMessage(): HTMLElement | null {
    return element.querySelector('app-transfer-message [role="status"]');
  }

  function expectStatus(text: string): void {
    const status = statusMessage();
    expect(status?.textContent?.replace(/\s+/g, ' ').trim()).toBe(text + ' · 0 transferred');
    expect(status?.classList.contains('p-message-secondary')).toBe(true);
  }

  function expectUploadErrors(...messages: string[]): void {
    const errors = element.querySelectorAll('p-fileupload p-message[role="alert"]');
    expect(Array.from(errors, (error) => error.textContent.trim())).toEqual(messages);
    const list = element.querySelector('.p-fileupload-file-list');
    if (list) {
      for (const error of errors) {
        expect(error.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
      }
      expect(list.querySelector('[role="alert"]')).toBeNull();
    }
  }

  function expectUploadFailure(...names: string[]): void {
    expectUploadErrors(...names.map((name) =>
      `Failure ${name} · No response received. Check your connection and select Retry upload.`,
    ));
  }

  it('only shows the retry control after a file fails to upload', async () => {
    const chooseIcon = chooseButton().querySelector('.pi-folder');
    expect(chooseIcon?.getAttribute('aria-hidden')).toBe('true');
    expect(chooseButton().textContent.trim()).toBe('Choose files');
    expect(chooseButton().title).toBe('Choose files');
    expect(element.querySelector('input[type="file"]')?.getAttribute('aria-label')).toBe(
      'Choose files',
    );
    expect(shareButton().getAttribute('aria-haspopup')).toBe('dialog');
    expect(retryButton()).toBeNull();

    const file = new File(['test'], 'sample.txt');
    select(file);
    failUpload(file.name);
    await fixture.whenStable();
    const retry = retryButton()!;
    expect(retry.querySelector('.pi-refresh')?.getAttribute('aria-hidden')).toBe('true');
    expect(retry.textContent.trim()).toBe('Retry upload');
    expect(retry.title).toBe('Retry failed uploads');
    expect(retry.disabled).toBe(false);
    expect(element.querySelectorAll('.p-fileupload-header button')[1]).toBe(retry);
  });

  it('keeps the Standard share label fixed and shows transfer totals while files remain', async () => {
    const content = element.querySelector('.p-fileupload-content')!;
    const emptyMessage = 'Drag and drop your files here to upload them.';
    expect(shareButton().textContent?.trim()).toBe('Standard share');
    expect(shareButton().disabled).toBe(true);
    expect(content.textContent).toContain(emptyMessage);
    expect(displayedFileGroups()).toEqual([]);
    expect(statusMessage()).toBeNull();

    const file = new File(['contents'], 'a.txt');
    select(file);
    await fixture.whenStable();
    expectStatus('0 of 1 file uploaded · 0 failed');
    const status = statusMessage()!;
    expect(status.classList).toContain('text-orange-400');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('aria-atomic')).toBe('true');
    expect(status.querySelector('button')).toBeNull();
    expect(
      shareButton().compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(
      status.compareDocumentPosition(fileRow(file.name)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    succeedRequest(http.expectOne({ method: 'POST', url: `/api/v2/upload/${uuid}` }));
    await fixture.whenStable();
    expect(shareButton().textContent?.trim()).toBe('Standard share');
    expect(shareButton().disabled).toBe(false);
    expect(content.textContent).not.toContain(emptyMessage);
    expect(displayedFileGroups()).toEqual([['a.txt']]);
    expectStatus('1 of 1 file uploaded · 0 failed');
    expect(status.classList).toContain('text-green-400');
    expect(status.classList).not.toContain('text-orange-400');

    await confirmDeletion(removeButton(file.name), 'Delete');
    await fixture.whenStable();
    expectStatus('1 of 1 file uploaded · 0 failed');
    expectRemoveButton(file.name, { loading: true, disabled: true });
    expect(shareButton().disabled).toBe(true);
    deleteRequest('a.txt').error(new ProgressEvent('error'));
    await fixture.whenStable();
    expectStatus('1 of 1 file uploaded · 0 failed');
    expectRemoveButton(file.name, { loading: false, disabled: false });
    expect(shareButton().disabled).toBe(false);
    await confirmDeletion(removeButton(file.name), 'Delete');
    vi.useFakeTimers();
    deleteRequest('a.txt').flush(null);
    fixture.detectChanges();
    expect(shareButton().textContent?.trim()).toBe('Standard share');
    expect(shareButton().disabled).toBe(true);
    expect(chooseButton().disabled).toBe(false);
    expect(content.textContent).not.toContain(emptyMessage);
    expect(removeButton(file.name).disabled).toBe(true);
    expect(fileRow(file.name).querySelector('button:enabled')).toBeNull();
    vi.advanceTimersByTime(999);
    fixture.detectChanges();
    expectFileStatus(file.name, 'Deleted', 'text-red-400');
    expect(burnButton(file.name).disabled).toBe(true);
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(content.textContent).toContain(emptyMessage);
    expect(displayedFileGroups()).toEqual([]);
    expect(statusMessage()).toBeNull();
  });

  it('pauses uploads across selections and shares completed files until Resume', async () => {
    const [first, second, third, fourth] = ['a', 'b', 'c', 'd'].map(
      (name) => new File([name], name + '.txt'),
    );
    expect(queueButton()).toBeNull();
    select(first, second);
    select(third);
    succeed(first);
    const active = uploadRequest(second.name);
    active.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    await fixture.whenStable();

    const control = queueButton()!;
    expect(control.textContent.trim()).toBe('Pause');
    expect(control.title).toBe('Pause');
    expect(control.getAttribute('aria-label')).toBe('Pause');
    expect(control.classList).not.toContain('p-button-secondary');
    expect(
      control.compareDocumentPosition(shareButton()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(control.querySelector('.pi-pause-circle')?.getAttribute('aria-hidden')).toBe('true');
    expect(shareButton().disabled).toBe(true);
    expect(shareButton().querySelector('.p-button-loading-icon')).not.toBeNull();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('50');

    control.focus();
    control.click();
    await fixture.whenStable();
    expect(active.cancelled).toBe(true);
    expect(document.activeElement).toBe(control);
    expect(control.textContent.trim()).toBe('Resume');
    expect(control.title).toBe('Resume');
    expect(control.getAttribute('aria-label')).toBe('Resume');
    expect(control.classList).not.toContain('p-button-secondary');
    expect(control.querySelector('.pi-play-circle')?.getAttribute('aria-hidden')).toBe('true');
    expect(shareButton().disabled).toBe(false);
    expect(shareButton().querySelector('.pi-share-alt')?.getAttribute('aria-hidden')).toBe('true');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(element.querySelector('[role="progressbar"]')).toBeNull();
    expectRemoveButton(second.name, { loading: false, disabled: false });
    expectStatus('1 of 3 files uploaded · 0 failed');
    drop(fourth);
    await fixture.whenStable();
    http.expectNone(() => true);
    expect(uploader.files).toEqual([second, third, fourth]);

    control.click();
    await fixture.whenStable();
    expect(shareButton().disabled).toBe(true);
    expect(control.textContent.trim()).toBe('Pause');
    expect(progressBar().getAttribute('aria-valuenow')).toBe('25');
    succeed(second, third, fourth);
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([first, second, third, fourth]);
    expectStatus('4 of 4 files uploaded · 0 failed');
    expect(queueButton()).toBeNull();
    expect(shareButton().disabled).toBe(false);
    expect(shareButton().querySelector('.p-button-loading-icon')).toBeNull();
    expect(uuidv4).toHaveBeenCalledOnce();
  });

  it('hides Resume after the last paused file is removed', async () => {
    const file = new File([], 'paused.txt');
    select(file);
    const active = uploadRequest(file.name);
    await fixture.whenStable();
    queueButton()!.click();
    await fixture.whenStable();
    expect(active.cancelled).toBe(true);
    expect(shareButton().disabled).toBe(true);
    expect(shareButton().querySelector('.p-button-loading-icon')).toBeNull();
    await confirmDeletion(removeButton(file.name), 'Remove');
    await fixture.whenStable();
    expect(queueButton()).toBeNull();
    expect(uploader.files).toEqual([]);
    select(file);
    succeed(file);
    await fixture.whenStable();
    expectStatus('1 of 1 file uploaded · 0 failed');
  });

  it('keeps Share Files closed after consecutive uploads and burn changes', async () => {
    const first = new File(['a'], 'first.txt');
    const last = new File(['b'], 'last.txt');
    const share = () => document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
    select(first);
    select(last);
    succeed(first);
    await fixture.whenStable();
    expect(share()).toBeNull();
    succeed(last);
    await fixture.whenStable();
    expect(share()).toBeNull();
    expect(shareButton().disabled).toBe(false);
    element.querySelector<HTMLButtonElement>('button[aria-label="Burn all"]')!.click();
    http.expectOne('/api/v2/transfer/' + uuid + '/burn').flush(null);
    await fixture.whenStable();
    expect(share()).toBeNull();
    const added = new File(['c'], 'added.txt');
    select(added);
    succeed(added);
    await fixture.whenStable();
    expect(share()).toBeNull();
    expect(shareButton().disabled).toBe(false);
  });

  it('keeps the upload status visible without a separate success alert', async () => {
    vi.useFakeTimers();
    const file = new File([], 'a.txt');
    select(file);
    succeed(file);
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expectStatus('1 of 1 file uploaded · 0 failed');
    const status = statusMessage();

    await vi.advanceTimersByTimeAsync(4000);
    fixture.detectChanges();

    expect(statusMessage()).toBe(status);
    expectStatus('1 of 1 file uploaded · 0 failed');
  });

  it.each(['header close', 'Escape', 'Cancel'] as const)(
    'opens Share Files on request, restores focus after %s, and supports reopening',
    async (action) => {
      const file = new File(['contents'], 'a.txt');
      select(file);
      succeedRequest(http.expectOne({ method: 'POST', url: `/api/v2/upload/${uuid}` }));
      await fixture.whenStable();

      const trigger = shareButton();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      trigger.click();
      await fixture.whenStable();
      const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
      expect(dialog?.textContent).toContain('Share Files');
      const url = new URL(`download/${uuid}`, document.baseURI).href;
      const writeText = mockClipboard();
      dialogButton(dialog, 'Copy link').click();
      expect(writeText).toHaveBeenCalledExactlyOnceWith(url);
      expect(dialog.querySelector('.p-dialog-footer')).toBeNull();
      const close = dialog.querySelector<HTMLButtonElement>('[aria-label="Close share dialog"]')!;
      close.focus();

      if (action === 'header close') {
        close.click();
      } else if (action === 'Cancel') {
        dialogButton(dialog, 'Cancel').click();
      } else {
        close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
      await fixture.whenStable();

      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(trigger);
      trigger.click();
      await fixture.whenStable();
      dialogButton(document.querySelector<HTMLElement>('[role="dialog"]')!, 'Copy link').click();
      expect(writeText).toHaveBeenNthCalledWith(2, url);
      document.querySelector<HTMLButtonElement>('[aria-label="Close share dialog"]')!.click();
      await fixture.whenStable();
    },
  );

  function succeedRequest(request: TestRequest, expiresAt?: string): void {
    const saved = flushUpload(request, expiresAt);
    published.set(saved.filename, saved.uuid);
  }

  function uploadRequest(name: string): TestRequest {
    return http.expectOne(
      (request) =>
        request.method === 'POST' &&
        request.url === '/api/v2/upload/' + uuid &&
        uploadedName(request) === name,
    );
  }

  function deleteRequest(name: string): TestRequest {
    const request = http.expectOne({
      method: 'DELETE',
      url: `/api/v2/upload/${uuid}/${published.get(name)}`,
    });
    expect(request.request.headers.get('Authorization')).toBe('Bearer ' + 'a'.repeat(43));
    return request;
  }

  function succeed(...files: File[]): void {
    for (const file of files) {
      succeedRequest(uploadRequest(file.name));
    }
  }

  function failUpload(name: string): void {
    uploadRequest(name).error(new ProgressEvent('error'));
    uploadRequest(name).error(new ProgressEvent('error'));
  }

  function expectUploadFile(request: TestRequest, file: File): void {
    expect((request.request.body as FormData).get('file')).toMatchObject({
      name: file.name,
      size: file.size,
      type: file.type,
    });
  }

  function retryButton(): HTMLButtonElement | null {
    return element.querySelector<HTMLButtonElement>('button[aria-label="Retry upload"]');
  }

  function chooseButton(): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>('button[aria-label="Choose files"]')!;
  }

  function fileRow(name: string): HTMLElement {
    const row = Array.from(element.querySelectorAll<HTMLElement>('.p-fileupload-file')).find(
      (candidate) => candidate.textContent?.includes(name),
    );
    expect(row).toBeDefined();
    return row!;
  }

  function expectFileStatus(name: string, label: string, color: string): void {
    const status = fileRow(name).querySelector(`app-transfer-status p-badge.${color}`);
    expect(status?.textContent?.trim()).toBe(label);
  }

  function displayedFileGroups(): string[][] {
    return Array.from(element.querySelectorAll('.p-fileupload-file-list'), (list) =>
      Array.from(list.querySelectorAll('.p-fileupload-file'), (row) =>
        row.querySelector('p')!.textContent!.trim(),
      ),
    );
  }

  function burnButton(name: string): HTMLButtonElement {
    return fileRow(name).querySelector<HTMLButtonElement>('button[aria-label^="Burn after download"]')!;
  }

  function removeButton(name: string): HTMLButtonElement {
    return fileRow(name).querySelector<HTMLButtonElement>('button[aria-label^="Remove "]')!;
  }

  function expectRemoveButton(name: string, state: { loading: boolean; disabled: boolean }): void {
    const button = removeButton(name);
    expect(button.getAttribute('aria-label')).toBe(`Remove ${name}`);
    expect(button.disabled).toBe(state.disabled);
    expect(button.querySelector('.p-button-loading-icon') !== null).toBe(state.loading);
    expect(button.querySelector('.pi-times') !== null).toBe(!state.loading);
    expect(
      button.querySelector('.p-button-loading-icon, .pi-times')?.getAttribute('aria-hidden'),
    ).toBe('true');
  }

  function progressBar(): HTMLElement {
    const bar = element.querySelector<HTMLElement>(
      '[role="progressbar"][aria-label="Overall upload progress"]',
    );
    expect(bar).not.toBeNull();
    return bar!;
  }

  it.each(['picker', 'drop'] as const)(
    'prepends each %s batch and uploads it oldest first after earlier batches',
    async (source) => {
      const firstBatch = [
        new File([], 'a.txt', { type: 'text/plain', lastModified: 4000 }),
        new File([], 'z.txt', { type: 'text/plain', lastModified: 2000 }),
        new File([], 'm.pdf', { type: 'application/pdf', lastModified: 2500 }),
      ];
      const secondBatch = [
        new File([], 'b.txt', { type: 'text/plain', lastModified: 3000 }),
        new File([], 'c.pdf', { type: 'application/pdf', lastModified: 500 }),
      ];
      const thirdBatch = [
        new File([], 'y.txt', { lastModified: 8000 }),
        new File([], 'x.txt', { lastModified: 7000 }),
      ];
      const firstByDate = [firstBatch[1], firstBatch[2], firstBatch[0]];
      const queue = [...firstByDate, secondBatch[1], secondBatch[0], thirdBatch[1], thirdBatch[0]];
      const addFiles = source === 'picker' ? select : drop;
      addFiles(...firstBatch);
      const first = uploadRequest('z.txt');
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([['z.txt', 'm.pdf', 'a.txt']]);
      const firstRow = fileRow('z.txt');
      expectRemoveButton('z.txt', { loading: true, disabled: true });

      fixture.detectChanges();
      fixture.detectChanges();
      expect(uploader.files).toEqual(firstByDate);
      expect(displayedFileGroups()).toEqual([['z.txt', 'm.pdf', 'a.txt']]);

      addFiles(...secondBatch);
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([['c.pdf', 'b.txt', 'z.txt', 'm.pdf', 'a.txt']]);
      addFiles(...thirdBatch);
      await fixture.whenStable();
      const displayed = ['x.txt', 'y.txt', 'c.pdf', 'b.txt', 'z.txt', 'm.pdf', 'a.txt'];
      expect(uploader.files).toEqual(queue);
      expect(displayedFileGroups()).toEqual([displayed]);
      expect(fileRow('z.txt')).toBe(firstRow);
      expectRemoveButton('z.txt', { loading: true, disabled: true });
      http.expectNone(() => true);

      succeedRequest(first);
      for (const file of queue.slice(1)) {
        const request = uploadRequest(file.name);
        http.expectNone(() => true);
        await fixture.whenStable();
        expect(displayedFileGroups()).toEqual([displayed]);
        expectRemoveButton(file.name, { loading: true, disabled: true });
        expect(fileRow('z.txt')).toBe(firstRow);
        expect(firstRow.textContent).toContain('Uploaded');
        succeedRequest(request);
      }

      await fixture.whenStable();
      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles).toEqual(queue);
      expect(displayedFileGroups()).toEqual([displayed]);
      expect(fileRow('z.txt')).toBe(firstRow);
      expectStatus('7 of 7 files uploaded · 0 failed');
    },
  );

  it('preserves selection order for equal dates through upload failures and retries', async () => {
    const first = new File([], 'z.txt', { lastModified: 1000 });
    const second = new File([], 'a.txt', { lastModified: 1000 });
    const oldest = new File([], 'oldest.txt', { lastModified: 0 });
    const displayed = ['oldest.txt', 'z.txt', 'a.txt'];
    select(first, second, oldest);
    await fixture.whenStable();
    expect(uploader.files).toEqual([oldest, first, second]);
    expect(displayedFileGroups()).toEqual([displayed]);

    succeed(oldest);
    failUpload(first.name);
    succeed(second);
    await fixture.whenStable();
    expect(displayedFileGroups()).toEqual([displayed]);
    const failedRow = fileRow(first.name);

    retryButton()!.click();
    succeed(first);
    await fixture.whenStable();
    expect(displayedFileGroups()).toEqual([displayed]);
    expect(fileRow(first.name)).toBe(failedRow);
    expect(failedRow.textContent).toContain('Uploaded');

    fixture.detectChanges();
    fixture.detectChanges();
    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([oldest, second, first]);
    expect(displayedFileGroups()).toEqual([displayed]);
  });

  it('retries failures in original batch and file order after queued work without moving rows', async () => {
    const firstBatch = [
      new File([], 'a-newer.txt', { lastModified: 3000 }),
      new File([], 'a-older.txt', { lastModified: 2000 }),
    ];
    const secondBatch = [
      new File([], 'b-newer.txt', { lastModified: 4000 }),
      new File([], 'b-older.txt', { lastModified: 0 }),
    ];
    select(...firstBatch);
    drop(...secondBatch);
    const retryOrder = [firstBatch[1], firstBatch[0], secondBatch[1], secondBatch[0]];
    for (const file of retryOrder) {
      failUpload(file.name);
    }
    await fixture.whenStable();
    const batches = ['b-older.txt', 'b-newer.txt', 'a-older.txt', 'a-newer.txt'];
    expect(displayedFileGroups()).toEqual([batches]);

    const waiting = new File([], 'waiting.txt', { lastModified: 5000 });
    select(waiting);
    const active = uploadRequest(waiting.name);
    await fixture.whenStable();
    const displayed = [waiting.name, ...batches];
    retryButton()!.click();
    uploader.uploadHandler.emit({ files: uploader.files });
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(displayedFileGroups()).toEqual([displayed]);
    expectRemoveButton(waiting.name, { loading: true, disabled: true });
    expect(retryButton()).toBeNull();

    succeedRequest(active);
    for (const file of retryOrder) {
      const request = uploadRequest(file.name);
      http.expectNone(() => true);
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([displayed]);
      expectRemoveButton(file.name, { loading: true, disabled: true });
      succeedRequest(request);
    }
    await fixture.whenStable();
    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([waiting, ...retryOrder]);
    expect(displayedFileGroups()).toEqual([displayed]);
    expectStatus('5 of 5 files uploaded · 0 failed');
  });

  it.each([
    { name: 'report.pdf', type: 'application/pdf' },
    { name: 'notes.txt', type: 'text/plain' },
    { name: 'unknown.bin', type: '' },
  ])('shows a file icon for $name before and after upload', async ({ name, type }) => {
    const file = new File(['contents'], name, { type });
    select(file);
    const request = http.expectOne(`/api/v2/upload/${uuid}`);
    await fixture.whenStable();

    expect(fileRow(name).querySelector('img')).toBeNull();
    expect(fileRow(name).querySelector('.pi-file')?.getAttribute('aria-hidden')).toBe('true');
    expect(fileRow(name).textContent).toContain('Pending');
    expect(fileRow(name).textContent).toContain('8 B');

    succeedRequest(request);
    await fixture.whenStable();

    expect(fileRow(name).querySelector('img')).toBeNull();
    expect(fileRow(name).querySelector('.pi-file')).not.toBeNull();
    expect(fileRow(name).textContent).toContain('Uploaded');
    expect(removeButton(name).getAttribute('aria-label')).toBe(
      `Remove ${name}`,
    );
  });

  it('shows Uploaded immediately and never requests a listing during uploads or retries', async () => {
    const first = new File([], 'first.txt');
    const last = new File([], 'last.txt');
    select(first, last);
    succeed(first);
    fixture.detectChanges();
    expectFileStatus(first.name, 'Uploaded', 'text-green-400');
    http.expectNone((request) => request.url.includes('/download/'));

    failUpload(last.name);
    await fixture.whenStable();
    http.expectNone(() => true);
    expectStatus('1 of 2 files uploaded · 1 failed');

    retryButton()!.click();
    failUpload(last.name);
    await fixture.whenStable();
    http.expectNone(() => true);
    expectUploadFailure(last.name);
  });

  it('keeps the last confirmed deadline after a rejected upload and retry', () => {
    vi.useFakeTimers();
    const first = new File([], 'a.txt');
    const second = new File([], 'b.txt');
    const initial = new Date(Date.now() + 1000).toISOString();
    const later = new Date(Date.now() + 60_000).toISOString();
    select(first, second);
    uploadRequest(first.name).flush(
      uploadResponse(first, initial),
      { headers: { 'Transfer-Expires-At': initial } },
    );
    const pending = uploadRequest(second.name);
    const headers = new HttpHeaders({ 'Transfer-Expires-At': later });
    pending.event(new HttpHeaderResponse({ status: 200, headers }));
    pending.error(new ProgressEvent('error'));
    uploadRequest(second.name).flush(null, {
      status: 415, statusText: 'Unsupported Media Type', headers,
    });
    fixture.detectChanges();
    expectUploadErrors('Rejected b.txt · This upload format isn’t supported.');
    expect(displayedFileGroups()).toEqual([[first.name]]);
    expect(retryButton()).toBeNull();
    expect(shareButton().disabled).toBe(false);
    vi.advanceTimersByTime(1000);
    const status = http.expectOne({ method: 'HEAD', url: '/api/v2/transfer/' + uuid });
    expect(status.request.headers.has('Authorization')).toBe(false);
    status.flush(null, { status: 404, statusText: 'Expired' });
    fixture.detectChanges();
    expect(shareButton().disabled).toBe(true);
  });

  it('disables sharing expired files and starts a new Standard transfer after a 404', () => {
    vi.useFakeTimers();
    uuidv4.mockReturnValue(nextUuid);
    const first = new File([], 'a.txt');
    const expiresAt = new Date(Date.now() + 1000).toISOString();
    const deadline = new Date(Date.now() + 2000).toISOString();
    const item = uploadResponse(first, expiresAt);
    select(first);
    uploadRequest(first.name).flush(item, { headers: { 'Transfer-Expires-At': deadline } });
    fixture.detectChanges();
    expect(shareButton().disabled).toBe(false);
    vi.advanceTimersByTime(1000);
    fixture.detectChanges();
    expectFileStatus(first.name, 'Expired', 'text-surface-300');
    expect(shareButton().disabled).toBe(true);
    expectStatus('1 of 1 file uploaded · 0 failed · 1 expired');
    vi.advanceTimersByTime(1000);
    const status = http.expectOne({ method: 'HEAD', url: '/api/v2/transfer/' + uuid });
    expect(status.request.headers.has('Authorization')).toBe(false);
    status.flush(null, { status: 404, statusText: 'Expired' });
    fixture.detectChanges();
    expect(uploader.uploadedFiles).toEqual([]);
    expect(displayedFileGroups()).toEqual([]);
    select(first);
    succeedRequest(http.expectOne({ method: 'POST', url: '/api/v2/upload/' + nextUuid }));
    fixture.detectChanges();
    expect(shareButton().disabled).toBe(false);
  });

  it('keeps the access warning inside the upload card after clearing an unverified transfer', () => {
    vi.useFakeTimers();
    uuidv4.mockReturnValue(nextUuid);
    const file = new File(['test'], 'one.txt');
    const deadline = new Date(Date.now() + 1000).toISOString();
    select(file);
    uploadRequest(file.name).flush(uploadResponse(file), {
      headers: { 'Transfer-Expires-At': deadline },
    });
    vi.advanceTimersByTime(1000);
    http.expectOne({ method: 'HEAD', url: '/api/v2/transfer/' + uuid }).flush(null, {
      status: 503, statusText: 'Unavailable',
    });
    fixture.detectChanges();
    expect(displayedFileGroups()).toEqual([]);
    expectUploadErrors('Could not verify access to the previous transfer. Start a new transfer.');
  });

  it('uses the upload deadline for the time and enables sharing without any further request', async () => {
    const file = new File([], 'empty.txt');
    const expiresAt = new Date(Date.now() + 90_000).toISOString();
    select(file);
    succeedRequest(uploadRequest(file.name), expiresAt);
    await fixture.whenStable();
    expectFileStatus(file.name, 'Uploaded', 'text-green-400');
    expectStatus('1 of 1 file uploaded · 0 failed');
    expect(shareButton().disabled).toBe(false);
    expect(fileRow(file.name).querySelector('time')?.dateTime).toBe(expiresAt);
    http.expectNone(() => true);
  });

  it('clears Standard credentials and cancels pending uploads when the page is cached', async () => {
    const create = vi.mocked(TestBed.inject(TransferApi).createTransfer);
    uuidv4.mockReturnValue(nextUuid);
    const first = new File([], 'first.txt');
    select(first, new File([], 'second.txt'), new File([], 'third.txt'));
    succeed(first);
    const pending = uploadRequest('second.txt');
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    await fixture.whenStable();
    expect(create).toHaveBeenCalledExactlyOnceWith(uuid);
    expect(pending.cancelled).toBe(true);
    expect(displayedFileGroups()).toEqual([]);
    expect(shareButton().disabled).toBe(true);
    select(first);
    expect(create).toHaveBeenLastCalledWith(nextUuid);
    succeedRequest(http.expectOne('/api/v2/upload/' + nextUuid));
    await fixture.whenStable();
    expect(shareButton().disabled).toBe(false);
  });

  it('releases each expired upload preview once and keeps later images available', () => {
    vi.useFakeTimers();
    let nextUrl = 0;
    const { revoke } = mockObjectUrls(() => `blob:preview-${++nextUrl}`);
    const first = new File(['one'], 'one.png', { type: 'image/png' });
    const second = new File(['two'], 'two.png', { type: 'image/png' });
    select(first, second);
    succeedRequest(uploadRequest(first.name), new Date(Date.now() + 1000).toISOString());
    succeedRequest(uploadRequest(second.name), new Date(Date.now() + 2000).toISOString());
    fixture.detectChanges();
    expect(revoke).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    fixture.detectChanges();
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:preview-1');
    expect(fileRow(first.name).querySelector('img')).toBeNull();
    expect(fileRow(second.name).querySelector('img')?.src).toBe('blob:preview-2');
    expect(shareButton().disabled).toBe(false);

    fixture.destroy();
    expect(revoke).toHaveBeenNthCalledWith(2, 'blob:preview-2');
    expect(revoke).toHaveBeenCalledTimes(2);
  });

  it('keeps image previews alongside file icons as a mixed selection completes', async () => {
    const { create: createObjectUrl } = mockObjectUrls(() => 'blob:image-preview');
    const image = new File(['image'], 'photo.png', { type: 'image/png' });
    const document = new File(['document'], 'report.pdf', { type: 'application/pdf' });
    select(image, document);
    const request = uploadRequest(image.name);
    http.expectNone(() => true);
    await fixture.whenStable();

    expect(createObjectUrl).toHaveBeenCalledExactlyOnceWith(image);
    const imagePreview = fileRow(image.name).querySelector('app-file-preview')!;
    const thumbnail = imagePreview.querySelector('img')!;
    expect(thumbnail.getAttribute('src')).toBe('blob:image-preview');
    expect(thumbnail.alt).toBe('Preview of photo.png');
    expect(fileRow(image.name).querySelector('.pi-file')).toBeNull();
    expect(fileRow(document.name).querySelector('img')).toBeNull();
    expect(fileRow(document.name).querySelector('.pi-file')).not.toBeNull();
    expect(removeButton(image.name).disabled).toBe(true);
    expect(removeButton(document.name).disabled).toBe(true);
    expect(imagePreview.querySelector('button')).toBeNull();
    expect(fileRow(image.name).textContent).toContain('5 B');
    vi.useFakeTimers();
    thumbnail.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    vi.useRealTimers();
    const preview = imagePreview.querySelector('figure')!;
    expect(preview.querySelector('img')?.getAttribute('src')).toBe('blob:image-preview');
    const caption = preview.querySelector('figcaption')!;
    expect(caption.textContent).toContain(image.name);
    expect(caption.querySelector('app-file-metadata')?.textContent?.trim()).toBe('5 B');
    thumbnail.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    const expiresAt = new Date(new Date().getFullYear() + 1, 11, 17, 16, 34).toISOString();
    succeedRequest(request, expiresAt);
    await fixture.whenStable();

    expect(imagePreview.querySelector('figure')).toBeNull();
    expect(fileRow(image.name).textContent).toContain('Uploaded');
    expect(fileRow(document.name).textContent).toContain('Pending');
    expect(removeButton(image.name).disabled).toBe(true);
    expect(removeButton(document.name).disabled).toBe(true);

    succeed(document);
    await fixture.whenStable();

    http.expectNone(() => true);
    const details = /5 B\s+· Expires Dec 17, 4:34 PM/;
    expect(fileRow(image.name).textContent).toMatch(details);
    expect(fileRow(document.name).querySelector('time')).not.toBeNull();
    vi.useFakeTimers();
    thumbnail.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    vi.useRealTimers();
    expect(imagePreview.querySelector('figcaption')?.textContent).toMatch(details);
    expect(imagePreview.querySelector('time')?.dateTime).toBe(expiresAt);
    expect(fileRow(image.name).querySelector('img')?.getAttribute('src')).toBe(
      'blob:image-preview',
    );
    expect(fileRow(document.name).querySelector('.pi-file')).not.toBeNull();
    expectFileStatus(document.name, 'Uploaded', 'text-green-400');
    expect(removeButton(image.name).disabled).toBe(false);
    expect(removeButton(document.name).disabled).toBe(false);
    expect(createObjectUrl).toHaveBeenCalledOnce();
  });

  it('retires the old row and preview when the API replaces the same stored file', async () => {
    let nextUrl = 0;
    const { revoke } = mockObjectUrls(() => `blob:preview-${++nextUrl}`);
    const first = new File(['a'], 'Photo.png', { type: 'image/png' });
    const replacement = new File(['b'], 'photo.png', { type: 'image/png' });
    select(first, replacement);
    uploadRequest(first.name).flush({ ...uploadResponse(first), filename: 'photo.png' });
    succeed(replacement);
    await fixture.whenStable();

    expect(displayedFileGroups()).toEqual([[replacement.name]]);
    expect(uploader.uploadedFiles).toEqual([replacement]);
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:preview-1');
    expect(fileRow(replacement.name).querySelector('img')?.src).toBe('blob:preview-2');
    await confirmDeletion(removeButton(replacement.name), 'Delete');
    deleteRequest(replacement.name).flush(null);
    await fixture.whenStable();
    expectFileStatus(replacement.name, 'Deleted', 'text-red-400');
    expect(fileRow(replacement.name).querySelector('img')).toBeNull();
    expect(revoke).toHaveBeenNthCalledWith(2, 'blob:preview-2');
  });

  it('releases duplicate, replaced, removed and remaining previews without regenerating them on upload', async () => {
    let nextUrl = 0;
    const { create, revoke } = mockObjectUrls(() => `blob:preview-${++nextUrl}`);

    const image = (name: string, contents = 'image') =>
      new File([contents], name, { type: 'image/png' });
    const first = image('a.png');
    const second = image('b.png');
    const third = image('c.png');
    select(first, image(first.name, 'duplicate'));
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:preview-2');

    select(second, third);
    expect(revoke).toHaveBeenNthCalledWith(2, 'blob:preview-1');
    succeed(first);
    failUpload(second.name);
    succeed(third);
    await fixture.whenStable();
    expect(create).toHaveBeenCalledTimes(5);
    expect(fileRow(first.name).querySelector('img')?.src).toBe('blob:preview-3');

    await confirmDeletion(removeButton(second.name), 'Remove');
    await fixture.whenStable();
    expect(revoke).toHaveBeenNthCalledWith(3, 'blob:preview-4');
    await confirmDeletion(removeButton(first.name), 'Delete');
    deleteRequest('a.png').error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(revoke).toHaveBeenCalledTimes(3);
    expect(fileRow(first.name).querySelector('img')?.src).toBe('blob:preview-3');

    await confirmDeletion(removeButton(first.name), 'Delete');
    deleteRequest('a.png').flush(null);
    expect(revoke).toHaveBeenNthCalledWith(4, 'blob:preview-3');
    fixture.destroy();
    expect(revoke).toHaveBeenNthCalledWith(5, 'blob:preview-5');
    expect(revoke).toHaveBeenCalledTimes(5);
  });

  it('keeps cumulative upload totals across overlapping and later selections', async () => {
    select(new File([], 'first.txt'), new File([], 'second.txt'));
    succeedRequest(uploadRequest('first.txt'));
    select(new File([], 'third.txt'));
    succeedRequest(uploadRequest('second.txt'));
    await fixture.whenStable();
    expectStatus('2 of 3 files uploaded · 0 failed');

    succeedRequest(uploadRequest('third.txt'));
    await fixture.whenStable();
    expectStatus('3 of 3 files uploaded · 0 failed');

    select(new File([], 'fourth.txt'), new File([], 'fifth.txt'));
    await fixture.whenStable();
    expectStatus('3 of 5 files uploaded · 0 failed');
    succeedRequest(uploadRequest('fourth.txt'));
    succeedRequest(uploadRequest('fifth.txt'));
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toHaveLength(5);
    expectStatus('5 of 5 files uploaded · 0 failed');
  });

  it.each([true, false])(
    'updates the upload summary after retrying (queue still active: %s)',
    async (queueActive) => {
      select(new File([], 'failed.txt'), new File([], 'completed.txt'));
      failUpload('failed.txt');
      const active = uploadRequest('completed.txt');
      if (!queueActive) {
        succeedRequest(active);
      }
      await fixture.whenStable();

      expectUploadFailure('failed.txt');
      retryButton()!.click();
      if (queueActive) {
        http.expectNone(() => true);
        succeedRequest(active);
      }
      succeedRequest(uploadRequest('failed.txt'));
      await fixture.whenStable();

      expectStatus('2 of 2 files uploaded · 0 failed');
      expect(statusMessage()?.classList).toContain('text-green-400');
    },
  );

  it('renders blended progress while uploading and resets for a new run', async () => {
    expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
    const small = new File(['a'.repeat(100)], 'small.txt');
    const large = new File(['b'.repeat(300)], 'large.txt');
    select(small, large);
    const first = uploadRequest(small.name);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expect(element.querySelector('p-fileupload [role="progressbar"]')).toBeNull();
    first.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 200 });
    await fixture.whenStable();

    expect(progressBar().getAttribute('aria-valuenow')).toBe('19');
    expect(progressBar().querySelector<HTMLElement>('.p-progressbar-value')?.style.width).toBe(
      '19%',
    );
    expect(uploader.uploadedFiles).toEqual([]);
    expect(chooseButton().disabled).toBe(false);
    expect(removeButton(small.name).disabled).toBe(true);

    const added = new File(['c'.repeat(100)], 'added.txt');
    select(added);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('13');
    succeedRequest(first);
    const second = uploadRequest(large.name);
    second.event({ type: HttpEventType.UploadProgress, loaded: 300, total: 1200 });
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('38');
    succeedRequest(second);
    const last = uploadRequest(added.name);
    last.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('99');
    expect(uploader.uploadedFiles).toEqual([small, large]);

    succeedRequest(last);
    await fixture.whenStable();
    expect(uploader.files).toEqual([]);
    expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
    expectStatus('3 of 3 files uploaded · 0 failed');

    const later = new File(['d'], 'later.txt');
    select(later);
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    succeed(later);
    await fixture.whenStable();
    expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
    expectStatus('4 of 4 files uploaded · 0 failed');
  });

  it('moves the remove-button spinner as individual uploads complete', async () => {
    const first = new File(['a'], 'a.txt');
    const second = new File(['b'], 'b.txt');
    select(first, second);
    const request = uploadRequest(first.name);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(uploader.disabled).toBeFalsy();
    expect(element.querySelector<HTMLInputElement>('input[type="file"]')?.disabled).toBe(false);
    expect(chooseButton().matches(':disabled')).toBe(false);
    expectRemoveButton(first.name, { loading: true, disabled: true });
    expectRemoveButton(second.name, { loading: false, disabled: true });

    request.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    await fixture.whenStable();
    expectRemoveButton(first.name, { loading: true, disabled: true });
    expectRemoveButton(second.name, { loading: false, disabled: true });

    succeedRequest(request);
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([first]);
    expect(uploader.files).toEqual([second]);
    expect(fileRow('a.txt').textContent).toContain('Uploaded');
    expect(fileRow('b.txt').textContent).toContain('Pending');
    expectRemoveButton(first.name, { loading: false, disabled: true });
    expectRemoveButton(second.name, { loading: true, disabled: true });
    expect(retryButton()).toBeNull();
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');

    succeed(second);
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([first, second]);
    expect(uploader.files).toEqual([]);
    expect(fileRow('b.txt').textContent).toContain('Uploaded');
    expect(uploader.disabled).toBeFalsy();
    expect(retryButton()).toBeNull();
    expectRemoveButton(first.name, { loading: false, disabled: false });
    expectRemoveButton(second.name, { loading: false, disabled: false });
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expectStatus('2 of 2 files uploaded · 0 failed');
    http.expectNone(() => true);
  });

  it('completes an automatic retry without an error or duplicate uploaded files', async () => {
    const file = new File(['contents'], 'retry.txt');
    select(file);
    const request = uploadRequest(file.name);
    request.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    request.error(new ProgressEvent('error'));
    await fixture.whenStable();

    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expect(retryButton()).toBeNull();
    expect(uploader.uploadedFiles).toEqual([]);
    expect(uploader.files).toEqual([file]);
    expectRemoveButton(file.name, { loading: true, disabled: true });
    expectFileStatus(file.name, 'Pending', 'text-orange-400');
    expectStatus('0 of 1 file uploaded · 0 failed');

    succeed(file);
    await fixture.whenStable();

    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([file]);
    expect(shareButton().textContent?.trim()).toBe('Standard share');
    expectStatus('1 of 1 file uploaded · 0 failed');
    expectFileStatus(file.name, 'Uploaded', 'text-green-400');
    expectRemoveButton(file.name, { loading: false, disabled: false });
    http.expectNone(() => true);
  });

  it('reports mixed results after the queue finishes and retries only failed files', async () => {
    const failed = new File(['a'], 'failed.txt');
    const completed = new File(['b'], 'completed.txt');
    select(failed, completed);
    for (let attempt = 0; attempt < 2; attempt++) {
      uploadRequest(failed.name).flush(
        { statusCode: 500, message: 'Storage unavailable' },
        { status: 500, statusText: 'Internal Server Error' },
      );
    }
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expectRemoveButton(failed.name, { loading: false, disabled: true });
    expectRemoveButton(completed.name, { loading: true, disabled: true });
    expectFileStatus(failed.name, 'Failed', 'text-red-400');
    expectFileStatus(completed.name, 'Pending', 'text-orange-400');
    expectStatus('0 of 2 files uploaded · 1 failed');
    expect(statusMessage()?.classList).toContain('text-red-400');

    succeed(completed);
    await fixture.whenStable();

    expect(uploader.files).toEqual([failed]);
    expect(uploader.uploadedFiles).toEqual([completed]);
    expectFileStatus(failed.name, 'Failed', 'text-red-400');
    expectFileStatus(completed.name, 'Uploaded', 'text-green-400');
    expectRemoveButton(failed.name, { loading: false, disabled: false });
    expectRemoveButton(completed.name, { loading: false, disabled: false });
    expectUploadErrors('Failure failed.txt · The server can’t save files right now. Try again later.');
    expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
    expectStatus('1 of 2 files uploaded · 1 failed');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(retryButton()?.matches(':disabled')).toBe(false);
    expect(element.querySelector('p-fileupload [role="progressbar"]')).toBeNull();

    retryButton()!.click();
    const retry = http.expectOne(`/api/v2/upload/${uuid}`);
    expect(uploadedName(retry.request)).toBe('failed.txt');
    await fixture.whenStable();
    expect(element.querySelector('app-transfer-message [role="alert"]')).toBeNull();
    expect(retryButton()).toBeNull();
    expect(progressBar().style.display).not.toBe('none');
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expectRemoveButton(failed.name, { loading: true, disabled: true });
    expectRemoveButton(completed.name, { loading: false, disabled: true });
    expectFileStatus(failed.name, 'Pending', 'text-orange-400');
    expectFileStatus(completed.name, 'Uploaded', 'text-green-400');
    expectStatus('1 of 2 files uploaded · 0 failed');
    expect(statusMessage()?.classList).toContain('text-orange-400');
    expect(statusMessage()?.classList).not.toContain('text-red-400');
    succeedRequest(retry);
    await fixture.whenStable();

    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([completed, failed]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(shareButton().disabled).toBe(false);
    expectFileStatus(failed.name, 'Uploaded', 'text-green-400');
    expectFileStatus(completed.name, 'Uploaded', 'text-green-400');
    expectRemoveButton(failed.name, { loading: false, disabled: false });
    expectRemoveButton(completed.name, { loading: false, disabled: false });
    expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
    expect(uuidv4).toHaveBeenCalledOnce();
    expectStatus('2 of 2 files uploaded · 0 failed');
    expect(statusMessage()?.classList).toContain('text-green-400');
    http.expectNone(() => true);
  });

  it('removes a failed file when a manual retry returns HTTP 413', async () => {
    const file = new File([], 'archive.7z');
    select(file);
    failUpload(file.name);
    await fixture.whenStable();
    expectUploadFailure(file.name);

    retryButton()!.click();
    uploadRequest(file.name).flush(null, { status: 413, statusText: 'Payload Too Large' });
    await fixture.whenStable();

    expectUploadErrors('Rejected archive.7z · This upload exceeds a file, transfer, or storage limit.');
    expect(uploader.files).toEqual([]);
    expect(displayedFileGroups()).toEqual([]);
    expect(statusMessage()).toBeNull();
    expect(retryButton()).toBeNull();
    http.expectNone(() => true);
  });

  it('keeps rejection messages after removing every rejected file and allows reselection', async () => {
    select(new File([], 'first.txt'), new File([], 'second.txt'));
    uploadRequest('first.txt').flush(
      { message: 'Payload Too Large' },
      { status: 413, statusText: 'Payload Too Large' },
    );
    await fixture.whenStable();
    expectUploadErrors('Rejected first.txt · This upload exceeds a file, transfer, or storage limit.');
    expect(displayedFileGroups()).toEqual([['second.txt']]);
    expectFileStatus('second.txt', 'Pending', 'text-orange-400');

    uploadRequest('second.txt').flush(
      { message: 'File limit reached' },
      { status: 413, statusText: 'Payload Too Large' },
    );
    await fixture.whenStable();
    expectUploadErrors(
      'Rejected first.txt · This upload exceeds a file, transfer, or storage limit.',
      'Rejected second.txt · This upload exceeds a file, transfer, or storage limit.',
    );
    expect(displayedFileGroups()).toEqual([]);
    expect(uploader.files).toEqual([]);
    expect(statusMessage()).toBeNull();
    expect(retryButton()).toBeNull();
    expect(shareButton().disabled).toBe(true);
    expect(element.textContent).toContain('Drag and drop your files here');

    const replacement = new File(['replacement'], 'first.txt');
    select(replacement);
    succeed(replacement);
    await fixture.whenStable();
    expectUploadErrors();
    expectStatus('1 of 1 file uploaded · 0 failed');
    expectFileStatus('first.txt', 'Uploaded', 'text-green-400');
  });

  it('releases rejected previews and retries only temporary failures', async () => {
    const { revoke } = mockObjectUrls(() => 'blob:rejected');
    const rejected = new File(['image'], 'photo.png', { type: 'image/png' });
    const temporary = new File([], 'second.txt');
    select(rejected, temporary);
    uploadRequest(rejected.name).flush(
      { message: 'Invalid image' },
      { status: 422, statusText: 'Unprocessable Content' },
    );
    failUpload(temporary.name);
    await fixture.whenStable();
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:rejected');
    expectUploadErrors(
      'Rejected photo.png · The server couldn’t process this file.',
      'Failure second.txt · No response received. Check your connection and select Retry upload.',
    );
    expect(displayedFileGroups()).toEqual([[temporary.name]]);
    expectFileStatus(temporary.name, 'Failed', 'text-red-400');
    expectStatus('0 of 1 file uploaded · 1 failed');
    retryButton()!.click();
    succeed(temporary);
    await fixture.whenStable();
    expectUploadErrors('Rejected photo.png · The server couldn’t process this file.');
    expectStatus('1 of 1 file uploaded · 0 failed');
    expect(retryButton()).toBeNull();
    http.expectNone(() => true);
  });

  it('appends selections to the shared queue while selection stays available', async () => {
    const files = Array.from({ length: 5 }, (_, index) => new File([], String(index) + '.txt'));
    select(...files.slice(0, 3));
    const first = uploadRequest(files[0].name);
    http.expectNone(() => true);
    await fixture.whenStable();

    expect(chooseButton().disabled).toBe(false);
    select(files[3]);
    drop(files[4]);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(uploader.files).toEqual(files);
    expectRemoveButton(files[0].name, { loading: true, disabled: true });
    expectRemoveButton(files[3].name, { loading: false, disabled: true });
    expectRemoveButton(files[4].name, { loading: false, disabled: true });
    expect(removeButton('3.txt').disabled).toBe(true);
    expect(removeButton('4.txt').disabled).toBe(true);
    fileRow('4.txt').querySelector<HTMLButtonElement>('button')!.click();
    expect(uploader.files).toEqual(files);

    succeedRequest(first);
    for (const file of files.slice(1, 4)) {
      const request = uploadRequest(file.name);
      http.expectNone(() => true);
      succeedRequest(request);
    }
    await fixture.whenStable();
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(removeButton('0.txt').disabled).toBe(true);
    expectRemoveButton(files[0].name, { loading: false, disabled: true });
    expectRemoveButton(files[4].name, { loading: true, disabled: true });

    succeed(files[4]);
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual(files);
    expect(uploader.files).toEqual([]);
    expect(removeButton('0.txt').disabled).toBe(false);
    expect(removeButton('4.txt').disabled).toBe(false);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expectStatus('5 of 5 files uploaded · 0 failed');
    expect(uuidv4).toHaveBeenCalledOnce();
  });

  it('queues retries after waiting files without resubmitting active files', async () => {
    const failed = new File([], 'failed.txt');
    const active = new File([], 'active.txt');
    const waiting = new File([], 'waiting.txt');
    select(failed, active, waiting);
    failUpload(failed.name);
    const request = uploadRequest(active.name);
    await fixture.whenStable();

    expect(retryButton()?.disabled).toBe(false);
    expect(chooseButton().disabled).toBe(false);
    expect(removeButton(failed.name).disabled).toBe(true);
    fileRow(failed.name).querySelector<HTMLButtonElement>('button')!.click();
    expect(uploader.files).toEqual([failed, active, waiting]);
    retryButton()!.click();
    // A second event before rendering must not duplicate active or queued files.
    uploader.uploadHandler.emit({ files: uploader.files });
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(retryButton()).toBeNull();

    succeedRequest(request);
    succeed(waiting);
    const retry = uploadRequest(failed.name);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([active, waiting]);
    expect(uploader.files).toEqual([failed]);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    succeedRequest(retry);
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([active, waiting, failed]);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expectStatus('3 of 3 files uploaded · 0 failed');
  });

  it('reuses the UUID for later selections and creates a new one for another page visit', async () => {
    const first = new File(['a'], 'a.txt');
    const second = new File(['b'], 'b.txt');
    select(first);
    succeedRequest(http.expectOne(`/api/v2/upload/${uuid}`));
    await fixture.whenStable();

    select(second);
    succeedRequest(http.expectOne(`/api/v2/upload/${uuid}`));
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([first, second]);
    expect(uuidv4).toHaveBeenCalledOnce();
    expectStatus('2 of 2 files uploaded · 0 failed');

    fixture.destroy();
    uuidv4.mockReturnValue(nextUuid);
    await createUpload();
    expect(statusMessage()).toBeNull();
    select(first);
    succeedRequest(http.expectOne(`/api/v2/upload/${nextUuid}`));
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([first]);
    expect(uuidv4).toHaveBeenCalledTimes(2);
    expectStatus('1 of 1 file uploaded · 0 failed');
  });

  it('rejects oversized selections before queueing and accepts a corrected file at the limit', async () => {
    TestBed.inject(EnvironmentSettings).load();
    http.expectOne('/api/v2/environment').flush({ ...environmentFixture, maxFileBytes: 2 });
    const name = 'photo.png';
    select(new File(['abc'], name));
    await fixture.whenStable();
    expectUploadErrors('Rejected photo.png · File exceeds the maximum size of 2 bytes.');
    expect(displayedFileGroups()).toEqual([]);
    expect(uploader.files).toEqual([]);
    expect(retryButton()).toBeNull();
    expect(statusMessage()).toBeNull();
    expect(TestBed.inject(TransferApi).createTransfer).not.toHaveBeenCalled();
    http.expectNone(() => true);

    const corrected = new File(['ab'], name);
    select(corrected);
    succeed(corrected);
    await fixture.whenStable();
    expectUploadErrors();
    expect(displayedFileGroups()).toEqual([[name]]);
  });

  it('shows configured rejection details above the list and retries only temporary failures', async () => {
    TestBed.inject(EnvironmentSettings).load();
    http.expectOne('/api/v2/environment').flush(environmentFixture);
    const large = new File([], 'large.bin');
    Object.defineProperty(large, 'size', { value: environmentFixture.maxFileBytes + 1 });
    const busy = new File(['b'], 'busy.txt');
    select(large, busy);
    http.expectNone((request) => request.method === 'POST' && uploadedName(request) === large.name);
    for (let attempt = 0; attempt < 2; attempt++) {
      uploadRequest(busy.name).flush(
        { code: 'UPLOAD_LIMIT_REACHED' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    }
    await fixture.whenStable();
    expectUploadErrors(
      'Rejected large.bin · File exceeds the maximum size of 25 MB.',
      'Failure busy.txt · Too many uploads are in progress. Try again later.',
    );
    expect(uploader.files).toEqual([busy]);
    expect(displayedFileGroups()).toEqual([[busy.name]]);
    retryButton()!.click();
    succeed(busy);
    await fixture.whenStable();
    expectUploadErrors('Rejected large.bin · File exceeds the maximum size of 25 MB.');
    expect(retryButton()).toBeNull();
    http.expectNone(() => true);
  });

  it('submits long filenames and shows the API rejection above the list', async () => {
    const tooLong = new File([], 'é'.repeat(94) + '.txt');
    const accepted = new File([], 'é'.repeat(93) + '1.txt');
    select(tooLong, accepted);
    uploadRequest(tooLong.name).flush(
      { message: 'Filenames must fit in 191 UTF-8 bytes' },
      { status: 400, statusText: 'Bad Request' },
    );
    succeed(accepted);
    await fixture.whenStable();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expectUploadErrors(`Rejected ${tooLong.name} · Check the file and its name, then try again.`);
    expect(uploader.files).toEqual([]);
    expect(displayedFileGroups()).toEqual([[accepted.name]]);
    expect(uploader.uploadedFiles).toEqual([accepted]);
  });

  it('lets the API enforce size limits and continues with the other unique files', async () => {
    const accepted = new File(['a'], 'accepted.txt', { lastModified: 2 });
    const duplicate = new File(['a'], 'accepted.txt', { lastModified: 3 });
    const tooLarge = new File([], 'too-large.bin', { lastModified: 1 });
    Object.defineProperty(tooLarge, 'size', { value: 100_000_001 });

    select(tooLarge, accepted, duplicate);
    uploadRequest(tooLarge.name).flush(
      { message: 'Transfer limit reached' },
      { status: 413, statusText: 'Payload Too Large' },
    );
    const request = http.expectOne(`/api/v2/upload/${uuid}`);
    expect(uploadedName(request.request)).toBe('accepted.txt');
    expect(uploader.files).toEqual([accepted]);
    succeedRequest(request);
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([accepted]);
    expectUploadErrors('Rejected too-large.bin · This upload exceeds a file, transfer, or storage limit.');
    expectStatus('1 of 1 file uploaded · 0 failed');
    expect(displayedFileGroups()).toEqual([[accepted.name]]);
    expect(retryButton()).toBeNull();
    http.expectNone(() => true);
  });

  describe('filename deduplication', () => {
    it.each(['picker', 'drop'] as const)(
      'keeps the first file per exact filename from the %s',
      async (source) => {
        const first = new File(['original'], 'report.txt', {
          type: 'text/plain',
          lastModified: 1,
        });
        const duplicate = new File(['different contents'], first.name, {
          type: 'application/pdf',
          lastModified: 2,
        });
        const other = new File(['original'], 'REPORT.txt');

        (source === 'picker' ? select : drop)(first, duplicate, other);
        const request = uploadRequest(first.name);
        expectUploadFile(request, first);
        http.expectNone(() => true);
        await fixture.whenStable();
        expect(uploader.files).toEqual([first, other]);
        expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(2);

        succeedRequest(request);
        const next = uploadRequest(other.name);
        expectUploadFile(next, other);
        succeedRequest(next);
        await fixture.whenStable();
        expect(uploader.uploadedFiles).toEqual([first, other]);
        expect(shareButton().textContent?.trim()).toBe('Standard share');
        expectStatus('2 of 2 files uploaded · 0 failed');
      },
    );

    it('ignores active and queued filenames across selections while accepting new files', async () => {
      const files = ['a.txt', 'b.txt', 'c.txt', 'd.txt'].map((name) => new File(['first'], name));
      select(...files);
      const active = uploadRequest(files[0].name);
      http.expectNone(() => true);
      active.event({ type: HttpEventType.UploadProgress, loaded: 1, total: 2 });
      await fixture.whenStable();
      const progress = progressBar().getAttribute('aria-valuenow');

      select(
        new File(['duplicate active'], files[0].name),
        new File(['duplicate queued'], files[3].name),
      );
      await fixture.whenStable();
      http.expectNone(() => true);
      expect(uploader.files).toEqual(files);
      expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(4);
      expectStatus('0 of 4 files uploaded · 0 failed');
      expect(progressBar().getAttribute('aria-valuenow')).toBe(progress);

      const added = new File(['new'], 'e.txt');
      drop(new File(['another duplicate'], files[3].name), added);
      expect(uploader.files).toEqual([...files, added]);
      http.expectNone(() => true);

      succeedRequest(active);
      for (const file of [...files.slice(1), added]) {
        const request = uploadRequest(file.name);
        expectUploadFile(request, file);
        http.expectNone(() => true);
        succeedRequest(request);
      }
      await fixture.whenStable();

      expect(uploader.uploadedFiles).toEqual([...files, added]);
      expect(uploader.files).toEqual([]);
      expect(shareButton().textContent?.trim()).toBe('Standard share');
      expectStatus('5 of 5 files uploaded · 0 failed');
    });

    it('ignores completed filenames without another row or upload', async () => {
      const original = new File(['original'], 'a.txt');
      select(original);
      succeedRequest(http.expectOne(`/api/v2/upload/${uuid}`));
      await fixture.whenStable();

      select(original, new File(['different contents'], original.name));
      await fixture.whenStable();
      http.expectNone(() => true);
      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles).toEqual([original]);
      expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(1);
      expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
      expect(shareButton().textContent?.trim()).toBe('Standard share');
      expectStatus('1 of 1 file uploaded · 0 failed');

      const added = new File(['new'], 'b.txt');
      drop(new File(['another duplicate'], original.name), added);
      const request = http.expectOne(`/api/v2/upload/${uuid}`);
      expectUploadFile(request, added);
      succeedRequest(request);
      await fixture.whenStable();
      expect(uploader.uploadedFiles).toEqual([original, added]);
      expect(shareButton().textContent?.trim()).toBe('Standard share');
      expectStatus('2 of 2 files uploaded · 0 failed');
    });

    it.each(['retry', 'remove'] as const)(
      'keeps a failed filename until the user chooses to %s it',
      async (action) => {
        const failed = new File(['original'], 'failed.txt');
        const duplicate = new File(['different contents'], failed.name);
        select(failed);
        failUpload(failed.name);
        await fixture.whenStable();

        select(failed, duplicate);
        await fixture.whenStable();
        http.expectNone(() => true);
        expect(uploader.files).toEqual([failed]);
        expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(1);
        expect(retryButton()?.disabled).toBe(false);

        if (action === 'retry') {
          retryButton()!.click();
        } else {
          await confirmDeletion(removeButton(failed.name), 'Remove');
          await fixture.whenStable();
          expect(uploader.files).toEqual([]);
          expect(retryButton()).toBeNull();
          select(duplicate);
        }
        const expected = action === 'retry' ? failed : duplicate;
        const request = http.expectOne(`/api/v2/upload/${uuid}`);
        expectUploadFile(request, expected);
        succeedRequest(request);
        await fixture.whenStable();
        expect(uploader.files).toEqual([]);
        expect(uploader.uploadedFiles).toEqual([expected]);
        expect(shareButton().textContent?.trim()).toBe('Standard share');
        expectStatus('1 of 1 file uploaded · 0 failed');
      },
    );

    it('preserves the original image preview when removing a duplicate selection', async () => {
      const { create: createObjectUrl } = mockObjectUrls(() => 'blob:original-preview');
      const image = new File(['image'], 'photo.png', { type: 'image/png' });
      select(image);
      const request = http.expectOne(`/api/v2/upload/${uuid}`);
      await fixture.whenStable();
      createObjectUrl.mockClear();

      select(new File(['different contents'], image.name, { type: 'text/plain' }));
      await fixture.whenStable();
      http.expectNone(() => true);
      expect(uploader.files).toEqual([image]);
      expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(1);
      expect(fileRow(image.name).querySelector('img')?.getAttribute('src')).toBe(
        'blob:original-preview',
      );
      // The widget refreshes existing previews once before emitting each selection event.
      expect(createObjectUrl).toHaveBeenCalledExactlyOnceWith(image);

      succeedRequest(request);
      await fixture.whenStable();
      expect(uploader.uploadedFiles).toEqual([image]);
    });
  });

  it('reports earlier failures after a later selection succeeds until removed', async () => {
    select(new File([], 'failed.txt'));
    failUpload('failed.txt');
    await fixture.whenStable();
    expectUploadFailure('failed.txt');

    const later = new File([], 'later.txt');
    select(later);
    succeedRequest(http.expectOne(`/api/v2/upload/${uuid}`));
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([later]);
    expectUploadFailure('failed.txt');
    expectStatus('1 of 2 files uploaded · 1 failed');

    await confirmDeletion(removeButton('failed.txt'), 'Remove');
    await fixture.whenStable();
    expect(uploader.files).toEqual([]);
    expect(retryButton()).toBeNull();
    expect(element.querySelector('app-transfer-message [role="alert"]')).toBeNull();
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expectStatus('1 of 1 file uploaded · 0 failed');
  });

  it.each([
    { removed: 'first.txt', remaining: 'second.txt' },
    { removed: 'second.txt', remaining: 'first.txt' },
  ])(
    'removes $removed from the pending list and retries $remaining',
    async ({ removed, remaining }) => {
      select(
        new File(['a'], 'first.txt', { lastModified: 2000 }),
        new File(['b'], 'second.txt', { lastModified: 1000 }),
      );
      failUpload('second.txt');
      failUpload('first.txt');
      await fixture.whenStable();
      expectUploadFailure('second.txt', 'first.txt');
      expect(displayedFileGroups()).toEqual([['second.txt', 'first.txt']]);

      await confirmDeletion(removeButton(removed), 'Remove');
      await fixture.whenStable();
      expect(uploader.files.map((file) => file.name)).toEqual([remaining]);
      expect(displayedFileGroups()).toEqual([[remaining]]);
      expectUploadFailure(remaining);
      retryButton()!.click();
      const retry = http.expectOne(`/api/v2/upload/${uuid}`);
      expect(uploadedName(retry.request)).toBe(remaining);
      succeedRequest(retry);
      await fixture.whenStable();

      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles.map((file) => file.name)).toEqual([remaining]);
      expect(displayedFileGroups()).toEqual([[remaining]]);
      expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
      expectStatus('1 of 1 file uploaded · 0 failed');
    },
  );

  it('clears a removed failure without showing completion when no file succeeded', async () => {
    select(new File([], 'failed.txt'));
    failUpload('failed.txt');
    await fixture.whenStable();
    expectUploadFailure('failed.txt');

    await confirmDeletion(removeButton('failed.txt'), 'Remove');
    await fixture.whenStable();

    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([]);
    expect(retryButton()).toBeNull();
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expect(element.querySelector('app-transfer-message [role="alert"]')).toBeNull();
    http.expectNone(() => true);
    expect(statusMessage()).toBeNull();
  });

  it.each(['Cancel', 'Escape', 'Close'] as const)(
    'dismisses Delete all with %s and leaves the paused list untouched',
    async (action) => {
      const completed = new File([], 'uploaded.txt', { lastModified: 1000 });
      const pending = new File([], 'pending.txt', { lastModified: 2000 });
      select(pending, completed);
      succeed(completed);
      const active = uploadRequest(pending.name);
      await fixture.whenStable();
      queueButton()!.click();
      await fixture.whenStable();
      expect(active.cancelled).toBe(true);
      const trigger = deleteAllButton()!;
      trigger.focus();
      trigger.click();
      await fixture.whenStable();
      const dialog = confirmationDialog();
      expect(dialog.textContent).toContain('Delete all files?');
      expect(dialog.textContent).toContain('remove 2 files from the upload list');
      expect(dialog.textContent).toContain('delete 1 uploaded file from the server');
      expect(confirmationButton('Delete all').classList).not.toContain('p-button-secondary');
      const cancel = confirmationButton('Cancel');
      expect(cancel.classList).toContain('p-button-secondary');
      await vi.waitFor(() => expect(document.activeElement).toBe(cancel));
      http.expectNone(() => true);

      if (action === 'Cancel') {
        cancel.click();
      } else if (action === 'Escape') {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } else {
        dialog.querySelector<HTMLButtonElement>('[aria-label="Cancel confirmation"]')!.click();
      }
      await fixture.whenStable();
      expect(document.querySelector('[role="alertdialog"][aria-modal="true"]')).toBeNull();
      expect(document.activeElement).toBe(trigger);
      expect(displayedFileGroups()).toEqual([[completed.name, pending.name]]);
      expect(queueButton()?.textContent.trim()).toBe('Resume');
      expect(shareButton().disabled).toBe(false);
      http.expectNone(() => true);
    },
  );

  it('shows filenames as text and distinguishes server deletion from local removal', async () => {
    const completed = new File([], 'notes & <b>draft</b>.txt');
    const failed = new File([], 'failed.txt');
    select(completed, failed);
    succeed(completed);
    failUpload(failed.name);
    await fixture.whenStable();

    const trigger = removeButton(completed.name);
    trigger.focus();
    trigger.click();
    await fixture.whenStable();
    expect(confirmationDialog().textContent).toContain(completed.name);
    expect(confirmationDialog().textContent).toContain('deleted from the server');
    expect(confirmationDialog().querySelector('b')).toBeNull();
    const cancel = confirmationButton('Cancel');
    await vi.waitFor(() => expect(document.activeElement).toBe(cancel));
    cancel.click();
    await fixture.whenStable();
    expect(document.activeElement).toBe(trigger);

    removeButton(failed.name).click();
    await fixture.whenStable();
    expect(confirmationDialog().textContent).toContain(failed.name);
    expect(confirmationDialog().textContent).toContain('removed from the upload list');
    expect(confirmationDialog().textContent).not.toContain('server');
    confirmationButton('Cancel').click();
    await fixture.whenStable();
    expect(uploader.files).toEqual([failed]);
    expect(uploader.uploadedFiles).toEqual([completed]);
    expectUploadFailure(failed.name);
    http.expectNone(() => true);
  });

  it('dismisses an open deletion confirmation when the transfer ends', async () => {
    const file = new File([], 'first.txt');
    select(file);
    succeed(file);
    await fixture.whenStable();
    deleteAllButton()!.click();
    await fixture.whenStable();
    expect(confirmationDialog().textContent).toContain('Delete all files?');
    uuidv4.mockReturnValue(nextUuid);
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    await fixture.whenStable();
    expect(document.querySelector('[role="alertdialog"][aria-modal="true"]')).toBeNull();
    expect(displayedFileGroups()).toEqual([]);
    http.expectNone(() => true);
  });

  it('deletes completed files one at a time from the bottom of the date-sorted list', async () => {
    const a = new File([], 'a.txt', { lastModified: 3000 });
    const b = new File([], 'b.txt', { lastModified: 1000 });
    const c = new File([], 'c.txt', { lastModified: 2000 });
    const d = new File([], 'd.txt', { lastModified: 4000 });
    expect(deleteAllButton()).toBeNull();
    select(a, b);
    succeed(b, a);
    select(c, d);
    await fixture.whenStable();
    expect(deleteAllButton()).toBeNull();
    succeed(c, d);
    await fixture.whenStable();
    const button = deleteAllButton()!;
    expect(button.textContent.trim()).toBe('Delete all');
    expect(button.title).toBe('Delete all files');
    expect(button.classList).not.toContain('p-button-secondary');
    expect(button.querySelector('.pi-times-circle')?.getAttribute('aria-hidden')).toBe('true');
    expect(
      button.compareDocumentPosition(shareButton()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    await confirmDeletion(button, 'Delete all');

    const rows = [c, d, b, a];
    vi.useFakeTimers();
    for (const file of [a, b, d, c]) {
      fixture.detectChanges();
      expect(displayedFileGroups()).toEqual([rows.map((row) => row.name)]);
      expectRemoveButton(file.name, { loading: true, disabled: true });
      expect(button.disabled).toBe(true);
      expect(button.querySelector('.p-button-loading-icon')).not.toBeNull();
      expect(chooseButton().disabled).toBe(true);
      expect(shareButton().disabled).toBe(true);
      const deletion = deleteRequest(file.name);
      http.expectNone(() => true);
      deletion.flush(null, { status: 204, statusText: 'No Content' });
      fixture.detectChanges();
      expectFileStatus(file.name, 'Deleted', 'text-red-400');
      vi.advanceTimersByTime(100);
    }

    expect(displayedFileGroups()).toEqual([rows.map((row) => row.name)]);
    expect(uploader.uploadedFiles).toEqual([]);
    vi.advanceTimersByTime(600);
    fixture.detectChanges();
    expect(displayedFileGroups()).toEqual([[c.name, d.name, b.name]]);
    vi.advanceTimersByTime(300);
    fixture.detectChanges();
    expect(displayedFileGroups()).toEqual([]);
    vi.useRealTimers();
    expect(deleteAllButton()).toBeNull();
    expect(statusMessage()).toBeNull();
    expect(chooseButton().disabled).toBe(false);
    expect(shareButton().disabled).toBe(true);
    select(a);
    succeed(a);
    await fixture.whenStable();
    expectStatus('1 of 1 file uploaded · 0 failed');
    expect(uuidv4).toHaveBeenCalledOnce();
  });

  it('clears failed and paused files locally and deletes the completed file in order', async () => {
    const [failed, completed, interrupted, waiting] = ['a', 'b', 'c', 'd'].map(
      (name) => new File([], name + '.txt', { lastModified: 1000 }),
    );
    select(failed, completed, interrupted, waiting);
    failUpload(failed.name);
    succeed(completed);
    const active = uploadRequest(interrupted.name);
    await fixture.whenStable();
    queueButton()!.click();
    await fixture.whenStable();
    expect(active.cancelled).toBe(true);
    expect(queueButton()?.textContent.trim()).toBe('Resume');
    expect(retryButton()?.disabled).toBe(true);
    await confirmDeletion(deleteAllButton()!, 'Delete all');
    await fixture.whenStable();
    expect(displayedFileGroups()).toEqual([[failed.name, completed.name]]);
    expect(uploader.files).toEqual([failed]);
    expectUploadFailure(failed.name);
    expect(retryButton()?.disabled).toBe(true);
    deleteRequest(completed.name).flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([]);
    expect(displayedFileGroups()).toEqual([[completed.name]]);
    expectFileStatus(completed.name, 'Deleted', 'text-red-400');
    expectUploadErrors();
    expect(queueButton()).toBeNull();
    expect(deleteAllButton()).toBeNull();
    expect(retryButton()).toBeNull();
    http.expectNone(() => true);
  });

  it('clears a failed-only list without making a delete request', async () => {
    const file = new File([], 'failed.txt');
    select(file);
    failUpload(file.name);
    await fixture.whenStable();
    await confirmDeletion(deleteAllButton()!, 'Delete all');
    await fixture.whenStable();
    expect(displayedFileGroups()).toEqual([]);
    expectUploadErrors();
    expect(chooseButton().disabled).toBe(false);
    expect(retryButton()).toBeNull();
    http.expectNone(() => true);
  });

  it('keeps a failed deletion for retry and continues with the remaining files', async () => {
    const a = new File([], 'a.txt', { lastModified: 1000 });
    const b = new File([], 'b.txt', { lastModified: 2000 });
    select(a, b);
    succeed(a, b);
    await fixture.whenStable();
    await confirmDeletion(deleteAllButton()!, 'Delete all');
    deleteRequest(b.name).flush(null, { status: 500, statusText: 'Server Error' });
    deleteRequest(a.name).flush(null);
    await fixture.whenStable();
    expectFileStatus(a.name, 'Deleted', 'text-red-400');
    expectFileStatus(b.name, 'Uploaded', 'text-green-400');
    expect(removeButton(b.name).disabled).toBe(false);
    expectUploadErrors('Some files could not be deleted. Try again.');
    expect(shareButton().disabled).toBe(false);
    await confirmDeletion(deleteAllButton()!, 'Delete all');
    deleteRequest(b.name).flush(null);
    await fixture.whenStable();
    expectUploadErrors();
    expectFileStatus(b.name, 'Deleted', 'text-red-400');
    uuidv4.mockReturnValue(nextUuid);
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    await fixture.whenStable();
    expect(displayedFileGroups()).toEqual([]);
  });

  it('stops Delete all when the page is hidden without starting the next request', async () => {
    const a = new File([], 'a.txt', { lastModified: 1000 });
    const b = new File([], 'b.txt', { lastModified: 2000 });
    select(a, b);
    succeed(a, b);
    await fixture.whenStable();
    await confirmDeletion(deleteAllButton()!, 'Delete all');
    const active = deleteRequest(b.name);
    uuidv4.mockReturnValue(nextUuid);
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    await fixture.whenStable();
    expect(active.cancelled).toBe(true);
    expect(chooseButton().disabled).toBe(false);
    expect(displayedFileGroups()).toEqual([]);
    http.expectNone(() => true);
  });

  it.each([204, 404])('unlocks controls after remote deletion (%s)', async (status) => {
    const first = new File(['a'], 'a.txt');
    const second = new File(['b'], 'b.txt');
    const failed = new File(['c'], 'failed.txt');
    select(first, second, failed);
    succeed(first, second);
    failUpload(failed.name);
    await fixture.whenStable();

    await confirmDeletion(removeButton(first.name), 'Delete');
    const deletion = deleteRequest('a.txt');
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([first, second]);
    expectRemoveButton(first.name, { loading: true, disabled: true });
    expect(fileRow(first.name).getAttribute('aria-busy')).toBe('true');
    expect(uploader.disabled).toBe(true);
    expect(chooseButton().disabled).toBe(true);
    expect(retryButton()?.disabled).toBe(true);
    expect(element.querySelector<HTMLInputElement>('input[type="file"]')?.disabled).toBe(true);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expectRemoveButton(second.name, { loading: false, disabled: true });
    expectRemoveButton(failed.name, { loading: false, disabled: true });
    expectStatus('2 of 3 files uploaded · 1 failed');
    fileRow(second.name).querySelector<HTMLButtonElement>('button')!.click();
    retryButton()!.click();
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', {
      value: { files: [new File([], 'dropped.txt')], types: ['Files'] },
    });
    element.querySelector('.p-fileupload-content')!.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(uploader.files).toEqual([failed]);
    http.expectNone(() => true);

    deletion.flush(null, { status, statusText: status === 204 ? 'No Content' : 'Not Found' });
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([second]);
    expect(uploader.disabled).toBe(false);
    expect(chooseButton().disabled).toBe(false);
    expect(retryButton()?.disabled).toBe(false);
    expect(removeButton(second.name).disabled).toBe(false);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expectStatus('1 of 2 files uploaded · 1 failed');
  });

  it.each(['a.txt', 'b.txt', 'c.txt'])(
    'keeps date order while deleting %s and allows retry on failure',
    async (name) => {
      const earlier = new File([], 'earlier.txt', { lastModified: 0 });
      select(earlier);
      succeed(earlier);
      const files = [
        new File(['contents'], 'a.txt', { lastModified: 2000 }),
        new File(['contents'], 'b.txt', { lastModified: 0 }),
        new File(['contents'], 'c.txt', { lastModified: 1000 }),
      ];
      const byDate = [files[1], files[2], files[0]];
      const completed = [earlier, ...byDate];
      const remainingFiles = completed.filter((file) => file.name !== name);
      const displayed = ['b.txt', 'c.txt', 'a.txt', 'earlier.txt'];
      select(...files);
      succeed(...byDate);
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([displayed]);
      expectStatus('4 of 4 files uploaded · 0 failed');

      await confirmDeletion(removeButton(name), 'Delete');
      expect(uploader.uploadedFiles).toEqual(completed);
      const deletion = deleteRequest(name);
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([displayed]);
      expectRemoveButton(name, { loading: true, disabled: true });
      expectStatus('4 of 4 files uploaded · 0 failed');
      deletion.error(new ProgressEvent('error'));
      await fixture.whenStable();

      expect(uploader.uploadedFiles).toEqual(completed);
      expectStatus('4 of 4 files uploaded · 0 failed');
      expect(displayedFileGroups()).toEqual([displayed]);
      expect(removeButton(name).disabled).toBe(false);
      expect(chooseButton().disabled).toBe(false);
      expect(element.querySelector('p-fileupload [role="alert"]')?.textContent).toContain(
        'The file could not be deleted. Try removing it again.',
      );

      select(new File(['duplicate'], name));
      await fixture.whenStable();
      http.expectNone(() => true);
      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles).toEqual(completed);

      await confirmDeletion(removeButton(name), 'Delete');
      vi.useFakeTimers();
      deleteRequest(name).flush(null, {
        status: 204,
        statusText: 'No Content',
      });
      fixture.detectChanges();
      expect(uploader.uploadedFiles).toEqual(remainingFiles);
      expect(displayedFileGroups()).toEqual([displayed]);
      expectFileStatus(name, 'Deleted', 'text-red-400');
      vi.advanceTimersByTime(1_000);
      fixture.detectChanges();
      expect(displayedFileGroups()).toEqual([displayed.filter((filename) => filename !== name)]);
      expectStatus('3 of 3 files uploaded · 0 failed');
      expect(element.querySelector('app-transfer-message [role="alert"]')).toBeNull();
    },
  );

  it.each([204, 404])(
    'allows a filename to be selected again after confirmed deletion (%s)',
    async (status) => {
      const original = new File(['original'], 'a.txt');
      const replacement = new File(['replacement'], original.name);
      const other = new File(['other'], 'b.txt');
      select(original, other);
      succeed(original, other);
      await fixture.whenStable();

      await confirmDeletion(removeButton(original.name), 'Delete');
      deleteRequest('a.txt').flush(null, {
        status,
        statusText: status === 204 ? 'No Content' : 'Not Found',
      });
      await fixture.whenStable();
      expect(uploader.uploadedFiles).toEqual([other]);
      expect(shareButton().textContent?.trim()).toBe('Standard share');

      select(replacement, original);
      const request = http.expectOne(`/api/v2/upload/${uuid}`);
      expectUploadFile(request, replacement);
      succeedRequest(request);
      await fixture.whenStable();
      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles).toEqual([other, replacement]);
      expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(2);
      expect(shareButton().textContent?.trim()).toBe('Standard share');
    },
  );

  it.each(['uploaded', 'failed'] as const)(
    'adds the same file as a new batch after its %s row is removed',
    async (status) => {
      const original = new File([], 'a.txt', { lastModified: 0 });
      const other = new File([], 'b.txt', { lastModified: 1000 });
      select(original);
      if (status === 'uploaded') {
        succeed(original);
      } else {
        failUpload(original.name);
      }
      select(other);
      succeed(other);
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([['b.txt', 'a.txt']]);

      await confirmDeletion(removeButton(original.name), status === 'uploaded' ? 'Delete' : 'Remove');
      if (status === 'uploaded') {
        deleteRequest('a.txt').flush(null);
      }
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([status === 'uploaded' ? ['b.txt', 'a.txt'] : ['b.txt']]);

      select(original);
      const request = uploadRequest(original.name);
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([['a.txt', 'b.txt']]);
      expectRemoveButton(original.name, { loading: true, disabled: true });
      succeedRequest(request);
      await fixture.whenStable();
      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles).toEqual([other, original]);
      expect(displayedFileGroups()).toEqual([['a.txt', 'b.txt']]);
    },
  );

  it('skips dropped folders without starting a transfer and warns once per drop', async () => {
    drop({ folder: 'Photos' }, { folder: 'Documents' });
    await fixture.whenStable();

    http.expectNone(() => true);
    expect(uploader.files).toEqual([]);
    expect(displayedFileGroups()).toEqual([]);
    expect(statusMessage()).toBeNull();
    const warnings = element.querySelectorAll('p-fileupload p-message[role="alert"]');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].textContent.trim()).toBe(
      'Folders skipped. Drop individual files or zip the folder first.',
    );
    expect(warnings[0].classList.contains('bg-surface-800')).toBe(true);
    expect(warnings[0].classList.contains('text-orange-400')).toBe(true);

    select(new File([], 'next.txt'));
    succeedRequest(uploadRequest('next.txt'));
    await fixture.whenStable();
    expect(element.querySelector('app-transfer-message [role="alert"]')).toBeNull();
  });

  it('keeps queued files and uploads empty files dropped alongside a folder', async () => {
    const queued = new File(['first'], 'first.txt');
    const empty = new File([], 'empty');
    select(queued);
    drop({ folder: 'Photos' }, empty);
    await fixture.whenStable();

    expect(uploader.files).toEqual([queued, empty]);
    expect(displayedFileGroups()).toEqual([['empty', 'first.txt']]);
    succeed(queued, empty);
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([queued, empty]);
    expectStatus('2 of 2 files uploaded · 0 failed');
  });

  it('ignores an empty selection and uploads dropped files through onSelect', async () => {
    expect(element.querySelector('section')?.getAttribute('aria-label')).toBe('Uploads');
    select();
    await fixture.whenStable();
    http.expectNone(() => true);
    expect(statusMessage()).toBeNull();

    const file = new File([], 'dropped.txt');
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [file], types: ['Files'] } });
    element.querySelector('.p-fileupload-content')!.dispatchEvent(drop);
    const request = http.expectOne(`/api/v2/upload/${uuid}`);
    expect(uploadedName(request.request)).toBe('dropped.txt');
    succeedRequest(request);
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([file]);
    expect(fileRow('dropped.txt').textContent).toContain('Uploaded');
    expectStatus('1 of 1 file uploaded · 0 failed');

    select();
    await fixture.whenStable();
    expectStatus('1 of 1 file uploaded · 0 failed');
    http.expectNone(() => true);
  });

  it.each(['pending', 'retrying', 'uploaded', 'failed'] as const)(
    'cancels uploads on destruction without starting queued files (%s)',
    async (outcome) => {
      select(...Array.from({ length: 5 }, (_, index) => new File([], `${index}.txt`)));
      const active = http.match(`/api/v2/upload/${uuid}`);
      expect(active).toHaveLength(1);
      if (outcome !== 'pending') {
        const first = active.shift()!;
        if (outcome === 'uploaded') {
          succeedRequest(first);
        } else {
          first.error(new ProgressEvent('error'));
          if (outcome === 'failed') {
            uploadRequest('0.txt').error(new ProgressEvent('error'));
          }
        }
        active.push(http.expectOne(`/api/v2/upload/${uuid}`));
      }
      await fixture.whenStable();

      fixture.destroy();

      expect(active.every((request) => request.cancelled)).toBe(true);
      http.expectNone(() => true);
    },
  );
});
