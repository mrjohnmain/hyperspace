import type { Block, FormBlock, FormControl, LinkTarget, ListBlock, LinkGridBlock } from './model';
import { collapseText } from './navigation';

const INTENT_THRESHOLD = 2.5;
const PAYMENT_THRESHOLD = 7;
const MAX_EVIDENCE_DETAIL = 96;
const FRAGMENT_CHARACTERS = 12;

const tokenText = (text: string | null | undefined): string[] => {
  if (!text) return [];
  const separated = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z0-9])/g, '$1 $2')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return separated.split(/[^a-z0-9]+/).filter(Boolean);
};
const phrase = (text: string | null | undefined): string => tokenText(text).join(' ');
const compact = (text: string | null | undefined): string => tokenText(text).join('');
const hasPhrase = (text: string, wanted: string): boolean => ` ${phrase(text)} `.includes(` ${phrase(wanted)} `);
const detail = (text: string): string => collapseText(text).slice(0, MAX_EVIDENCE_DETAIL);

type Purpose = Exclude<FormPurpose, 'form'>;
export type FormPurpose = 'search' | 'product' | 'cart' | 'checkout' | 'account' | 'newsletter' | 'contact' | 'form';

export type FormIntentEvidenceKind =
  | 'form-role'
  | 'form-label'
  | 'action'
  | 'fieldset'
  | 'control-label'
  | 'submitter'
  | 'input-type'
  | 'input-name'
  | 'hidden-field'
  | 'payment-field'
  | 'payment-action'
  | 'payment-submitter';

export interface FormIntentEvidence {
  kind: FormIntentEvidenceKind;
  purpose: Purpose;
  weight: number;
  detail: string;
}

export interface FormIntent {
  purpose: FormPurpose;
  confidence: number;
  evidence: FormIntentEvidence[];
  scores: Record<FormPurpose, number>;
}

export interface FormSupportAssessment {
  unsupported: boolean;
  score: number;
  signals: string[];
  reason?: string;
}

export type BlockValidity = 'valid' | 'fragmented' | 'low-value' | 'action-only';
export type BlockPriority = 'normal' | 'low';
export type BlockDecision = 'keep' | 'review' | 'deprioritize';

export interface InsightReason {
  code:
    | 'short-fragment'
    | 'unsupported-form'
    | 'duplicate-form'
    | 'duplicate-controls'
    | 'boilerplate-form'
    | 'action-only-links'
    | 'duplicate-links'
    | 'account-link'
    | 'checkout-link'
    | 'action-link'
    | 'file-link'
    | 'invalid-link';
  detail: string;
}

export interface BlockContentMetrics {
  runs: number;
  length: number;
  words: number;
}

export interface BlockInsight {
  index: number;
  kind: Block['kind'];
  id?: string;
  content?: BlockContentMetrics;
  validity: BlockValidity;
  priority: BlockPriority;
  decision: BlockDecision;
  reasons: InsightReason[];
}

export interface DuplicateControl {
  label: string;
  name?: string;
  type: string;
  count: number;
}

export interface FormAnalysis {
  formId: string;
  intent: FormIntent;
  support: { status: 'supported' | 'unsupported'; reasons: string[] };
  duplicateControls: DuplicateControl[];
  boilerplateControls: string[];
  duplicateOf?: string;
}

export type LinkInsightKind = 'content' | 'account' | 'checkout' | 'action' | 'search' | 'utility' | 'file' | 'invalid';

export interface LinkInsight {
  href: string;
  label: string;
  role: LinkTarget['role'];
  group?: string;
  current?: boolean;
  kind: LinkInsightKind;
  validity: 'valid' | 'low-value';
  priority: BlockPriority;
  reasons: InsightReason[];
}

export interface NavigationGroupInsight {
  group?: string;
  links: LinkInsight[];
}

export interface PageInsight {
  blocks: BlockInsight[];
  formIntents: Record<string, FormIntent>;
  forms: Record<string, FormAnalysis>;
  links: LinkInsight[];
  navigationGroups: NavigationGroupInsight[];
}

const PURPOSE_ORDER: readonly Purpose[] = ['checkout', 'cart', 'account', 'newsletter', 'product', 'contact', 'search'];

interface PaymentSignal {
  code: 'card-number' | 'security-code' | 'cardholder' | 'expiry' | 'generic-card' | 'checkout-action' | 'payment-action' | 'order-action' | 'checkout-label' | 'payment-submitter' | 'order-submitter';
  weight: number;
  detail: string;
  field: boolean;
}

