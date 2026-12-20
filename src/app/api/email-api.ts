import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { Observable } from 'rxjs';
import { injectApiBaseUrl } from './api-base-url';
import { SendSupportEmailRequest, SendSupportEmailResponse } from './api.models';

@Service()
export class EmailApi {

  private readonly http = inject(HttpClient);

  private readonly url = injectApiBaseUrl() + '/mail';

  sendSupportEmail(request: SendSupportEmailRequest): Observable<SendSupportEmailResponse> {

    return this.http.post<SendSupportEmailResponse>(this.url, request);
  }
}
