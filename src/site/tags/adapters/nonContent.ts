/**
 * Tags that are never shown: page machinery, form controls and things that need scripts. Each has
 * its display inhibited, so it is left out with everything inside it.
 */
import { defineTag } from '../contract';

const NOT_SHOWN = [
  'SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'META', 'LINK', 'TITLE',
  'INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'OPTION', 'DATALIST', 'CANVAS', 'MAP', 'AREA', 'DIALOG',
];

export default NOT_SHOWN.map((tag) => defineTag({ tag, display: false, extract: () => {} }));
