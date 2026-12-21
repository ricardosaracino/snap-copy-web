import { Component, model, output } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { policy } from '../../privacy-policy/policy-document';
import { PrivacyPolicyContent } from '../../privacy-policy/privacy-policy-content/privacy-policy-content';

@Component({
  imports: [Button, Dialog, PrivacyPolicyContent],
  selector: 'app-privacy-policy-dialog',
  styleUrl: './privacy-policy-dialog.scss',
  templateUrl: './privacy-policy-dialog.html',
})
export class PrivacyPolicyDialog {

  readonly visible = model(false);

  readonly hidden = output<void>();

  protected readonly title = policy.title;
}
