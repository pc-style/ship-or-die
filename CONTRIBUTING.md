# Contributing

Follow the [local setup](README.md#local-preview), branch from `main`, and open a pull request. Include what changed, how you tested it, and screenshots for visible changes. Use synthetic accounts and anonymize any logs.

Run the same checks as GitHub Actions with Node 26:

```sh
npm ci
npm test
npx tsc -p convex --noEmit
npm run build
VITE_CONVEX_URL=http://127.0.0.1:3210 node build-server.mjs
npm audit --audit-level=high
```

Keep credentials and local data out of Git. Don't run changes from an untrusted fork with production or preview credentials. Report security issues [privately](SECURITY.md).
