# pi-btw

A minimalistic [pi](https://github.com/badlogic/pi) extension that lets you ask a quick side question without interrupting the current conversation or adding to the session history.

## Install

```bash
pi install git:github.com/ashrafurkhan/pi-btw
```

Or try it without installing:

```bash
pi -e git:github.com/ashrafurkhan/pi-btw
```

## Usage

| Entry point | Description |
|---|---|
| `/btw <question>` | Ask a question inline |
| `/btw` | Opens an input prompt, then asks |
| `Ctrl+B` | Keyboard shortcut — same as `/btw` |

The answer appears in a scrollable overlay on top of whatever the agent is doing.

### Overlay controls

| Key | Action |
|---|---|
| `↑` / `k` | Scroll up |
| `↓` / `j` | Scroll down |
| `PgUp` / `PgDn` | Page scroll |
| `Home` / `End` | Jump to top / bottom |
| `Esc` / `q` | Dismiss |

## How it works

- Makes a **separate LLM call** using your current model — completely independent of the session
- Shows a **loading spinner overlay** while waiting (cancellable with `Esc`)
- Renders the answer as **Markdown** in a bordered, scrollable overlay
- **Nothing** is added to the conversation history

## License

MIT