const CARD_NUMBER_NAMES = ['ccnumber', 'cardnumber', 'cardnum', 'cardno', 'ccno', 'creditcardnumber', 'debitcardnumber'];
const CARD_NUMBER_LABELS = ['card number', 'card no', 'card num', 'card details', 'credit card number', 'debit card number'];
const SECURITY_AUTOCOMPLETE = ['cc-csc', 'cc-cvv', 'cc-cvc'];
const SECURITY_NAMES = ['cvv', 'cvc', 'cvn', 'csc', 'cardcode', 'securitycode', 'cardsecuritycode', 'verificationcode'];
const SECURITY_LABELS = ['cvc', 'cvv', 'cvn', 'csc', 'security code', 'card code', 'card security code'];
const CARDHOLDER_NAMES = ['cardholder', 'cardholdername', 'ccname', 'nameoncard', 'cardname'];
const CARDHOLDER_LABELS = ['name on card', 'cardholder', 'card holder', 'card name'];
const EXPIRY_NAMES = ['expiry', 'expiration', 'expirationdate', 'expdate', 'expmonth', 'expyear', 'cardexp', 'ccexp'];
const EXPIRY_LABELS = ['expiry', 'expiration', 'expiry date', 'expiration date', 'valid thru', 'valid until'];
const CARD_EXPIRY_LABELS = ['card expiry', 'card expiration', 'card expires'];
const anyPhrase = (text: string, phrases: readonly string[]): boolean => phrases.some((wanted) => hasPhrase(text, wanted));
const PAYMENT_REASON = 'Checkout and payment forms aren’t supported in this Alpha.';
function safeAction(action: string): { path: string; query: string } | null {
  const raw = collapseText(action);
  if (!raw) return null;
  try {
    const url = new URL(raw, 'https://action.invalid/');
    let path = url.pathname;
    try { path = decodeURIComponent(path); } catch { /* Keep malformed paths as written. */ }
    return { path, query: url.search };
  } catch {
    return null;
  }
}

function actionTokens(action: string): string[] {
  const parsed = safeAction(action);
  return parsed ? tokenText(parsed.path) : [];
}

function autocompleteTokens(control: FormControl): string[] {
  return (control.autocomplete ?? '').toLowerCase().trim().split(/\s+/).filter(Boolean);
}

function fieldPaymentSignal(control: FormControl): PaymentSignal | null {
  const hidden = control.visible === false || control.type.toLowerCase() === 'hidden';
  const ac = autocompleteTokens(control);
  const name = compact(control.name);
  const label = phrase(control.label);
  const cardNumberAC = ac.includes('cc-number');
  const anyCC = ac.some((token) => token === 'cc' || token.startsWith('cc-'));
  const genericCard = anyCC;
  const cardNumber = cardNumberAC || CARD_NUMBER_NAMES.includes(name) || anyPhrase(label, CARD_NUMBER_LABELS);
  const security = ac.some((token) => SECURITY_AUTOCOMPLETE.includes(token)) || SECURITY_NAMES.some((word) => name === word || name.endsWith(word)) || anyPhrase(label, SECURITY_LABELS);
  const holder = ac.includes('cc-name') || CARDHOLDER_NAMES.includes(name) || anyPhrase(label, CARDHOLDER_LABELS);
  const expAC = ac.some((token) => token === 'cc-exp' || token.startsWith('cc-exp-'));
  const expName = /^(?:cc|card)?exp(?:iry|iration|date|month|year|y)?$/.test(name) || EXPIRY_NAMES.includes(name);
  const expLabel = anyPhrase(label, EXPIRY_LABELS);
  const cardExpiry = anyPhrase(label, CARD_EXPIRY_LABELS) || name.startsWith('cardexp') || name.startsWith('ccexp');
  const expiry = expAC || expName || expLabel || cardExpiry;
  const concrete = cardNumber || security || holder || expAC || cardExpiry;
  if (hidden && !concrete) return null;
  if (cardNumber) return { code: 'card-number', weight: 8, detail: 'card number field', field: true };
  if (security) return { code: 'security-code', weight: 8, detail: 'card security code field', field: true };
  if (holder) return { code: 'cardholder', weight: 8, detail: 'cardholder field', field: true };
  if (expiry) {
    const explicit = expAC || cardExpiry || hasPhrase(label, 'card expiry') || hasPhrase(label, 'card expiration');
    return { code: 'expiry', weight: explicit ? 8 : 4.5, detail: explicit ? 'card expiry field' : 'expiry field', field: true };
  }
  if (genericCard) return { code: 'generic-card', weight: 7, detail: 'payment card field', field: true };
  return null;
}

function submitter(control: FormControl): boolean {
  if (control.visible === false || control.buttonType === 'reset' || control.buttonType === 'button') return false;
  const type = control.type.toLowerCase();
  const tag = control.tag.toLowerCase();
  return control.buttonType === 'submit' || type === 'submit' || type === 'image' || tag === 'button';
}

function paymentButton(control: FormControl): boolean {
  if (control.visible === false || control.buttonType === 'reset' || control.type.toLowerCase() === 'reset') return false;
  const type = control.type.toLowerCase();
  const tag = control.tag.toLowerCase();
  return tag === 'button' || type === 'submit' || type === 'button' || type === 'image';
}

const PLACE_PATTERNS = ['place order', 'order now', 'pay now', 'complete order', 'complete purchase', 'submit payment', 'make payment', 'confirm payment', 'pay'];

