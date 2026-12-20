import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';
import {
  provideRouter,
  RouteReuseStrategy,
  TitleStrategy,
  withRouterConfig,
} from '@angular/router';
import { provideOptimus } from '@openng/optimus-ui/config';
import { StandardApi } from './api/standard-api';
import { TransferApi } from './api/transfer-api';
import { transferExpiryInterceptor } from './api/transfer-expiry';
import { routes, TransferRouteReuseStrategy } from './app.routes';
import { PageSeoStrategy } from './page-seo';
import { appTheme } from './theme';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withXhr(), withInterceptors([transferExpiryInterceptor])),
    { provide: TransferApi, useExisting: StandardApi },
    provideClientHydration(),
    provideRouter(routes, withRouterConfig({ onSameUrlNavigation: 'reload' })),
    { provide: RouteReuseStrategy, useClass: TransferRouteReuseStrategy },
    { provide: TitleStrategy, useExisting: PageSeoStrategy },
    provideOptimus({
      theme: {
        preset: appTheme,
        options: {
          darkModeSelector: '.app-dark',
          cssLayer: {
            name: 'optimus',
            order: 'theme, base, optimus, components, utilities',
          },
        },
      },
    }),
  ],
};
