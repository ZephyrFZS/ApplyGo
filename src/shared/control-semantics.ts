import type { FieldDescriptor } from './types';

/** Only a verified driver may declare that every list item must be selected. */
export function requiresAllItems(descriptor: FieldDescriptor): boolean {
  return ['generic-element-ui-multi-select-v1', 'native-html-multi-select-v1'].includes(descriptor.evidence?.componentId ?? '');
}
