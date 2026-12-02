# @nexora/config

Shared configuration for the NEXORA monorepo:

- `tsconfig/base.json` — strict TypeScript defaults for all packages
- `tsconfig/nest.json` — NestJS-flavoured config (CommonJS, decorators)
- `tsconfig/react.json` — React/Vite-flavoured config
- `prettier.json` — shared Prettier settings (apps reference it via the
  `prettier` key in their package.json)
- `eslint-base.json` — minimal shared ESLint base; apps layer their
  framework-specific rules on top
