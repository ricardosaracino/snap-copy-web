import { definePreset } from '@openng/optimus-ui-themes';
import badge from '@openng/optimus-ui-themes/aura/badge';
import base from '@openng/optimus-ui-themes/aura/base';
import button from '@openng/optimus-ui-themes/aura/button';
import card from '@openng/optimus-ui-themes/aura/card';
import css from '@openng/optimus-ui-themes/aura/css';
import dialog from '@openng/optimus-ui-themes/aura/dialog';
import fileupload from '@openng/optimus-ui-themes/aura/fileupload';
import inputtext from '@openng/optimus-ui-themes/aura/inputtext';
import menu from '@openng/optimus-ui-themes/aura/menu';
import message from '@openng/optimus-ui-themes/aura/message';
import progressbar from '@openng/optimus-ui-themes/aura/progressbar';
import ripple from '@openng/optimus-ui-themes/aura/ripple';
import textarea from '@openng/optimus-ui-themes/aura/textarea';
import tooltip from '@openng/optimus-ui-themes/aura/tooltip';

// Pin Tailwind v4's fuchsia scale so Aura updates cannot change the app's primary colors.
const fuchsia = {
  50: 'oklch(97.7% 0.017 320.058)',
  100: 'oklch(95.2% 0.037 318.852)',
  200: 'oklch(90.3% 0.076 319.62)',
  300: 'oklch(83.3% 0.145 321.434)',
  400: 'oklch(74% 0.238 322.16)',
  500: 'oklch(66.7% 0.295 322.15)',
  600: 'oklch(59.1% 0.293 322.896)',
  700: 'oklch(51.8% 0.253 323.949)',
  800: 'oklch(45.2% 0.211 324.591)',
  900: 'oklch(40.1% 0.17 325.612)',
  950: 'oklch(29.3% 0.136 325.661)',
};

const primary = {
  color: '{primary.400}',
  contrastColor: '#09090b',
  hoverColor: 'color-mix(in srgb, {primary.color} 90%, white)',
  activeColor: '{primary.hover.color}',
};

// Include tokens for the controls we render and their Optimus dependencies.
export const appTheme = definePreset(base, {
  css,
  components: {
    badge,
    button,
    card,
    dialog,
    fileupload,
    inputtext,
    menu,
    message,
    progressbar,
    ripple,
    textarea,
    tooltip,
  },
  primitive: { fuchsia },
  semantic: {
    primary: fuchsia,
    colorScheme: {
      light: { primary },
      dark: { primary },
    },
  },
});
