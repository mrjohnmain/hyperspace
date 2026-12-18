/**
 * Tags that are never shown: page machinery and things that need scripts. Form controls and their
 * grouping tags have adapters of their own; this list is only what can never reach the walls.
 */
import { defineTag } from '../contract';

const NOT_SHOWN = [
  'SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'META', 'LINK', 'TITLE',
  'CANVAS', 'MAP', 'AREA', 'DIALOG',
];

export default NOT_SHOWN.map((tag) => defineTag({ tag, display: false, extract: () => {} }));
