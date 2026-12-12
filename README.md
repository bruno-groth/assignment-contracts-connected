# First contract in 10 minutes

A prototype that helps a general contractor go from the Word subcontracts they already have to their first contract on Contracts Connected. The user uploads a contract, confirms which parts change, fills them in, reviews the differences and downloads a finished `.docx`.

## How to run

You need Docker with Compose 2.24 or newer. From the repository root, run:

```bash
docker compose up --build
```

Then open <http://localhost:5173>. The API answers at <http://localhost:3000/api/health>.

The first build takes about a minute on a fast connection, and longer on a slow one, because SuperDoc is large. The image uses about 1 GB of disk space. Later starts take seconds. Stop everything with `Ctrl+C`.

The application starts without any API keys. To add them, copy `.env.example` to `.env` and fill in the values.

The screens are not built yet. For now the page shows the result of a Word filling experiment, which you create with:

```bash
docker compose run --rm api npm run experiment -w api
```

Type checks and tests also run in the container:

```bash
docker compose run --rm api npm run typecheck
docker compose run --rm api npm test
```

## Technologies

- Node.js and TypeScript (API)
- Vue and TypeScript (frontend)
- [SuperDoc](https://docs.superdoc.dev) (Word documents)
- Gemini API, with OpenRouter as fallback (suggests fill-in fields)
- Vitest (tests)
- Docker

## License

[GNU Affero General Public License v3.0](LICENSE). SuperDoc is used under AGPLv3. It includes DOCX Engine (`@superdoc/docx-engine`), which is proprietary software with [its own license](https://unpkg.com/@superdoc/docx-engine@0.38.0/DOCX-ENGINE-LICENSE.md).
