type Handler = (payload: any) => void
const handlers = new Map<string, Set<Handler>>()

export const bus = {
  on(evt: string, fn: Handler) {
    if (!handlers.has(evt)) handlers.set(evt, new Set())
    handlers.get(evt)!.add(fn)
    return () => {
      handlers.get(evt)!.delete(fn)
    }
  },
  emit(evt: string, payload?: any) {
    handlers.get(evt)?.forEach((fn) => fn(payload))
  },
}
