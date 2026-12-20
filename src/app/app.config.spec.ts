import { XhrFactory } from '@angular/common';
import { HttpEvent, HttpEventType } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { UploadFileResponse } from './api/api.models';
import { StandardApi } from './api/standard-api';
import { TransferApi } from './api/transfer-api';
import { appConfig } from './app.config';

describe('HTTP configuration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('delivers browser upload progress through the application HTTP backend', () => {
    TestBed.configureTestingModule({ providers: appConfig.providers });
    expect(TestBed.inject(TransferApi)).toBe(TestBed.inject(StandardApi));
    const xhr = new XMLHttpRequest();
    const send = vi.spyOn(xhr, 'send').mockImplementation(() => {
    });
    vi.spyOn(TestBed.inject(XhrFactory), 'build').mockReturnValue(xhr);
    const events: HttpEvent<UploadFileResponse>[] = [];
    const subscription = TestBed.inject(TransferApi)
      .uploadFileEvents('group', { file: new Blob(['contents']), filename: 'file.txt' }, 'token')
      .subscribe((event) => events.push(event));

    try {
      expect(send).toHaveBeenCalledOnce();
      xhr.upload.dispatchEvent(
        new ProgressEvent('progress', { lengthComputable: true, loaded: 25, total: 100 }),
      );
      expect(events).toContainEqual({ type: HttpEventType.UploadProgress, loaded: 25, total: 100 });
    } finally {
      subscription.unsubscribe();
    }
  });
});
