import { inject, InjectionToken } from '@angular/core';

/** API base URL supplied at build time; override this token for a different client configuration. */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => __SNAP_COPY_API_BASE_URL__,
});

export function injectApiBaseUrl(): string {

  return inject(API_BASE_URL).replace(/\/+$/, '');
}
