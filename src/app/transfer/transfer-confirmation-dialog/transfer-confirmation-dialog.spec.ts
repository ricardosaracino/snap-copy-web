import { ComponentFixture, TestBed } from '@angular/core/testing';
import { appConfig } from '../../app.config';
import { TransferConfirmationDialog } from './transfer-confirmation-dialog';

describe('TransferConfirmationDialog', () => {
  let fixture: ComponentFixture<TransferConfirmationDialog>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TransferConfirmationDialog],
      providers: appConfig.providers,
    }).compileComponents();
    fixture = TestBed.createComponent(TransferConfirmationDialog);
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  it.each(['Download again', 'Cancel'])(
    'focuses Cancel and restores focus after %s',
    async (action) => {
      const accept = vi.fn();
      const opener = document.createElement('button');
      fixture.nativeElement.appendChild(opener);
      fixture.componentInstance.open({
        header: 'Download all files again?',
        message: 'Download the files again.',
        acceptLabel: 'Download again',
        opener,
        accept,
      });
      await fixture.whenStable();

      const dialogs = document.querySelectorAll<HTMLElement>('[role="alertdialog"]');
      expect(dialogs).toHaveLength(1);
      const dialog = dialogs[0];
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      const description = document.getElementById(dialog.getAttribute('aria-describedby')!);
      expect(description?.textContent).toBe('Download the files again.');
      const buttons = Array.from(dialog.querySelectorAll('button'));
      const cancel = buttons.find((button) => button.textContent?.trim() === 'Cancel')!;
      await vi.waitFor(() => expect(document.activeElement).toBe(cancel));
      buttons.find((button) => button.textContent?.trim() === action)!.click();
      await fixture.whenStable();

      expect(accept).toHaveBeenCalledTimes(action === 'Download again' ? 1 : 0);
      expect(document.activeElement).toBe(opener);
      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    },
  );
});
