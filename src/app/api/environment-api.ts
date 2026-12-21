import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { Observable } from 'rxjs';
import { injectApiBaseUrl } from './api-base-url';

export interface PublicEnvironment {
  readonly maxFileBytes: number;
  readonly maxFilesPerTransfer: number;
  readonly maxTransferBytes: number;
  readonly uploadRetentionMinutes: number;
}

@Service()
export class EnvironmentApi {

  private readonly http = inject(HttpClient);

  private readonly url = injectApiBaseUrl() + '/environment';

  getEnvironment(): Observable<PublicEnvironment> {

    return this.http.get<PublicEnvironment>(this.url, { timeout: 5000 });
  }
}
