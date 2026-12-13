# First contract in 10 minutes

A prototype that helps a general contractor go from the Word subcontracts they already have to their first contract on Contracts Connected. The user uploads past contracts, confirms which parts change and saves a template. They then fill in a new contract, check it and download a finished `.docx`.

- [PRODUCT.md](PRODUCT.md) explains the problem, the choices and the known limits.
- [The finished Bayside Concrete contract](deliverables/Subcontract%20NB-2026-047-SC-006%20-%20Bayside%20Concrete%20Co.docx) was made with this app.

## How to run

You need Docker with Compose 2.24 or newer. From the repository root, run:

```bash
docker compose up --build
```

Then open <http://localhost:5173>. The API answers at <http://localhost:3000/api/health>.

The first build takes about a minute on a fast connection, and longer on a slow one, because SuperDoc is large. The image uses about 1 GB of disk space. Later starts take seconds. Stop everything with `Ctrl+C`.

### Try it with the sample contracts

1. Drop the three Word files from `.claude/context/challenge/docs/` on the first screen. Most file managers hide folders that start with a dot, so you may need to show hidden files.
2. Check the values, then save the template.
3. Fill in the new contract with the Bayside Concrete details from the [brief](.claude/context/challenge/BRIEF.md), check it and download it.

The [demo script](docs/demo.md) has every step, the values to type and what to point out.

### API keys (optional)

With a key, the app suggests the values in your first contract. Without one, you copy them from the contract yourself.

To add keys, copy `.env.example` to `.env`, set `GEMINI_API_KEY`, `OPENROUTER_API_KEY` or both, and run the command again. Free tiers may use the text you send to improve their products, so do not use them with real contracts.

### Data

Everything is stored in the `data/` folder: templates, new contracts, and the projects and retainage rates seen so far. Uploaded contracts stay there only until their template is saved or the app restarts. There is no database. To start again from zero, run `docker compose down`, delete the `data/` folder and start the app again.

## Tests

Type checks and tests run in the container, for the API and the screens:

```bash
docker compose run --rm api npm run typecheck
docker compose run --rm api npm test
```

## Technologies

- Node.js and TypeScript (API)
- Vue and TypeScript (frontend)
- [SuperDoc](https://docs.superdoc.dev) (Word documents)
- Gemini API, with OpenRouter as fallback (suggests the values)
- Vitest (tests)
- Docker

## License

[GNU Affero General Public License v3.0](LICENSE). SuperDoc is used under AGPLv3. It includes DOCX Engine (`@superdoc/docx-engine`), which is proprietary software with [its own license](https://unpkg.com/@superdoc/docx-engine@0.38.0/DOCX-ENGINE-LICENSE.md).
