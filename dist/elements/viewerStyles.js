export default /* css */ `
:host {
  display: block;
  --lvr-paper: #ffffff;
  --lvr-ink: #1e293b;
  --lvr-ink-strong: #111827;
  --lvr-ink-muted: #6b7280;
  --lvr-font-size: 15px;
  /* The title rule: outer quarters fade in, middle solid. */
  --lvr-rule: linear-gradient(90deg, transparent, #000000 25%, #000000 75%, transparent);
  --lvr-bar: #000000;
  color: var(--lvr-ink);
}

.page {
  background: var(--lvr-paper);
  font-family: "Lora", Georgia, serif;
  font-size: var(--lvr-font-size);
  line-height: 1.5;
  padding: 1.6em 1.4em 2em;
}

.hino + .hino {
  margin-top: 3em;
  padding-top: 2em;
  border-top: 1px dashed #d1d5db;
}

/* \`pages\`: one sheet per hino, page-shaped at least, after the cover. */
:host([pages]) .page {
  background: transparent;
  padding: 0;
}

.sheet {
  aspect-ratio: 1 / 1.414;
  background: var(--lvr-paper);
  padding: 1.6em 1.4em 2em;
  border-radius: 3px;
  box-shadow: 0 6px 22px rgba(15, 23, 42, 0.12);
}

.sheet + .sheet {
  margin-top: 16px;
}

.sheet--cover {
  display: flex;
  align-items: center;
  justify-content: center;
}

.cover {
  width: 100%;
  text-align: center;
  color: var(--lvr-ink-strong);
}

.cover__title {
  font-size: 2em;
  font-weight: 600;
  line-height: 1.2;
  margin: 0;
  overflow-wrap: anywhere;
}

.cover .hino__rule {
  width: 60%;
  margin-top: 0.7em;
}

.cover__author {
  margin: 0.8em 0 0;
  font-size: 1.1em;
}

.hino--missing .hino__title {
  color: var(--lvr-ink-muted);
}

.hino__header {
  margin-bottom: 1em;
}

.hino__heading {
  text-align: center;
}

.hino__number {
  font-family: "Public Sans", system-ui, sans-serif;
  font-size: 1.4em;
  font-weight: 700;
  line-height: 1.1;
  color: var(--lvr-ink-strong);
}

.hino__rule {
  height: 1px;
  background: var(--lvr-rule);
  margin: 0.075em auto 0.125em;
  width: 80%;
}

.hino__title {
  font-family: "Public Sans", system-ui, sans-serif;
  font-size: 1.4em;
  font-weight: 700;
  margin: 0;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}

.hino__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
  margin: 0.6em auto 0;
  max-width: 80%;
  font-family: "Public Sans", system-ui, sans-serif;
  color: var(--lvr-ink-strong);
}

.hino__author {
  flex: 1;
  font-size: 0.95em;
  margin: 0;
}

/* Below the last stanza, when the author holds the row under the title. */
.hino__offered {
  margin: 1.5em 0 0;
  font-family: "Public Sans", system-ui, sans-serif;
  font-size: 0.85em;
  text-align: center;
  color: var(--lvr-ink-muted);
}

.hino__notation {
  margin: 0 0 0 auto;
  flex: none;
  font-size: 0.95em;
  font-style: italic;
  text-align: right;
}

.strophe {
  margin-bottom: 1em;
}

.strophe:last-child {
  margin-bottom: 0;
}

.hino__body > .strophe:first-child,
.hino__body > .hino__last:first-child {
  margin-top: 1em;
}

.line {
  display: flex;
  align-items: baseline;
  min-height: 1.4em;
}

.line--paragraph {
  margin-top: 0.7em;
}

.line__lnotation {
  flex: none;
  width: 2em;
  text-align: right;
  padding-right: 0.35em;
  font-size: 0.8em;
  color: var(--lvr-ink-muted);
}

.line__bars {
  flex: none;
  position: relative;
  width: 1.2em;
  margin-right: 0.6em;
  min-height: 1.2em;
}

.line__bar {
  position: absolute;
  width: 1px;
  min-height: 1em;
  background: var(--lvr-bar);
  transform: translateY(5px);
}

.line__content {
  flex: 1;
  min-width: 0;
}

.line__text {
  display: inline-block;
  overflow-wrap: anywhere;
}

.sle {
  margin-top: 1.5em;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: #1e293b;
}

.sle__icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}
`;
