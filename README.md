# RAISE

**Requirements Analysis and Intelligent Specification Engine**

RAISE is an AI-assisted workspace for business analysts. It guides stakeholders through a structured requirements conversation and generates project documentation (BRD and SRS, with estimation planned) from the answers.

## Tech stack

- React 18 + TypeScript + Vite
- Tailwind CSS with shadcn/ui (Radix) components
- TanStack Query and TanStack Table
- React Router 7

## Getting started

```bash
npm install
npm run dev
```

Create a `.env` file in the project root before running (it is not committed):

```bash
VITE_API_URL="/api"
API_PROXY_TARGET="https://aibauat-backend-1091416851239.asia-south1.run.app"
```

`VITE_API_URL` keeps API calls same-origin; `API_PROXY_TARGET` is the backend the dev server forwards `/api` to (production uses the rewrite in `vercel.json`).

| Script            | Purpose                                 |
| ----------------- | --------------------------------------- |
| `npm run dev`     | Start the Vite dev server               |
| `npm run build`   | Type-check and create a production build |
| `npm run lint`    | Run ESLint                              |
| `npm run preview` | Preview the production build            |

## Brand and design system

The official logo lives at `public/logo.jpg`; favicons (`favicon-32.png`, `favicon-64.png`, `apple-touch-icon.png`) and the sidebar size (`logo-192.png`) are proportional downscales of it. In code, use the `BrandLogo` component (`src/components/custom/BrandLogo.tsx`) and the `BRAND_NAME` / `BRAND_FULL_NAME` constants rather than hard-coding them.

Theme tokens are defined in `src/index.css` (shadcn CSS variables) and exposed as Tailwind colours under `raise-*` in `tailwind.config.js`.

| Token                  | Hex       | Use                                     |
| ---------------------- | --------- | --------------------------------------- |
| `raise-teal`           | `#064C49` | Primary actions, headings accent        |
| `raise-teal-dark`      | `#073B39` | Sidebar, brand panels                   |
| `raise-teal-secondary` | `#0B625B` | Hover states, secondary emphasis        |
| `raise-gold`           | `#D99A22` | Focus rings, highlights, active markers |
| `raise-champagne`      | `#E9BD63` | Accents on dark surfaces                |
| `raise-ivory`          | `#FAF7F0` | App background                          |
| `raise-white`          | `#FFFFFF` | Cards, inputs, dialogs                  |
| `raise-surface`        | `#F5EBD7` | Soft gold surfaces, table headers       |
| `raise-text`           | `#183B39` | Primary text                            |
| `raise-muted`          | `#687572` | Secondary text                          |
| `raise-border`         | `#E8DCC5` | Borders and dividers                    |

Typography: Montserrat for headings (`font-display`), Inter for body text (`font-sans`).

Use gold sparingly, for highlights and focus, not for large fills.
