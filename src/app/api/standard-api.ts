import { Service } from '@angular/core';
import { injectApiBaseUrl } from './api-base-url';
import { readFileUuid } from './api.models';
import { TransferApi } from './transfer-api';

@Service()
export class StandardApi extends TransferApi {

  readonly baseUrl = injectApiBaseUrl();

  thumbnailUrl(transferUuid: string, fileUuid: string, large = false): string {

    const size = large ? ['large'] : [];

    return this.url('thumbnail', ...size, transferUuid, readFileUuid(fileUuid));
  }
}