function paymentSignals(form: FormBlock): PaymentSignal[] {
  const signals: PaymentSignal[] = [];
  const actions = [form.action, ...form.controls.map((control) => control.formAction ?? '').filter(Boolean)];
  for (const action of actions) {
    const tokens = actionTokens(action);
    if (tokens.includes('checkout')) signals.push({ code: 'checkout-action', weight: 4.5, detail: 'checkout address', field: false });
    if (tokens.includes('payment') || tokens.includes('pay')) signals.push({ code: 'payment-action', weight: 4.5, detail: 'payment address', field: false });
    if (tokens.includes('order') || tokens.includes('orders') || tokens.includes('purchase')) signals.push({ code: 'order-action', weight: 2.5, detail: 'order address', field: false });
  }
  const formLabel = phrase(form.label);
  if (hasPhrase(formLabel, 'checkout')) signals.push({ code: 'checkout-label', weight: 2, detail: 'checkout form label', field: false });
  if (hasPhrase(formLabel, 'payment') || hasPhrase(formLabel, 'pay')) signals.push({ code: 'checkout-label', weight: 1.5, detail: 'payment form label', field: false });
  for (const fieldset of form.fieldsets) {
    const legend = phrase(fieldset.legend);
    if (hasPhrase(legend, 'payment') || hasPhrase(legend, 'card') || hasPhrase(legend, 'checkout')) signals.push({ code: 'checkout-label', weight: 3, detail: 'payment fieldset', field: false });
  }
  for (const control of form.controls) {
    const field = fieldPaymentSignal(control);
    if (field) signals.push(field);
    if (!paymentButton(control)) continue;
    const label = phrase(control.label || control.value);
    if (PLACE_PATTERNS.some((pattern) => label === phrase(pattern) || (pattern === 'pay' ? label === 'pay' : hasPhrase(label, pattern)))) {
      signals.push({ code: 'payment-submitter', weight: 7, detail: 'payment submit button', field: false });
      continue;
    }
    if (hasPhrase(label, 'checkout')) signals.push({ code: 'payment-submitter', weight: 5, detail: 'checkout submit button', field: false });
    else if (anyPhrase(label, ['purchase', 'buy now'])) signals.push({ code: 'order-submitter', weight: 3.5, detail: 'purchase submit button', field: false });
  }
  return signals;
}

function paymentScore(signals: PaymentSignal[]): { score: number; signals: PaymentSignal[] } {
  const best = new Map<PaymentSignal['code'], PaymentSignal>();
  for (const signal of signals) {
    const current = best.get(signal.code);
    if (!current || signal.weight > current.weight) best.set(signal.code, signal);
  }
  const chosen = [...best.values()];
  return { score: chosen.reduce((sum, signal) => sum + signal.weight, 0), signals: chosen };
}

const PASSWORD_REASON = 'Password fields aren’t supported in this Alpha.';
const FILE_REASON = 'File uploads aren’t supported in this Alpha.';

export function unsupportedFormReasons(form: FormBlock): string[] {
  const reasons: string[] = [];
  if (form.controls.some((control) => control.type.toLowerCase() === 'password')) reasons.push(PASSWORD_REASON);
  if (form.controls.some((control) => control.type.toLowerCase() === 'file')) reasons.push(FILE_REASON);
  const { score } = paymentScore(paymentSignals(form));
  if (score >= PAYMENT_THRESHOLD) reasons.push(PAYMENT_REASON);
  return reasons;
}

export function unsupportedFormAssessment(form: FormBlock): FormSupportAssessment {
  const { score, signals } = paymentScore(paymentSignals(form));
  const baseline = unsupportedFormReasons(form).filter((reason) => reason !== PAYMENT_REASON);
  const unsupported = score >= PAYMENT_THRESHOLD || baseline.length > 0;
  const reasons = [...baseline, ...(score >= PAYMENT_THRESHOLD ? [PAYMENT_REASON] : [])];
  return {
    unsupported,
    score: Math.round(score * 100) / 100,
    signals: signals.map((signal) => signal.detail),
    ...(reasons.length ? { reason: reasons.join(' ') } : {}),
  };
}

export function normalizeFormIntelligence(form: FormBlock): FormBlock {
  const existing = form.unsupported ?? [];
  const added = unsupportedFormReasons(form).filter((reason) => !existing.includes(reason));
  if (!added.length) return form;
  return { ...form, unsupported: [...existing, ...added] };
}

interface ScoreBoard {
  scores: Record<FormPurpose, number>;
  evidence: FormIntentEvidence[];
}

const newBoard = (): ScoreBoard => ({
  scores: { search: 0, product: 0, cart: 0, checkout: 0, account: 0, newsletter: 0, contact: 0, form: 0 },
  evidence: [],
});

function addScore(board: ScoreBoard, purpose: Purpose, weight: number, kind: FormIntentEvidenceKind, text: string): void {
  board.scores[purpose] += weight;
  board.evidence.push({ kind, purpose, weight: Math.round(weight * 100) / 100, detail: detail(text) });
}

