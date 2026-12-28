import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  { path: 'privacy-policy', renderMode: RenderMode.Prerender },
  { path: 'secure', renderMode: RenderMode.Client },
  { path: 'receive', renderMode: RenderMode.Client },
  { path: 'secure/receive', renderMode: RenderMode.Client },
  { path: 'send/:uuid', renderMode: RenderMode.Client },
  { path: 'secure/send/:uuid', renderMode: RenderMode.Client },
  { path: 'secure/download/:uuid', renderMode: RenderMode.Client },
  { path: 'download/:uuid', renderMode: RenderMode.Client },
  { path: '**', renderMode: RenderMode.Client },
];
