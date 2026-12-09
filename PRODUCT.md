# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: engineers at Eneba reviewing an internship homework submission. They open the live URL, the GitHub repo and the AI chat log, judge the result in a few minutes, and later ask the author to explain the code. They care about a finished feel, how closely it looks and feels like eneba.com, sound architecture, and code they can trace.

In-story user: a gamer buying a digital game key, gift card or subscription, comparing sellers on price and checking out fast.

## Product Purpose

Keynova is a demo marketplace for digital game keys, built for the Eneba Software Engineer Intern assignment (deadline Friday 11 December 2026, 23:59 Vilnius). It must cover: a store with filters, sorting and search; a homepage assembled from blocks that each get content from their own backend endpoint; typo-tolerant global search; a product page with offers from several sellers; cart, simulated payment and delivery of a digital key; sign-up and sign-in with protected checkout and order history; and Eneba styling.

Success: the reviewers can use every part without hitting a broken state, recognise Eneba's look and feel, and find the depth in a few features done well rather than many done thinly.

## Positioning

What a reviewer should remember:

- Security built in: keys encrypted at rest, prices computed on the server, idempotent checkout (no double charge), owner checks on every order (no IDOR), CSRF and Origin checks, login throttling.
- Smart search: finds products despite typos, partial names and short names (gta, cod, bg3).
- Seller price comparison: several sellers per product, best available price first, stock shown.
- Explainable, simple code: a small PHP + React codebase the author can defend line by line.

## Operating Context

- Reviewed in a desktop browser through the deployed URL (Vercel frontend, Render backend on the free plan, which sleeps after 15 minutes idle, Neon PostgreSQL).
- Reviewers also read the GitHub repo and the full AI chat history; the author must explain any part of the code in an interview.

## Capabilities and Constraints

- Stack (fixed by the brief): React + TypeScript (Vite) frontend; PHP REST backend; PostgreSQL.
- Payment is simulated in test mode: only published test card numbers are accepted, so no real card can be entered. Keys are fake.
- Prices, stock and keys always come from the server; the browser's cart holds only offer IDs and quantities.
- Product covers are generated from a hue and the title; no copyrighted box art is used.

## Brand Commitments

- Name on screen: Keynova (the author's own name), not Eneba's name or logo.
- Look and feel follows eneba.com as the brief requires (theme colour fetched from eneba.com: #4618AC). The footer states it is a demo built for the Eneba assignment and not affiliated with Eneba.

## Evidence on Hand

- No real customers, reviews, ratings sources, sales figures, partner logos or testimonials exist. Catalog products, sellers, ratings, sales counts and prices are seeded demo data and must never be presented as real-world proof.
- No photography or official game art; none may be added without a licence.

## Product Principles

1. Brief first: every required part works end to end before anything is added.
2. Depth over breadth: a few features done thoroughly beat many done minimally.
3. Never trust the browser: security decisions live on the server and are visible in the code.
4. Every line explainable: prefer the simplest code that does the job.
5. Honest demo: no invented proof, no real payments, no borrowed brand marks.
