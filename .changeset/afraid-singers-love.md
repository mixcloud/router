---
'@tanstack/react-router': minor
---

feat: opt in to concurrent router subscriptions by passing React's experimental `unstable_createStore` as `experimental_createStore` to `createRouter`. Requires matching React and React DOM builds with store support and one root per router.
