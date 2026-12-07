import type { AiSuggestion } from './ai';
import type { FieldDescriptor } from './types';
import type { SemanticDecision } from './semantic-plan';

/** No automatic subset has passed admission evaluation. Safe default is review. */
export function decideSemanticSource(_field: FieldDescriptor, _suggestion: AiSuggestion): SemanticDecision {
  return 'review';
}
