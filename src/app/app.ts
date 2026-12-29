import { NgOptimizedImage, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { isActive, Router, RouterLink, RouterOutlet } from '@angular/router';
import { ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { Menu } from '@openng/optimus-ui/menu';
import { AboutDialog } from './dialogs/about-dialog/about-dialog';
import { PrivacyPolicyDialog } from './dialogs/privacy-policy-dialog/privacy-policy-dialog';
import { ReleaseNotesDialog } from './dialogs/release-notes-dialog/release-notes-dialog';
import { SupportDialog } from './dialogs/support-dialog/support-dialog';
import { EnvironmentSettings } from './environment/environment-settings';
import { TransferIcon } from './transfer/transfer-icon/transfer-icon';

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
    TransferIcon,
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

  private readonly router = inject(Router);

  protected readonly secure = isActive('/secure', this.router);

  protected readonly receiving = computed(() => {

    this.router.lastSuccessfulNavigation();

    return this.router.routerState.snapshot.root.firstChild?.data['receiving'] === true;
  });

  protected dialogOpener: HTMLButtonElement | undefined;

  constructor() {

    inject(EnvironmentSettings).load();
  }

  protected restoreDialogFocus(optionsButton: HTMLButtonElement): void {

    (this.dialogOpener ?? optionsButton).focus();

    this.dialogOpener = undefined;
  }
}
