import { HttpClient, HttpEvent, HttpHeaders } from '@angular/common/http';
import { inject } from '@angular/core';
import { map, Observable } from 'rxjs';
import {
  EncodedFilename,
  ListFilesResponse,
  readFileList,
  TransferGrant,
  UploadFileResponse,
  UploadPayload,
} from './api.models';
import { serverTime, transferDeadline } from './transfer-expiry';

/** Shared HTTP contract. Only write endpoints receive the sender's token. */
export abstract class TransferApi {

  protected readonly http = inject(HttpClient);

  abstract readonly baseUrl: string;

  createTransfer(uuid: string): Observable<TransferGrant> {

    return this.http
      .put<TransferGrant>(this.url('transfer', uuid), null, { observe: 'response' })
      .pipe(
        map(({ body, headers }) => {

          if (
            typeof body?.writeToken !== 'string' ||
            !/^[\w-]{43}$/.test(body.writeToken) ||
            !Number.isFinite(Date.parse(body.expiresAt)) ||
            !(transferDeadline(headers, body.expiresAt) > serverTime(headers))
          ) {
            throw new Error('Invalid transfer credentials.');
          }

          return body;
        }),
      );
  }

  checkTransfer(uuid: string): Observable<{ deadline: number; time: number }> {

    return this.http.head(this.url('transfer', uuid), { observe: 'response' }).pipe(
      map(({ status, headers }) => {

        const deadline = transferDeadline(headers);

        const time = serverTime(headers);

        if (status !== 204 || !(deadline > time)) {
          throw new Error('Invalid transfer deadline.');
        }

        return { deadline, time };
      }),
    );
  }

  uploadFileEvents(
    uuid: string,
    { file, filename, thumbnail }: UploadPayload,
    writeToken: string,
  ): Observable<HttpEvent<UploadFileResponse>> {

    const body = new FormData();

    body.append('file', file, filename);

    if (thumbnail) {
      body.append('thumbnail', thumbnail, filename);
    }

    return this.http.post<UploadFileResponse>(this.url('upload', uuid), body, {
      observe: 'events',
      reportUploadProgress: true,
      headers: this.authorization(writeToken),
    });
  }

  listFiles(uuid: string): Observable<ListFilesResponse> {

    return this.http.get<ListFilesResponse>(this.url('download', uuid)).pipe(map(readFileList));
  }

  downloadFileEvents(uuid: string, encFilename: EncodedFilename): Observable<HttpEvent<Blob>> {

    return this.http.get(this.url('download', uuid, encFilename), {
      observe: 'events',
      responseType: 'blob',
      reportDownloadProgress: true,
    });
  }

  downloadThumbnail(uuid: string, encFilename: EncodedFilename): Observable<Blob> {

    return this.http.get(this.url('thumbnail', uuid, encFilename), { responseType: 'blob' });
  }

  deleteFile(uuid: string, encFilename: EncodedFilename, writeToken: string): Observable<void> {

    return this.remove(this.url('upload', uuid, encFilename), writeToken);
  }

  deleteTransfer(uuid: string, writeToken: string): Observable<void> {

    return this.remove(this.url('transfer', uuid), writeToken);
  }

  protected authorization(writeToken: string): HttpHeaders {

    return new HttpHeaders({ Authorization: 'Bearer ' + writeToken });
  }

  protected url(...segments: string[]): string {

    return this.baseUrl + '/' + segments.map(encodeURIComponent).join('/');
  }

  private remove(url: string, writeToken: string): Observable<void> {

    return this.http
      .delete<void>(url, { headers: this.authorization(writeToken) })
      .pipe(map(() => undefined));
  }
}
