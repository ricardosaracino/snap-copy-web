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

  it('only mentions removing files from the list when none have been uploaded', async () => {
    fixture.componentInstance.open({
      action: 'delete-all',
      count: 1,
      uploaded: 0,
      opener: null,
      isCurrent: () => true,
      accept: vi.fn(),
    });
    await fixture.whenStable();

    const message = document.getElementById('transfer-confirmation-message');
    expect(message?.textContent?.trim()).toBe('This will remove 1 file from the upload list.');
  });

  it.each(['Download again', 'Cancel'])(
    'focuses Cancel and restores focus after %s',
    async (action) => {
      const accept = vi.fn();
      const opener = document.createElement('button');
      fixture.nativeElement.appendChild(opener);
      fixture.componentInstance.open({
        action: 'download-again',
        count: 2,
        opener,
        isCurrent: () => true,
        accept,
      });
      await fixture.whenStable();

      const dialogs = document.querySelectorAll<HTMLElement>('[role="alertdialog"]');
      expect(dialogs).toHaveLength(1);
      const dialog = dialogs[0];
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      const description = document.getElementById(dialog.getAttribute('aria-describedby')!);
      expect(description?.textContent?.trim()).toBe(
        'This will download 2 selected files again, including files already saved.',
      );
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
