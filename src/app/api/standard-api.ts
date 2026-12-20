import { Service } from '@angular/core';
import { injectApiBaseUrl } from './api-base-url';
import { TransferApi } from './transfer-api';

@Service()
export class StandardApi extends TransferApi {

  readonly baseUrl = injectApiBaseUrl();

  /** Both thumbnail sizes use already encoded paths from the listing. */
  thumbnailUrl(path: string): string {

    return this.baseUrl + '/' + path.replace(/^\/+/, '');
  }
}
