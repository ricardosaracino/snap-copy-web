import { NgOptimizedImage, NgTemplateOutlet } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { isActive, Router, RouterLink, RouterOutlet } from '@angular/router';
import { MenuItem } from '@openng/optimus-ui/api';
import { ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { Menu } from '@openng/optimus-ui/menu';
import { AboutDialog } from './dialogs/about-dialog/about-dialog';
import { PrivacyPolicyDialog } from './dialogs/privacy-policy-dialog/privacy-policy-dialog';
import { ReleaseNotesDialog } from './dialogs/release-notes-dialog/release-notes-dialog';
import { SupportDialog } from './dialogs/support-dialog/support-dialog';
import { EnvironmentSettings } from './environment/environment-settings';

interface FooterGroup {
  readonly label: string;
  readonly support?: boolean;
  readonly links: readonly {
    href: string;
    label: string;
    shortLabel?: string;
    icon?: string;
    image?: string;
  }[];
}

@Component({
  host: {
    class: 'flex h-dvh flex-col overflow-hidden',
  },
  imports: [
    AboutDialog,
    ButtonDirective,
    ButtonIcon,
    ButtonLabel,
    Menu,
    NgOptimizedImage,
    NgTemplateOutlet,
    PrivacyPolicyDialog,
    ReleaseNotesDialog,
    RouterLink,
    RouterOutlet,
    SupportDialog,
  ],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {

  protected readonly year = new Date().getFullYear();

  protected readonly aboutVisible = signal(false);

  protected readonly releaseNotesVisible = signal(false);

  protected readonly privacyVisible = signal(false);

  protected readonly supportVisible = signal(false);

  protected readonly secure = isActive('/secure', inject(Router));

  protected readonly options: MenuItem[] = [
    { label: 'About', icon: 'pi pi-info-circle', command: () => this.aboutVisible.set(true) },
    {
      label: 'Release Notes',
      icon: 'pi pi-history',
      command: () => this.releaseNotesVisible.set(true),
    },
    { label: 'Privacy Policy', icon: 'pi pi-shield', command: () => this.privacyVisible.set(true) },
    {
      label: 'Support',
      icon: 'pi pi-question-circle',
      command: () => this.supportVisible.set(true),
    },
  ];

  protected readonly footerGroups: readonly FooterGroup[] = [
    {
      label: 'Downloads',
      links: [
        {
          href: 'https://github.com/ricardosaracino/snapcopy-android/raw/refs/heads/main/releases/latest/download/snapcopy.apk',
          label: 'Download the Android app',
          shortLabel: 'Android App',
          icon: 'pi pi-android',
        },
        {
          href: 'https://apps.microsoft.com/detail/9n5r51nhg5rn?hl=en-US&gl=CA',
          label: 'Download the Windows app from the Microsoft Store',
          shortLabel: 'Windows App',
          icon: 'pi pi-microsoft',
        },
        {
          href: 'https://chromewebstore.google.com/detail/snap-scrape/phjhhaebghiidafogammhkgmnodakgfa',
          label: 'Get Snap Scrape from the Chrome Web Store',
          shortLabel: 'Snap Scrape',
          image: 'snap-scrape.svg',
        },
      ],
    },
    {
      label: 'Social links and support',
      support: true,
      links: [
        {
          href: 'https://github.com/ricardosaracino',
          label: 'GitHub profile for ricardosaracino',
          icon: 'pi pi-github',
        },
        {
          href: 'https://www.linkedin.com/in/ricardo-saracino/',
          label: 'LinkedIn profile for Ricardo Saracino',
          icon: 'pi pi-linkedin',
        },
        {
          href: 'https://www.facebook.com/profile.php?id=100025263383397',
          label: 'Facebook profile for Ricardo Saracino',
          icon: 'pi pi-facebook',
        },
        {
          href: 'https://x.com/ricardosaracino',
          label: 'X profile for Ricardo Saracino',
          icon: 'pi pi-twitter',
        },
      ],
    },
  ];

  protected dialogOpener: HTMLButtonElement | undefined;

  constructor() {

    inject(EnvironmentSettings).load();
  }

  protected restoreDialogFocus(optionsButton: HTMLButtonElement): void {

    (this.dialogOpener ?? optionsButton).focus();

    this.dialogOpener = undefined;
  }
}
