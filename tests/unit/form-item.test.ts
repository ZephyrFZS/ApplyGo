import { expect, it } from 'vitest';
import { formItemRootKindOf } from '../../src/content/form-item';

/** Minimal closest() stand-in for unit tests without jsdom. */
function fakeElement(chain: string[]): Element {
  const nodes = chain.map((className) => {
    const node = {
      className,
      classList: { contains: (name: string) => className.split(/\s+/).includes(name) },
      closest(selector: string) {
        const parts = selector.split(',').map((part) => part.trim().replace(/^\./, ''));
        let current: typeof node | null = node;
        while (current) {
          if (parts.some((part) => current!.className.split(/\s+/).includes(part))) return current as unknown as Element;
          current = (current as { parent?: typeof node }).parent ?? null;
        }
        return null;
      },
    };
    return node;
  });
  for (let index = 0; index < nodes.length - 1; index += 1) {
    (nodes[index] as { parent?: unknown }).parent = nodes[index + 1];
  }
  return nodes[0] as unknown as Element;
}

it('prefers Formily root when nested under both Formily and atsx-looking wrappers', () => {
  const input = fakeElement(['', 'atsx-select', 'ud-formily-item']);
  expect(formItemRootKindOf(input)).toBe('ud-formily-item');
});

it('recognizes classic atsx and phoenix roots', () => {
  expect(formItemRootKindOf(fakeElement(['input', 'atsx-form-item']))).toBe('atsx-form-item');
  expect(formItemRootKindOf(fakeElement(['input', 'form-item']))).toBe('form-item');
  expect(formItemRootKindOf(fakeElement(['input', 'page']))).toBe('none');
});
