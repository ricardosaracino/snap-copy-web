import { Component, inject, model, output, PendingTasks } from '@angular/core';
import {
  FormGroupDirective,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Textarea } from '@openng/optimus-ui/textarea';
import { emailSignal } from '../../email/email-signal';

@Component({
  imports: [Button, Dialog, InputText, ReactiveFormsModule, Textarea],
  selector: 'app-support-dialog',
  styleUrl: './support-dialog.scss',
  templateUrl: './support-dialog.html',
})
export class SupportDialog {

  readonly visible = model(false);

  readonly hidden = output<void>();

  private readonly tasks = inject(PendingTasks);

  protected readonly supportMail = emailSignal();

  protected readonly supportForm = inject(NonNullableFormBuilder).group({
    from: ['', [Validators.required, Validators.email]],
    subject: ['', [Validators.required, Validators.pattern(/\S/)]],
    body: ['', [Validators.required, Validators.pattern(/\S/)]],
  });

  protected async onSupportSubmit(element: HTMLFormElement): Promise<void> {

    if (this.supportMail.sending()) {
      return;
    }

    this.supportForm.markAllAsTouched();

    if (this.supportForm.invalid) {
      element.querySelector<HTMLElement>('[name].ng-invalid')?.focus();

      return;
    }

    const { from, subject, body } = this.supportForm.getRawValue();

    this.supportForm.disable({ emitEvent: false });

    const finish = this.tasks.add();

    try {

      const sent = await this.supportMail.send({
        from: from.trim(),
        subject: subject.trim(),
        body,
      });

      if (sent) {
        this.visible.set(false);
      }

    } finally {

      this.supportForm.enable({ emitEvent: false });

      finish();
    }
  }

  protected onSupportHide(form: FormGroupDirective): void {

    // Restore focus before resetting so blur cannot mark the cleared form as touched.
    this.hidden.emit();

    form.resetForm();

    this.supportMail.reset();
  }

  protected onSupportVisibleChange(visible: boolean, dialog: Dialog): void {

    // Optimus keeps its Escape/backdrop listeners active throughout the open dialog.
    this.visible.set(visible || this.supportMail.sending());

    dialog.visible = this.visible();
  }
}
