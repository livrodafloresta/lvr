export default /* css */ `
:host {
  display: block;
  min-width: 0;
  --lvr-bg: #ffffff;
  --lvr-input-bg: #f8fafc;
  --lvr-border: #e2e8f0;
  --lvr-text: #0f172a;
  --lvr-muted: #64748b;
  --lvr-accent: #334155;
  --lvr-accent-on: #ffffff;
  --lvr-selected: rgba(255, 213, 100, 0.28);
  /* A selected gap hides its caret and is lit in this instead. */
  --lvr-caret: #0a84ff;
  --lvr-selected-gap: rgba(10, 132, 255, 0.16);
  /* A selection across lines, drawn by the editor itself (\`row__mark\`, \`row--range\`). */
  --lvr-range: rgba(10, 132, 255, 0.22);
  --lvr-bar: #0f172a;
  --lvr-row-height: 2.15em;
  font-family: "Public Sans", system-ui, sans-serif;
  color: var(--lvr-text);
}

button {
  font: inherit;
  color: inherit;
}

.rows {
  background: var(--lvr-input-bg);
  border: 1px solid var(--lvr-border);
  border-radius: 10px;
  padding: 8px 6px;
  font-family: "Lora", Georgia, serif;
  font-size: 1.05rem;
}

.row {
  display: flex;
  align-items: stretch;
  height: var(--lvr-row-height);
  border-radius: 6px;
  cursor: text;
}

.row--selected {
  background: var(--lvr-selected);
}

/* While a selection runs across lines, the cursor row shows only that. */
.rows--ranging .row--selected {
  background: transparent;
}

.row--range,
.row--gap.row--range {
  background: var(--lvr-range);
}

.row__ln {
  flex: none;
  width: 2.6em;
  padding: 0 0.4em 0 0;
  border: 0;
  background: transparent;
  text-align: right;
  font-family: "Public Sans", system-ui, sans-serif;
  font-size: 0.72em;
  color: var(--lvr-muted);
  cursor: pointer;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.row__ln:disabled {
  cursor: default;
}

.row--selected .row__ln:not(:disabled):empty::after {
  content: "+";
  opacity: 0.45;
}

.row__bars {
  flex: none;
  position: relative;
  width: 26px;
  margin-right: 8px;
}

.row__bar {
  position: absolute;
  width: 1.5px;
  top: 0.4em;
  bottom: 0.4em;
  background: var(--lvr-bar);
}

.row__bar--up {
  top: 0;
}

.row__bar--down {
  bottom: 0;
}

.row__text {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}

.row__input {
  position: relative; /* above .row__mark */
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  font: inherit;
  color: inherit;
  padding: 0 4px;
  /* 16px minimum keeps iOS Safari from zooming in on focus. */
  font-size: max(16px, 1em);
  caret-color: var(--lvr-caret);
}

/* Under the input, in its font and at its padding: the selected part of a first or last row. */
.row__mark {
  position: absolute;
  inset: 0 4px;
  display: flex;
  align-items: center;
  overflow: hidden;
  white-space: pre;
  font-size: max(16px, 1em);
  color: transparent;
  pointer-events: none;
}

.row__mark[hidden] {
  display: none;
}

.row__mark-pre {
  flex: none;
}

.row__mark-sel {
  flex: none;
  line-height: 1.6em;
  background: var(--lvr-range);
}

/* The first row of a selection is selected to its end, as in any text editor. */
.row__mark--to-end .row__mark-sel {
  flex: 1;
}

.row--gap .row__input {
  caret-color: transparent;
}

.row__input::placeholder {
  color: var(--lvr-muted);
  font-style: italic;
}

.row__hairline {
  display: none;
  position: absolute;
  left: 4px;
  top: 50%;
  width: 3.5em;
  height: 0;
  border-top: 1px solid var(--lvr-muted);
  opacity: 0.55;
  pointer-events: none;
}

.row--paragraph .row__hairline {
  border-top-style: dashed;
}

.row--gap .row__hairline {
  display: block;
}

.row--gap.row--selected {
  background: var(--lvr-selected-gap);
}

.row--gap.row--selected .row__hairline {
  border-top-color: var(--lvr-caret);
  opacity: 1;
}

/* --- toolbar ------------------------------------------------------------ */

.toolbar {
  position: sticky;
  bottom: 0;
  z-index: 2;
  margin-top: 12px;
  padding: 8px 6px 10px;
  background: rgba(255, 255, 255, 0.96);
  border-top: 1px solid var(--lvr-border);
  backdrop-filter: blur(6px);
}

/* One line, always: a second one moved the buttons as the cursor went from line to line. */
.toolbar__hint {
  margin: 0 0 8px;
  font-size: 0.78rem;
  line-height: 1.4;
  color: var(--lvr-muted);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Keyboard up: every pixel above it counts, the hint can wait. */
:host([keyboard]) .toolbar {
  margin-top: 8px;
  padding: 6px 4px;
}

:host([keyboard]) .toolbar__hint {
  display: none;
}

/* One row instead of two on a phone; what does not fit scrolls sideways. */
:host([keyboard]) .toolbar__row {
  flex-wrap: nowrap;
  justify-content: flex-start;
  overflow-x: auto;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

:host([keyboard]) .toolbar__row > * {
  flex: none;
}

.toolbar__row {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 5px;
}

/* One card per tool: the name on top, the buttons below. */
.tool-group {
  display: inline-flex;
  flex-direction: column;
  border: 1px solid var(--lvr-border);
  border-radius: 8px;
  background: var(--lvr-input-bg);
  overflow: hidden;
}

.tool-group__label {
  padding: 4px 6px 1px;
  font-size: 0.66rem;
  line-height: 1.2;
  font-weight: 500;
  color: var(--lvr-muted);
  text-align: center;
  white-space: nowrap;
  user-select: none;
}

.tool-group__buttons {
  display: flex;
  justify-content: center;
}

.step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
  color: var(--lvr-text);
  width: 40px;
  height: 32px;
  padding: 0;
  cursor: pointer;
}

/* The hairline between "−" and "+". */
.step + .step {
  border-left: 1px solid var(--lvr-border);
}

.step--wide {
  flex: 1;
}

.step:hover:not(:disabled) {
  background: #e2e8f0;
}

/* The pen on a line that already carries a notation. */
.step--active,
.step--active:hover:not(:disabled) {
  background: var(--lvr-accent);
  color: var(--lvr-accent-on);
}

.step__icon {
  width: 16px;
  height: 16px;
}

button:disabled {
  opacity: 0.35;
  cursor: default;
}

/* --- notation dialog ------------------------------------------------------ */

.dialog {
  border: 0;
  border-radius: 14px;
  padding: 20px;
  width: min(360px, calc(100vw - 32px));
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
  color: var(--lvr-text);
}

.dialog::backdrop {
  background: rgba(15, 23, 42, 0.45);
}

.dialog__form {
  display: grid;
  gap: 14px;
  margin: 0;
}

.dialog__title {
  margin: 0;
  font-weight: 600;
}

.dialog__input {
  font: inherit;
  font-size: 16px;
  padding: 10px 12px;
  border: 1px solid var(--lvr-border);
  border-radius: 10px;
  background: var(--lvr-input-bg);
  color: inherit;
}

.dialog__actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.btn {
  border: 1px solid var(--lvr-border);
  border-radius: 999px;
  background: var(--lvr-bg);
  padding: 8px 16px;
  font-weight: 500;
  cursor: pointer;
}

.btn--primary {
  background: var(--lvr-accent);
  border-color: var(--lvr-accent);
  color: var(--lvr-accent-on);
}
`;
