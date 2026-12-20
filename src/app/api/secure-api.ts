import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { isSecureManifest, SecureManifest } from '../secure/secure-types';
import { injectApiBaseUrl } from './api-base-url';
import { TransferApi } from './transfer-api';
import { serverTime, transferDeadline } from './transfer-expiry';

@Injectable()
export class SecureApi extends TransferApi {

  readonly baseUrl = injectApiBaseUrl() + '/secure';

  getManifest(uuid: string): Observable<SecureManifest> {

    return this.http.get<unknown>(this.url('manifest', uuid), { observe: 'response' }).pipe(
      map(({ body, headers }) => {

        if (!isSecureManifest(body)) {
          throw new Error('Invalid encryption details.');
        }

        if (!(transferDeadline(headers) > serverTime(headers))) {
          throw new Error('Invalid or expired transfer.');
        }

        return body;
      }),
    );
  }

  publishManifest(uuid: string, manifest: SecureManifest, writeToken: string): Observable<void> {

    return this.http
      .put<void>(this.url('manifest', uuid), manifest, {
        headers: this.authorization(writeToken).set('Content-Type', 'application/json'),
      })
      .pipe(map(() => undefined));
  }
}