const PURPOSE_PHRASES: Record<Exclude<Purpose, 'checkout'>, { phrase: string; weight: number }[]> = {
  search: [{ phrase: 'search', weight: 4.5 }, { phrase: 'find', weight: 1.8 }],
  product: [
    { phrase: 'review', weight: 4 }, { phrase: 'reviews', weight: 4 }, { phrase: 'rating', weight: 3.6 }, { phrase: 'ratings', weight: 3.6 }, { phrase: 'rate', weight: 2.4 },
    { phrase: 'product', weight: 2.8 }, { phrase: 'products', weight: 2.8 }, { phrase: 'sku', weight: 2.8 }, { phrase: 'variant', weight: 2.8 }, { phrase: 'quantity', weight: 1.4 },
  ],
  cart: [
    { phrase: 'add to cart', weight: 4.4 }, { phrase: 'add to basket', weight: 4.4 }, { phrase: 'add to bag', weight: 4.4 },
    { phrase: 'cart', weight: 3.2 }, { phrase: 'basket', weight: 3.2 }, { phrase: 'bag', weight: 3.2 }, { phrase: 'trolley', weight: 3.2 }, { phrase: 'remove', weight: 1.4 },
  ],
  account: [
    { phrase: 'sign in', weight: 4.6 }, { phrase: 'log in', weight: 4.6 }, { phrase: 'login', weight: 4.6 }, { phrase: 'sign up', weight: 4.2 }, { phrase: 'register', weight: 4.2 }, { phrase: 'registration', weight: 4.2 }, { phrase: 'create account', weight: 4.6 },
    { phrase: 'account', weight: 3.6 }, { phrase: 'profile', weight: 3.2 }, { phrase: 'username', weight: 2.6 }, { phrase: 'password', weight: 4.4 }, { phrase: 'forgot password', weight: 4.6 },
  ],
  newsletter: [
    { phrase: 'newsletter', weight: 4.8 }, { phrase: 'subscribe', weight: 4.4 }, { phrase: 'subscription', weight: 4.2 }, { phrase: 'mailing list', weight: 4.6 }, { phrase: 'email me', weight: 3.4 },
  ],
  contact: [
    { phrase: 'contact', weight: 4.2 }, { phrase: 'message', weight: 3.4 }, { phrase: 'enquiry', weight: 3.6 }, { phrase: 'inquiry', weight: 3.6 }, { phrase: 'feedback', weight: 3.4 }, { phrase: 'support', weight: 2.6 }, { phrase: 'help', weight: 1.6 },
  ],
};

const CONTEXT_MULTIPLIER: Record<'form-label' | 'action' | 'fieldset' | 'control-label' | 'submitter', number> = {
  'form-label': 1,
  action: 0.95,
  fieldset: 0.8,
  'control-label': 0.9,
  submitter: 1.1,
};

function addPhraseScores(board: ScoreBoard, text: string, kind: 'form-label' | 'action' | 'fieldset' | 'control-label' | 'submitter'): void {
  if (!phrase(text)) return;
  const mult = CONTEXT_MULTIPLIER[kind];
  for (const [purpose, patterns] of Object.entries(PURPOSE_PHRASES) as [Exclude<Purpose, 'checkout'>, { phrase: string; weight: number }[]][]) {
    let best: { phrase: string; weight: number } | undefined;
    for (const pattern of patterns) {
      if (hasPhrase(text, pattern.phrase) && (!best || pattern.weight > best.weight)) best = pattern;
    }
    if (best) addScore(board, purpose, best.weight * mult, kind, best.phrase);
  }
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'number', 'password']);

function searchNameWeight(control: FormControl): { weight: number; name: string } | null {
  if (control.tag.toLowerCase() !== 'input') return null;
  if (!TEXT_INPUT_TYPES.has(control.type.toLowerCase())) return null;
  const name = compact(control.name);
  if (name === 'q') return { weight: 1, name: 'q' };
  if (name === 'query' || name === 'keywords' || name === 'keyword') return { weight: 1.8, name };
  if (name === 'search' || name === 'searchquery' || name === 'searchterm') return { weight: 2.5, name };
  return null;
}

function searchLabelStrong(control: FormControl): boolean {
  const label = phrase(control.label);
  if (!hasPhrase(label, 'search')) return false;
  const name = phrase(control.name);
  return !name || label !== name;
}

function addSearchControlScores(board: ScoreBoard, control: FormControl): void {
  const type = control.type.toLowerCase();
  const hidden = control.visible === false || type === 'hidden';
  if (hidden) return;
  if (control.tag.toLowerCase() === 'input' && type === 'search') {
    addScore(board, 'search', 5, 'input-type', 'search input');
  }
  const name = searchNameWeight(control);
  if (name) addScore(board, 'search', name.weight, 'input-name', name.name);
  if (control.tag.toLowerCase() !== 'button' && searchLabelStrong(control)) {
    addScore(board, 'search', 1.6, 'control-label', 'search label');
  }
}

