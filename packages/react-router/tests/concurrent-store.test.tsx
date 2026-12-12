import * as React from 'react'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import {
  Link,
  RouterProvider,
  createControlledPromise,
  createMemoryHistory,
  createRootRoute,
  createRouter,
  useLocation,
  useRouterState,
} from '../src'

afterEach(cleanup)

// Available in the experimental build of react/react#38728.
const createStore = (React as any).unstable_createStore

test.skipIf(!createStore)(
  'a suspended navigation keeps the committed route interactive',
  async () => {
    const gate = createControlledPromise<void>()
    const started = vi.fn()
    let navigation!: Promise<void>
    const root = createRootRoute({
      validateSearch: (search) => ({ page: Number(search.page) }),
      component: function Page() {
        const [count, setCount] = React.useState(0)
        const [pending, startTransition] = React.useTransition()
        const { page } = root.useSearch()
        const href = useLocation({ select: (location) => location.href })
        const current = useRouterState({
          select: (state) => state.matches[0]?.search.page,
        })
        if (href === '/?page=2' && gate.status === 'pending') {
          started()
          throw gate
        }
        return (
          <>
            <button
              onClick={() =>
                startTransition(() => {
                  navigation = router.navigate({ to: '/', search: { page: 2 } })
                })
              }
            >
              {pending ? 'Loading' : 'Next'}
            </button>
            <button onClick={() => setCount(count + 1)}>{count}</button>
            <div>
              {page} / {String(current)} / {href}
            </div>
            <Link to="/" search={{ page: 1 }}>
              First
            </Link>
          </>
        )
      },
    })
    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory({ initialEntries: ['/?page=1'] }),
      experimental_createStore: createStore,
    })
    const view = render(<RouterProvider router={router} />)
    await screen.findByText('1 / 1 / /?page=1')
    await waitFor(() => expect(router.state.status).toBe('idle'))
    const rendered = vi.fn()
    router.subscribe('onRendered', rendered)
    fireEvent.click(screen.getByText('Next'))
    try {
      await waitFor(() => expect(started).toHaveBeenCalled())
      view.rerender(<RouterProvider router={router} />)
      expect(screen.getByText('Loading')).toBeVisible()
      fireEvent.click(screen.getByText('0'))
      expect(screen.getByText('1')).toBeVisible()
      expect(screen.getByText('1 / 1 / /?page=1')).toBeVisible()
      expect(screen.getByRole('link')).toHaveAttribute('aria-current', 'page')
      expect(rendered).not.toHaveBeenCalled()
    } finally {
      await act(async () => {
        gate.resolve()
        await gate
      })
    }
    await navigation
    expect(screen.getByText('Next')).toBeVisible()
    expect(screen.getByText('2 / 2 / /?page=2')).toBeVisible()
    expect(screen.getByRole('link')).not.toHaveAttribute('aria-current')
    expect(rendered).toHaveBeenCalledTimes(1)
  },
)

test('the server never creates a concurrent store', async () => {
  const factory = vi.fn(() => {
    throw new Error('Unexpected client subscription')
  })
  const router = createRouter({
    routeTree: createRootRoute(),
    isServer: true,
    history: createMemoryHistory(),
    experimental_createStore: factory,
  })
  await router.load()
  expect(factory).not.toHaveBeenCalled()
})

test.skipIf(!createStore)(
  'a newer navigation can supersede a suspended match',
  async () => {
    const gate = createControlledPromise<void>()
    const started = vi.fn()
    const pending = gate.then()
    const linkText = vi.fn(() => 'Home')
    const home = (
      <Link to="/" search={{ page: 0 }}>
        {linkText}
      </Link>
    )
    const root = createRootRoute({
      validateSearch: (search) => ({ page: Number(search.page) }),
      component: function Page() {
        const { page } = root.useSearch()
        if (page === 2) {
          started()
          React.use(pending)
        }
        return (
          <>
            {home}
            <div>Page {page}</div>
          </>
        )
      },
    })
    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory({ initialEntries: ['/?page=1'] }),
      experimental_createStore: createStore,
    })
    render(<RouterProvider router={router} />)
    await screen.findByText('Page 1')
    await waitFor(() => expect(router.state.status).toBe('idle'))
    linkText.mockClear()
    const rendered: Array<string> = []
    router.subscribe('onRendered', (event) =>
      rendered.push(event.toLocation.href),
    )
    const first = router.navigate({ to: '/', search: { page: 2 } })
    try {
      await waitFor(() => expect(started).toHaveBeenCalled())
      expect(screen.getByText('Page 1')).toBeVisible()
      const next = router.navigate({ to: '/', search: { page: 3 } })
      await screen.findByText('Page 3')
      await Promise.all([first, next])
    } finally {
      await act(async () => {
        gate.resolve()
        await gate
      })
    }
    expect(screen.getByText('Page 3')).toBeVisible()
    expect(rendered).toEqual(['/?page=3'])
    expect(linkText).not.toHaveBeenCalled()
  },
)
