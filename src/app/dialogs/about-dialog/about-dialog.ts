import { DatePipe } from '@angular/common';
import { Component, input, model, output } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { version } from '../../../../package.json';

@Component({
  imports: [Button, DatePipe, Dialog],
  selector: 'app-about-dialog',
  styleUrl: './about-dialog.scss',
  templateUrl: './about-dialog.html',
})
export class AboutDialog {

  readonly year = input.required<number>();

  readonly visible = model(false);

  readonly hidden = output<void>();

  protected readonly buildTimestamp = __SNAP_COPY_BUILD_TIMESTAMP__;

  protected readonly version = version;

  protected readonly technologyGroups = [
    {
      id: 'frontend',
      title: 'Frontend',
      technologies: [
        'Angular 22',
        'Angular CDK 22',
        'Angular SSR (prerendering)',
        'TypeScript 6',
        'RxJS',
      ],
    },

    {
      id: 'interface',
      title: 'Interface',
      technologies: [
        'HTML',
        'Sass/SCSS',
        'Tailwind CSS 4',
        'Optimus UI and themes',
        'OpenNG Icons',
        'Open Sans',
      ],
    },

    {
      id: 'libraries',
      title: 'Supporting libraries',
      technologies: ['angularx-qrcode', 'uuid', 'no-sleep-app', 'libsodium', '@scure/bip39'],
    },

    {
      id: 'backend',
      title: 'Backend',
      technologies: [
        'Node.js',
        'NestJS (configuration and scheduling)',
        'Express',
        'Multer',
        'Sharp',
      ],
    },

    {
      id: 'infrastructure',
      title: 'Infrastructure',
      technologies: ['Cloudflare', 'DigitalOcean', 'Nginx', 'Mailtrap'],
    },

    {
      id: 'development',
      title: 'Development and testing',
      technologies: [
        'npm',
        'Angular CLI',
        'Nest CLI',
        'PostCSS',
        'Vite',
        'Vitest',
        'jsdom',
        'Supertest',
        'ESLint/angular-eslint',
        'Stylelint',
        'Oxlint',
        'Prettier',
      ],
    },
  ];
}