function addContextScores(board: ScoreBoard, form: FormBlock): void {
  addPhraseScores(board, form.label, 'form-label');
  for (const action of [form.action, ...form.controls.map((control) => control.formAction ?? '').filter(Boolean)]) {
    const parsed = safeAction(action);
    if (parsed) addPhraseScores(board, parsed.path.replace(/[\/_.-]+/g, ' '), 'action');
  }
  for (const fieldset of form.fieldsets) if (fieldset.legend) addPhraseScores(board, fieldset.legend, 'fieldset');
  for (const control of form.controls) {
    if (control.visible === false || control.type.toLowerCase() === 'hidden') continue;
    if (submitter(control)) {
      addPhraseScores(board, control.label || control.value, 'submitter');
      continue;
    }
    if (control.tag.toLowerCase() !== 'textarea' || phrase(control.label) !== 'text') addPhraseScores(board, control.label, 'control-label');
  }
}

function addHiddenPurposeScores(board: ScoreBoard, form: FormBlock): void {
  for (const control of form.controls) {
    const type = control.type.toLowerCase();
    if (!(control.visible === false || type === 'hidden')) continue;
    const name = phrase(control.name);
    const value = phrase(control.value);
    if (value === 'special search' || name === 'special search' || (name === 'title' && value === 'special search')) {
      addScore(board, 'search', 6, 'hidden-field', 'Special:Search');
    }
  }
}

function addPaymentPurposeScores(board: ScoreBoard, form: FormBlock): void {
  for (const signal of paymentSignals(form)) {
    const weight = signal.field ? signal.weight : signal.weight * 0.9;
    addScore(board, 'checkout', weight, signal.field ? 'payment-field' : signal.code === 'checkout-action' || signal.code === 'payment-action' || signal.code === 'order-action' ? 'payment-action' : 'payment-submitter', signal.detail);
  }
}

function addRoleScores(board: ScoreBoard, form: FormBlock): void {
  if (tokenText(form.role).includes('search')) addScore(board, 'search', 6, 'form-role', 'search role');
}

function addPasswordScores(board: ScoreBoard, form: FormBlock): void {
  if (form.controls.some((control) => control.type.toLowerCase() === 'password')) addScore(board, 'account', 4.4, 'input-type', 'password field');
}

function roundScore(score: number): number {
  return Math.round(score * 100) / 100;
}

function rankPurposes(scores: Record<FormPurpose, number>): { purpose: FormPurpose; score: number; second: number } {
  const ordered = PURPOSE_ORDER.map((purpose) => [purpose, scores[purpose]] as [Purpose, number]);
  ordered.sort((a, b) => b[1] - a[1]);
  return { purpose: ordered[0][0], score: ordered[0][1], second: ordered[1][1] };
}

function confidenceFor(score: number, second: number): number {
  if (score < INTENT_THRESHOLD) return score > 0 ? Math.round((0.12 + 0.12 * (score / INTENT_THRESHOLD)) * 100) / 100 : 0.1;
  let confidence: number;
  if (score >= 8) confidence = 0.97;
  else if (score >= 6) confidence = 0.92;
  else if (score >= 4.5) confidence = 0.84;
  else confidence = 0.64;
  if (score - second < 1) confidence = Math.min(confidence, 0.6);
  return confidence;
}

function intentFromBoard(board: ScoreBoard): FormIntent {
  const scores = Object.fromEntries(Object.entries(board.scores).map(([purpose, score]) => [purpose, roundScore(score)])) as Record<FormPurpose, number>;
  const ranked = rankPurposes(scores);
  const purpose = ranked.score >= INTENT_THRESHOLD ? ranked.purpose : 'form';
  const evidence = board.evidence
    .filter((item) => item.purpose === purpose)
    .slice()
    .sort((a, b) => b.weight - a.weight);
  return { purpose, confidence: confidenceFor(ranked.score, ranked.second), evidence, scores };
}

export function formIntent(form: FormBlock): FormIntent {
  const board = newBoard();
  addContextScores(board, form);
  for (const control of form.controls) addSearchControlScores(board, control);
  addHiddenPurposeScores(board, form);
  addPaymentPurposeScores(board, form);
  addRoleScores(board, form);
  addPasswordScores(board, form);
  return intentFromBoard(board);
}

const FILE_LINK = /\.(?:pdf|zip|gz|tgz|rar|7z|exe|dmg|msi|pkg|deb|rpm|apk|iso|docx?|xlsx?|pptx?|csv|mp3|mp4|mov|avi|rss|atom)$/i;
const FEED_LINK = /(?:^|\/)(?:atom|rss|feed|index)\.xml$|\/(?:feed|rss|atom)\/?$/i;
const ACCOUNT_LINK_LABELS = ['log in', 'sign in', 'sign up', 'login', 'register', 'account', 'profile', 'settings', 'preferences', 'dashboard', 'password', 'orders', 'order history', 'wishlist', 'wish list', 'favorites', 'favourites', 'saved items'];
const CHECKOUT_LINK_LABELS = ['checkout', 'payment', 'pay now', 'place order'];
const ADD_ACTION = /^(?:add|put)\b.*\b(?:cart|basket|bag)\b/;
const BUY_ACTION = /^(?:buy|order)\s+now\b/;

