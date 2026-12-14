export const operations = ['toast_success', 'empty_state_viewed', 'empty_state_action'] as const;
export type Operation = typeof operations[number];

export function operationFromEvent(body: unknown): Operation | undefined {
  if (!body || typeof body !== 'object' || !('event' in body)) return;
  const { event } = body;
  if (!event || typeof event !== 'object' || !('type' in event) || event.type !== 'operation' ||
      !('context' in event)) return;
  return operations.find(code => code === event.context);
}
