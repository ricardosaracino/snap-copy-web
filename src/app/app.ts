import { NgOptimizedImage, NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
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

  protected readonly modes = viewChild<Menu>('modeMenu');

  protected readonly options = viewChild<Menu>('optionsMenu');

  protected readonly pendingMenu = signal<{
    menu: 'modes' | 'options';
    button: HTMLButtonElement;
  } | null>(null);

  protected dialogOpener: HTMLButtonElement | undefined;

  constructor() {

    inject(EnvironmentSettings).load();

    // The original event loses currentTarget while Angular loads the menu chunk.
    effect(() => {

      const pending = this.pendingMenu();

      if (pending) {
        const menu = this[pending.menu]();

        if (menu) {
          this.pendingMenu.set(null);
          menu.show({ currentTarget: pending.button });
        }
      }
    });
  }

  protected toggleMenu(name: 'modes' | 'options', button: HTMLButtonElement, event: Event): void {

    const menu = this[name]();

    if (menu) {
      menu.toggle(event);
    } else {
      this.pendingMenu.set({ menu: name, button });
    }
  }

  protected restoreDialogFocus(optionsButton: HTMLButtonElement): void {

    (this.dialogOpener ?? optionsButton).focus();

    this.dialogOpener = undefined;
  }
}