function linkActionKind(link: LinkTarget, anonymous: boolean): Pick<LinkInsight, 'kind' | 'validity' | 'priority' | 'reasons'> {
  const label = phrase(link.label);
  const rawHref = collapseText(link.href);
  let url: URL | null = null;
  try { url = new URL(rawHref, 'https://link.invalid/'); } catch { url = null; }
  if (!url) return { kind: 'invalid', validity: 'low-value', priority: 'low', reasons: [{ code: 'invalid-link', detail: 'The link address cannot be read.' }] };
  const path = (() => { try { return decodeURIComponent(url.pathname); } catch { return url.pathname; } })();
  const file = FILE_LINK.test(path) || FEED_LINK.test(path);
  const account = anonymous && (
    anyPhrase(label, ACCOUNT_LINK_LABELS) ||
    /(?:^|\/)(?:log[-_ ]?(?:in|on|out)|sign[-_ ]?(?:in|on|up|out)|register|registration|auth|oauth2?|sso|account|accounts|my[-_ ]?account|profile|settings|preferences|dashboard|password|orders|wishlist|wish[-_ ]?list|favou?rites)(?:\.[a-z0-9]+)?(?:\/|$)/i.test(path)
  );
  const checkout = anyPhrase(label, CHECKOUT_LINK_LABELS) || BUY_ACTION.test(label) || /(?:^|\/)(?:checkout|payment|pay|place[-_ ]?order)(?:\.[a-z0-9]+)?(?:\/|$)/i.test(path);
  const add = ADD_ACTION.test(label) || /(?:^|[/_-])add[-_ ]?(?:to[-_ ]?)?(?:cart|basket|bag)(?:$|[/?#_-])/i.test(path + url.search);
  const search = hasPhrase(label, 'search') || /(?:^|\/)search(?:\.[a-z0-9]+)?(?:\/|$)/i.test(path);
  if (account) return { kind: 'account', validity: 'low-value', priority: 'low', reasons: [{ code: 'account-link', detail: `Account or personal link: ${detail(link.label) || link.href}.` }] };
  if (checkout) return { kind: 'checkout', validity: 'low-value', priority: 'low', reasons: [{ code: 'checkout-link', detail: `Checkout or payment link: ${detail(link.label) || link.href}.` }] };
  if (add) return { kind: 'action', validity: 'low-value', priority: 'low', reasons: [{ code: 'action-link', detail: `Adds to a basket instead of opening content: ${detail(link.label) || link.href}.` }] };
  if (file) return { kind: 'file', validity: 'low-value', priority: 'low', reasons: [{ code: 'file-link', detail: 'The link is a file or feed, not a page.' }] };
  if (search) return { kind: 'search', validity: 'valid', priority: 'normal', reasons: [] };
  return { kind: 'content', validity: 'valid', priority: 'normal', reasons: [] };
}

export function analyseLink(link: LinkTarget, anonymous = true): LinkInsight {
  const action = linkActionKind(link, anonymous);
  return {
    href: link.href,
    label: link.label,
    role: link.role,
    ...(link.group ? { group: link.group } : {}),
    ...(link.current ? { current: true } : {}),
    ...action,
  };
}

const GENERIC_SUBMIT = new Set(['submit', 'button', 'ok', 'go']);
const meaningfulField = (control: FormControl): boolean => {
  const type = control.type.toLowerCase();
  const tag = control.tag.toLowerCase();
  if (control.visible === false || type === 'hidden') return false;
  if (tag === 'button') return false;
  return !['submit', 'reset', 'button', 'image'].includes(type);
};

const submitterLabel = (control: FormControl): string => {
  const type = control.type.toLowerCase();
  const tag = control.tag.toLowerCase();
  const submitLike = tag === 'button' || ['submit', 'reset', 'button', 'image'].includes(type);
  return submitLike && !control.label.trim() ? control.value : control.label;
};

const controlSignature = (control: FormControl): string => {
  const type = control.type.toLowerCase();
  const parts = [control.tag.toLowerCase(), type, phrase(control.name), phrase(submitterLabel(control)), phrase(control.autocomplete)];
  if (type === 'checkbox' || type === 'radio') parts.push(String(control.value ?? ''));
  return parts.join('|');
};

function duplicateControls(form: FormBlock): DuplicateControl[] {
  const groups = new Map<string, { control: FormControl; count: number }>();
  for (const control of form.controls) {
    if (control.visible === false || control.type.toLowerCase() === 'hidden') continue;
    const label = phrase(submitterLabel(control));
    const name = phrase(control.name);
    if (!name && (!label || ['field', 'button', 'text', 'choice'].includes(label))) continue;
    const key = controlSignature(control);
    const found = groups.get(key);
    if (found) found.count += 1;
    else groups.set(key, { control, count: 1 });
  }
  return [...groups.values()]
    .filter(({ count }) => count > 1)
    .map(({ control, count }) => ({ label: detail(submitterLabel(control)) || control.type, ...(control.name?.trim() ? { name: detail(control.name) } : {}), type: control.type.toLowerCase(), count }))
    .sort((a, b) => b.count - a.count);
}

function boilerplateControls(form: FormBlock): string[] {
  return form.controls
    .filter((control) => submitter(control) && GENERIC_SUBMIT.has(phrase(control.label || control.value)))
    .map((control) => control.id);
}

const formSignature = (form: FormBlock): string => {
  const action = (() => {
    const parsed = safeAction(form.action);
    return parsed ? `${parsed.path}${parsed.query}` : phrase(form.action);
  })();
  const controls = form.controls.map(controlSignature).sort();
  return `${form.method.toLowerCase()}|${action}|${tokenText(form.role).join(' ')}|${controls.join('~')}`;
};

function formSupport(form: FormBlock): { status: 'supported' | 'unsupported'; reasons: string[] } {
  const reasons = [...(form.unsupported ?? [])];
  for (const reason of unsupportedFormReasons(form)) if (!reasons.includes(reason)) reasons.push(reason);
  return { status: reasons.length ? 'unsupported' : 'supported', reasons };
}

function formInsight(form: FormBlock, duplicateOf?: string): FormAnalysis {
  return {
    formId: form.id,
    intent: formIntent(form),
    support: formSupport(form),
    duplicateControls: duplicateControls(form),
    boilerplateControls: boilerplateControls(form),
    ...(duplicateOf ? { duplicateOf } : {}),
  };
}

function textMetrics(text: string, runs: number): BlockContentMetrics {
  const clean = collapseText(text);
  return { runs, length: clean.length, words: tokenText(clean).length };
}

const joinedRuns = (runs: { text: string }[]): string => runs.map((run) => run.text).join('');

function listMetrics(list: ListBlock): BlockContentMetrics {
  let runs = 0;
  const parts: string[] = [];
  const visit = (items: ListBlock['items']): void => {
    for (const item of items) {
      runs += item.runs.length;
      parts.push(joinedRuns(item.runs));
      item.children.forEach((child) => visit(child.items));
    }
  };
  visit(list.items);
  return textMetrics(parts.join(' '), runs);
}

function blockContent(block: Block): BlockContentMetrics | undefined {
  switch (block.kind) {
    case 'heading':
    case 'paragraph':
    case 'quote': {
      return textMetrics(joinedRuns(block.runs), block.runs.length);
    }
    case 'code': return block.text.trim() ? textMetrics(block.text, 1) : textMetrics('', 0);
    case 'list': return listMetrics(block);
    case 'table': {
      const cells = block.rows.flatMap((row) => row.cells);
      const runs = [...(block.caption ?? []), ...cells.flat()];
      const parts = [...(block.caption ? [joinedRuns(block.caption)] : []), ...cells.map(joinedRuns)];
      return textMetrics(parts.join(' '), runs.length);
    }
    case 'definitions': {
      const terms = block.entries.flatMap((entry) => entry.term);
      const details = block.entries.flatMap((entry) => entry.details.flat());
      const runs = [...terms, ...details];
      const parts = block.entries.flatMap((entry) => [joinedRuns(entry.term), ...entry.details.map((detailRuns) => joinedRuns(detailRuns))]);
      return textMetrics(parts.join(' '), runs.length);
    }
    case 'links': {
      const parts = block.items.flatMap((item) => [item.label, item.description ?? '', item.detail ?? '']).filter(Boolean);
      return textMetrics(parts.join(' '), block.items.length);
    }
    case 'image': return block.alt.trim() ? textMetrics(block.alt, 1) : undefined;
    default: return undefined;
  }
}

function fragmentReason(block: Block, content: BlockContentMetrics | undefined): InsightReason | null {
  if (!content || !['heading', 'paragraph', 'quote'].includes(block.kind)) return null;
  const short = content.length === 0 || content.length < FRAGMENT_CHARACTERS;
  return short ? { code: 'short-fragment', detail: `Only ${content.length} characters in ${content.words} ${content.words === 1 ? 'word' : 'words'}.` } : null;
}

function linkBlockInsight(block: LinkGridBlock, anonymous: boolean): { reasons: InsightReason[]; validity: BlockValidity; priority: BlockPriority } {
  if (!block.items.length) return { reasons: [{ code: 'action-only-links', detail: 'The link block has no links.' }], validity: 'low-value', priority: 'low' };
  const links = block.items.map((item) => analyseLink({ href: item.href, label: item.label, role: 'standalone', ...(item.group ? { group: item.group } : {}), ...(item.current ? { current: true } : {}) }, anonymous));
  const duplicateCount = block.items.length - new Set(block.items.map((item) => item.href)).size;
  const reasons: InsightReason[] = [];
  const duplicates = [...new Set(block.items.filter((item, index) => block.items.findIndex((other) => other.href === item.href) !== index).map((item) => item.href))];
  if (duplicateCount) reasons.push({ code: 'duplicate-links', detail: `${duplicateCount} repeated ${duplicateCount === 1 ? 'link' : 'links'} (${duplicates.slice(0, 3).join(', ')}${duplicates.length > 3 ? ', …' : ''}).` });
  if (links.every((link) => link.validity === 'low-value')) {
    reasons.push({ code: 'action-only-links', detail: 'Every link is an account, checkout, basket action, file, or unreadable address.' });
    return { reasons, validity: 'action-only', priority: 'low' };
  }
  return { reasons, validity: 'valid', priority: 'normal' };
}

function duplicateFormReason(analysis: FormAnalysis): InsightReason | null {
  return analysis.duplicateOf ? { code: 'duplicate-form', detail: `Repeats the form ${analysis.duplicateOf}.` } : null;
}

function formBlockInsight(form: FormBlock, analysis: FormAnalysis): { reasons: InsightReason[]; validity: BlockValidity; priority: BlockPriority } {
  const reasons: InsightReason[] = [];
  for (const reason of analysis.support.reasons) reasons.push({ code: 'unsupported-form', detail: reason });
  const duplicate = duplicateFormReason(analysis);
  if (duplicate) reasons.push(duplicate);
  if (analysis.duplicateControls.length) {
    const shown = analysis.duplicateControls.slice(0, 3).map((control) => `${control.count} × ${control.label}${control.name ? ` (${control.name})` : ''}`).join(', ');
    reasons.push({ code: 'duplicate-controls', detail: `${shown}${analysis.duplicateControls.length > 3 ? ', …' : ''}.` });
  }
  const noFields = !form.controls.some(meaningfulField);
  if (noFields && analysis.intent.purpose === 'form' && analysis.boilerplateControls.length && !analysis.duplicateOf) {
    reasons.push({ code: 'boilerplate-form', detail: 'Only a generic submit button, with no fields to fill in.' });
  }
  const unsupported = analysis.support.status === 'unsupported';
  const lowDuplicate = !!analysis.duplicateOf;
  const boilerplate = reasons.some((reason) => reason.code === 'boilerplate-form');
  if (unsupported) return { reasons, validity: 'action-only', priority: 'low' };
  if (lowDuplicate || boilerplate) return { reasons, validity: 'low-value', priority: 'low' };
  return { reasons, validity: 'valid', priority: 'normal' };
}

export function analysePage(page: Pick<SiteModelLike, 'blocks' | 'links'> & { personalized?: boolean }, options: { personalized?: boolean } = {}): PageInsight {
  const blocks = page.blocks;
  const links = page.links;
  const anonymous = !(options.personalized ?? page.personalized ?? false);
  const analyses = analyseForms(blocks);
  const formIntents: Record<string, FormIntent> = {};
  const forms: Record<string, FormAnalysis> = {};
  for (const [index, block] of blocks.entries()) {
    if (block.kind !== 'form') continue;
    const analysis = analyses.get(index) as FormAnalysis;
    if (!(block.id in formIntents)) {
      formIntents[block.id] = analysis.intent;
      forms[block.id] = analysis;
    }
  }
  const blockInsights = blocks.map((block, index): BlockInsight => {
    const content = blockContent(block);
    const reasons: InsightReason[] = [];
    const fragment = fragmentReason(block, content);
    if (fragment) reasons.push(fragment);
    let validity: BlockValidity = fragment ? 'fragmented' : 'valid';
    let priority: BlockPriority = 'normal';
    if (block.kind === 'form') {
      const analysis = analyses.get(index) as FormAnalysis;
      const form = formBlockInsight(block, analysis);
      reasons.push(...form.reasons);
      if (form.validity !== 'valid') {
        validity = form.validity;
        priority = form.priority;
      }
    } else if (block.kind === 'links') {
      const grid = linkBlockInsight(block, anonymous);
      reasons.push(...grid.reasons);
      if (grid.validity !== 'valid') {
        validity = grid.validity;
        priority = grid.priority;
      }
    }
    const uniqueReasons = reasons.filter((reason, idx, arr) => arr.findIndex((other) => other.code === reason.code && other.detail === reason.detail) === idx);
    const decision: BlockDecision = validity === 'valid' ? 'keep' : validity === 'fragmented' ? 'review' : 'deprioritize';
    return {
      index,
      kind: block.kind,
      ...(block.kind === 'form' ? { id: block.id } : {}),
      ...(content ? { content } : {}),
      validity,
      priority,
      decision,
      reasons: uniqueReasons,
    };
  });
  const linkInsights = links.map((link) => analyseLink(link, anonymous));
  const navigationGroups: NavigationGroupInsight[] = [];
  const groupPositions = new Map<string | undefined, number>();
  linkInsights.forEach((link) => {
    if (link.role !== 'nav') return;
    const group = link.group;
    const at = groupPositions.get(group);
    if (at === undefined) {
      groupPositions.set(group, navigationGroups.length);
      navigationGroups.push({ ...(group ? { group } : {}), links: [link] });
    } else navigationGroups[at].links.push(link);
  });
  return { blocks: blockInsights, formIntents, forms, links: linkInsights, navigationGroups };
}

interface SiteModelLike {
  blocks: Block[];
  links: LinkTarget[];
}

function analyseForms(blocks: Block[]): Map<number, FormAnalysis> {
  const forms = blocks.flatMap((block, index) => block.kind === 'form' ? [{ block, index }] : []);
  const first = new Map<string, string>();
  const byIndex = new Map<number, FormAnalysis>();
  for (const { block, index } of forms) {
    const signature = formSignature(block);
    const duplicateOf = first.get(signature);
    if (!duplicateOf) first.set(signature, block.id);
    byIndex.set(index, formInsight(block, duplicateOf));
  }
  return byIndex;
}
