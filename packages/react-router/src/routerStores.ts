import {
  batch,
  createAtom,
  useSelector as useSyncSelector,
} from '@tanstack/react-store'
import {
  createNonReactiveMutableStore,
  createNonReactiveReadonlyStore,
} from '@tanstack/router-core'
import { isServer } from '@tanstack/router-core/isServer'
import { reactUse } from './utils'
import type { Readable } from '@tanstack/react-store'
import type { GetStoreConfig, RouterReadableStore } from '@tanstack/router-core'

type ReactStore<T> = { update: (value: T) => void }
type CreateStore = <T>(initial: T) => ReactStore<T>

// Stable React typings do not include the experimental use(store) overload.
export const readStore = reactUse as unknown as <T>(store: ReactStore<T>) => T

declare module '@tanstack/router-core' {
  export interface RouterReadableStore<TValue> extends Readable<TValue> {
    /** @internal */
    _concurrent?: () =>
      | { store: ReactStore<TValue>; createStore: CreateStore }
      | undefined
  }
  export interface RouterOptionsExtensions {
    /**
     * Pass React.unstable_createStore from a matching experimental React and
     * React DOM build at router creation. Client-only, one React root per
     * router. Remount the provider when changing modes. Do not return the
     * navigation promise from a transition action: it waits for commit.
     * Selectors run during render and subscribe to the entire source atom.
     */
    experimental_createStore?: CreateStore
  }
}
export function getStoreFactory(
  opts: { isServer?: boolean; ssr?: unknown },
  createStore?: CreateStore,
): ReturnType<GetStoreConfig> {
  if (isServer ?? opts.isServer) {
    return {
      createMutableStore: createNonReactiveMutableStore,
      createReadonlyStore: createNonReactiveReadonlyStore,
      batch: (fn) => fn(),
    }
  }
  if (createStore) {
    // Each atom owns one React store for its lifetime. Keep synchronous reads,
    // batching and all imperative subscribers on the original atom.
    const mirror = <T, TAtom extends RouterReadableStore<T>>(
      atom: TAtom & RouterReadableStore<T>,
    ) => {
      const store = createStore(atom.get())
      const bridge = { store, createStore }
      // Hydration installs router.ssr after store construction. React would
      // hydrate from the empty, pre-dehydration matches in the initial store.
      atom._concurrent = () => (opts.ssr ? undefined : bridge)
      atom.subscribe(store.update)
      return atom
    }
    return {
      createMutableStore: (value) => mirror(createAtom(value)),
      createReadonlyStore: (read) => mirror(createAtom(read)),
      batch,
    }
  }
  return {
    createMutableStore: createAtom,
    createReadonlyStore: createAtom,
    batch: batch,
  }
}

export function useSelector<T, TSelected = NoInfer<T>>(
  source: RouterReadableStore<T>,
  select?: (value: T) => TSelected,
  options?: { compare?: (a: TSelected, b: TSelected) => boolean },
): TSelected {
  const bridge = source._concurrent?.()
  if (bridge) {
    const value = readStore(bridge.store)
    return select ? select(value) : (value as unknown as TSelected)
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks -- fixed at router creation
  return useSyncSelector(source, select, options)
}
