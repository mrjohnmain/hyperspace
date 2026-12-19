import { describe, expect, it } from 'vitest';
import { planCabinPage } from '../../src/layout/pagePlan';
import type { FormBlock, FormControl, SiteModel } from '../../src/site/model';
import { extractFixture } from './formatFixtures';
import { model as modelFixture } from './helpers';

const control = (over: Partial<FormControl> = {}): FormControl => ({ id: 'c', tag: 'input', type: 'text', name: 'q', label: 'Search', disabled: false, readOnly: false, required: false, value: '', visible: true, ...over });
const search = (label = 'Search'): FormBlock => ({ kind: 'form', id: 'search', label, action: 'https://shop.example/search', method: 'get', enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls: [control(), control({ id: 'go', tag: 'button', type: 'submit', name: '', label, value: '', buttonType: 'submit' })] });
const post = (id: string, label: string): FormBlock => ({ kind: 'form', id, label, action: `https://shop.example/${id}`, method: 'post', enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls: [control({ id: 'qty', type: 'hidden', name: 'qty', label: '', value: '1', visible: false }), control({ id: 'go', tag: 'button', type: 'submit', name: '', label, value: '', buttonType: 'submit' })] });
const page = (over: Partial<SiteModel> = {}): SiteModel => {
  const extracted = extractFixture();
  return { ...modelFixture({ url: extracted.url, blocks: extracted.blocks, links: extracted.links }), ...over };
};

describe('planner follow-up action diagnosis', () => {
  it('keeps preferred Search as the form podium while recognising the outcome CTA as the follow-up', () => {
    const searchBlock = search();
    const plan = planCabinPage(page({ blocks: [...page().blocks, searchBlock] }));
    expect(plan.primary).toBe(searchBlock);
    expect(plan.primarySearch).toBe(true);
    expect(plan.pageAction).toMatchObject({ status: 'accepted', href: 'https://shop.example/shopping_cart', label: 'View Your Cart', ctaIndex: expect.any(Number), outcomeText: 'Item added to your cart' });
    const feature = plan.diagnostics.find((diagnostic) => diagnostic.kind === 'feature');
    expect(feature).toMatchObject({ subject: 'View Your Cart', action: 'emphasise poster CTA' });
    expect(feature?.reason).toContain('Item added to your cart');
    expect(feature?.reason).toContain('https://shop.example/shopping_cart');
    expect(feature?.reason).toContain('Search');
    expect(feature?.reason).toMatch(/real link hotspot/);
    expect(feature?.reason).toMatch(/not a second podium/);
    const podiums = plan.diagnostics.filter((diagnostic) => diagnostic.kind === 'podium');
    expect(podiums).toHaveLength(1);
  });

  it('accepts the CTA on an added outcome whose cards leave several POST tasks without a single podium', () => {
    const plan = planCabinPage(page({ blocks: [...page().blocks, post('first', 'Add First'), post('second', 'Add Second')] }));
    expect(plan.primary).toBeNull();
    expect(plan.pageAction?.label).toBe('View Your Cart');
    expect(plan.diagnostics.find((diagnostic) => diagnostic.kind === 'feature')?.reason).toMatch(/No supported form qualifies/);
  });

  it('lets the single supported POST task win and explains the CTA stays ordinary', () => {
    const add = post('added', 'Add to Cart');
    const plan = planCabinPage(page({ blocks: [...page().blocks, add] }));
    expect(plan.primary).toBe(add);
    expect(plan.pageAction).toBeUndefined();
    const content = plan.diagnostics.filter((diagnostic) => diagnostic.kind === 'content' && diagnostic.subject === 'View Your Cart');
    expect(content).toHaveLength(1);
    expect(content[0]).toMatchObject({ action: 'ordinary poster link' });
    expect(content[0].reason).toContain('Add to Cart');
    expect(content[0].reason).toMatch(/takes precedence/);
  });

  it('carries no page action when there is no outcome evidence, and emits no misleading decision', () => {
    const blocks = page().blocks.filter((block) => !(block.kind === 'heading' && block.runs.some((run) => run.text.includes('Item added'))));
    const plan = planCabinPage(page({ blocks }));
    expect(plan.pageAction).toBeUndefined();
    const content = plan.diagnostics.find((diagnostic) => diagnostic.subject === 'View Your Cart');
    expect(content).toMatchObject({ kind: 'content', action: 'ordinary poster link' });
    expect(content?.reason).toMatch(/no visible success or outcome block/);
    const withoutCart = page({ blocks: blocks.filter((block) => !(block.kind === 'paragraph' && block.runs.some((run) => run.href?.endsWith('/shopping_cart')))) });
    const withoutCartPlan = planCabinPage(withoutCart);
    expect(withoutCartPlan.pageAction).toBeUndefined();
    expect(withoutCartPlan.diagnostics.some((diagnostic) => diagnostic.subject === 'View Your Cart')).toBe(false);
  });

  it('diagnoses a prominent cart-view link on the basket page as current-location content, not a follow-up', () => {
    const plan = planCabinPage(page({ url: 'https://shop.example/shopping_cart' }));
    expect(plan.pageAction).toBeUndefined();
    const content = plan.diagnostics.find((diagnostic) => diagnostic.subject === 'View Your Cart');
    expect(content).toMatchObject({ kind: 'content', action: 'ordinary poster link' });
    expect(content?.reason).toMatch(/already being shown/);
  });

  it('diagnoses a merely textual cart-view link on an outcome page as not prominent enough', () => {
    const blocks = page().blocks.map((block) => {
      if (block.kind !== 'paragraph' || !block.runs.some((run) => run.href?.endsWith('/shopping_cart'))) return block;
      const { box: _box, background: _background, ...rest } = block;
      return { ...rest, align: 'left' as const };
    });
    const plan = planCabinPage(page({ blocks }));
    expect(plan.pageAction).toBeUndefined();
    const content = plan.diagnostics.find((diagnostic) => diagnostic.subject === 'View Your Cart');
    expect(content?.reason).toMatch(/not a prominent filled, padded action box/);
  });
});
