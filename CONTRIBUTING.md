# Contributing

Issues and pull requests are welcome. Keep it small and evidence-first:

- Bug reports: include the exact command, the model and revision, and the full output. A reproduction against `hf-internal-testing/tiny-random-gpt2` (public, tiny) helps most.
- Code: TypeScript strict, zero runtime dependencies. Run `npm run build`, `npm test`, and `npm run lint` before opening a PR.
- Tests: every verdict rule and every new flag needs a test. Live tests in `test/live.test.js` must soft-skip on Hub API 403/429 so CI stays green when the Hub is unreachable.
- Docs: public content is English only, ASCII only. Never add install instructions for a package manager publish that has not happened yet.
