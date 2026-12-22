import { XhrFactory } from '@angular/common';
import { HttpEvent, HttpEventType } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import colors from 'tailwindcss/colors';
import { FileResponse } from './api/api.models';
import { StandardApi } from './api/standard-api';
import { TransferApi } from './api/transfer-api';
import { appConfig } from './app.config';
import { appTheme } from './theme';

describe('Theme configuration', () => {
  it('uses Tailwind v4 fuchsia 400 for primary controls in both color schemes', () => {
    const primary = { color: '{primary.400}', contrastColor: '#09090b' };
    expect(appTheme).toMatchObject({
      primitive: { fuchsia: colors.fuchsia },
      semantic: {
        primary: colors.fuchsia,
        colorScheme: { light: { primary }, dark: { primary } },
      },
    });
  });
});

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
    const events: HttpEvent<FileResponse>[] = [];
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
