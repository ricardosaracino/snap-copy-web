import { Component, model, output } from '@angular/core';
import { policy } from '../../privacy-policy/policy-document';
import { PrivacyPolicyContent } from '../../privacy-policy/privacy-policy-content/privacy-policy-content';
import { InformationDialog } from '../information-dialog/information-dialog';

@Component({
  imports: [InformationDialog, PrivacyPolicyContent],
  selector: 'app-privacy-policy-dialog',
  styleUrl: './privacy-policy-dialog.scss',
  templateUrl: './privacy-policy-dialog.html',
})
export class PrivacyPolicyDialog {

  readonly visible = model(false);

  readonly hidden = output<void>();

  protected readonly title = policy.title;
}
