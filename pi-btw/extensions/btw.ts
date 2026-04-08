/**
 * btw — ask a quick side question without interrupting the current conversation.
 *
 * Entry points:
 *   /btw <question>   — ask inline
 *   /btw              — opens an input prompt first
 *   Ctrl+B            — keyboard shortcut, opens input prompt
 *
 * The answer is shown in a dismissable overlay. The main agent keeps working.
 * Nothing is added to the session history.
 */

import { complete, type UserMessage } from "@mariozechner/pi-ai";
import type { ExtensionAPI, ExtensionCommandContext, Theme } from "@mariozechner/pi-coding-agent";
import { BorderedLoader, getMarkdownTheme } from "@mariozechner/pi-coding-agent";
import {
	Key,
	Markdown,
	matchesKey,
	truncateToWidth,
	visibleWidth,
	wrapTextWithAnsi,
} from "@mariozechner/pi-tui";

const SYSTEM_PROMPT = `You are a helpful assistant answering a quick side question. Be concise and direct. Use markdown formatting when it helps clarity.`;

export default function (pi: ExtensionAPI) {
	// ── shared logic ────────────────────────────────────────────────────

	async function askBtw(question: string, ctx: ExtensionCommandContext) {
		if (!ctx.model) {
			ctx.ui.notify("No model selected", "error");
			return;
		}

		// 1. Show loader overlay while waiting for answer
		const answer = await ctx.ui.custom<string | null>(
			(tui, theme, _kb, done) => {
				const loader = new BorderedLoader(tui, theme, `Thinking…`);
				loader.onAbort = () => done(null);

				(async () => {
					try {
						const auth = await ctx.modelRegistry.getApiKeyAndHeaders(ctx.model!);
						if (!auth.ok || !auth.apiKey) {
							throw new Error(auth.ok ? `No API key for ${ctx.model!.provider}` : auth.error);
						}

						const userMessage: UserMessage = {
							role: "user",
							content: [{ type: "text", text: question }],
							timestamp: Date.now(),
						};

						const response = await complete(
							ctx.model!,
							{ systemPrompt: SYSTEM_PROMPT, messages: [userMessage] },
							{ apiKey: auth.apiKey, headers: auth.headers, signal: loader.signal },
						);

						if (response.stopReason === "aborted") {
							done(null);
							return;
						}

						const text = response.content
							.filter((c): c is { type: "text"; text: string } => c.type === "text")
							.map((c) => c.text)
							.join("\n");

						done(text || "(empty response)");
					} catch (err: unknown) {
						const msg = err instanceof Error ? err.message : String(err);
						done(`Error: ${msg}`);
					}
				})();

				return loader;
			},
			{ overlay: true },
		);

		if (answer === null) return;

		// 2. Show answer in a scrollable overlay
		await ctx.ui.custom<void>(
			(_tui, theme, _kb, done) => new AnswerOverlay(theme, question, answer, () => done(undefined)),
			{
				overlay: true,
				overlayOptions: {
					anchor: "center",
					width: "80%",
					maxWidth: 100,
					maxHeight: "80%",
					minWidth: 40,
				},
			},
		);
	}

	// ── /btw command ────────────────────────────────────────────────────

	pi.registerCommand("btw", {
		description: "Ask a quick side question (doesn't touch the conversation)",
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			if (!ctx.hasUI) {
				ctx.ui.notify("btw requires interactive mode", "error");
				return;
			}

			let question = args.trim();

			if (!question) {
				question = (await ctx.ui.input("btw:", "Ask anything…")) ?? "";
				if (!question.trim()) return;
			}

			await askBtw(question, ctx);
		},
	});

	// ── Ctrl+B shortcut ─────────────────────────────────────────────────

	pi.registerShortcut("ctrl+b", {
		description: "Ask a quick side question (btw)",
		handler: async (ctx) => {
			if (!ctx.hasUI) return;

			const question = (await ctx.ui.input("btw:", "Ask anything…")) ?? "";
			if (!question.trim()) return;

			await askBtw(question, ctx as unknown as ExtensionCommandContext);
		},
	});
}

// ── Answer overlay component ──────────────────────────────────────────

const MIN_VIEWPORT = 5;

class AnswerOverlay {
	private scrollOffset = 0;
	private contentLines: string[] = [];
	private lastWidth = 0;
	private theme: Theme;
	private question: string;
	private answer: string;
	private done: () => void;
	private mdTheme = getMarkdownTheme();

	constructor(theme: Theme, question: string, answer: string, done: () => void) {
		this.theme = theme;
		this.question = question;
		this.answer = answer;
		this.done = done;
	}

	handleInput(data: string): void {
		if (matchesKey(data, Key.escape) || matchesKey(data, "q")) {
			this.done();
			return;
		}

		const vp = this.vpHeight();
		const maxScroll = Math.max(0, this.contentLines.length - vp);

		if (matchesKey(data, Key.up) || matchesKey(data, "k")) {
			this.scrollOffset = Math.max(0, this.scrollOffset - 1);
		} else if (matchesKey(data, Key.down) || matchesKey(data, "j")) {
			this.scrollOffset = Math.min(maxScroll, this.scrollOffset + 1);
		} else if (matchesKey(data, Key.pageUp)) {
			this.scrollOffset = Math.max(0, this.scrollOffset - vp);
		} else if (matchesKey(data, Key.pageDown)) {
			this.scrollOffset = Math.min(maxScroll, this.scrollOffset + vp);
		} else if (matchesKey(data, Key.home)) {
			this.scrollOffset = 0;
		} else if (matchesKey(data, Key.end)) {
			this.scrollOffset = maxScroll;
		}
	}

	render(width: number): string[] {
		const th = this.theme;
		const innerW = Math.max(10, width - 4); // border (2) + 1 char padding each side

		// Rebuild wrapped content when width changes
		if (width !== this.lastWidth) {
			this.lastWidth = width;
			this.contentLines = [];

			// Question header
			const qText = th.fg("accent", th.bold("Q: ")) + th.fg("text", this.question);
			this.contentLines.push(...wrapTextWithAnsi(qText, innerW), "");

			// Answer via Markdown component
			const md = new Markdown(this.answer, 0, 0, this.mdTheme);
			this.contentLines.push(...md.render(innerW));

			// Clamp scroll
			const maxScroll = Math.max(0, this.contentLines.length - this.vpHeight());
			if (this.scrollOffset > maxScroll) this.scrollOffset = maxScroll;
		}

		const vp = this.vpHeight();
		const lines: string[] = [];
		const border = (ch: string) => th.fg("accent", ch);
		const hline = (left: string, right: string) =>
			border(left) + border("─".repeat(width - 2)) + border(right);

		// Pad a content string to fill the row between borders
		const row = (content: string) => {
			const w = visibleWidth(content);
			const pad = Math.max(0, width - 2 - w);
			return border("│") + content + " ".repeat(pad) + border("│");
		};

		// ── top border
		lines.push(hline("╭", "╮"));

		// ── title
		const title = " btw ";
		const rest = Math.max(0, width - 4 - visibleWidth(title));
		lines.push(row(" " + th.bold(title) + "─".repeat(rest) + " "));

		// ── separator
		lines.push(hline("├", "┤"));

		// ── content viewport
		const visible = this.contentLines.slice(this.scrollOffset, this.scrollOffset + vp);
		for (let i = 0; i < vp; i++) {
			const line = visible[i] ?? "";
			lines.push(row(` ${truncateToWidth(line, width - 4)} `));
		}

		// ── footer separator
		lines.push(hline("├", "┤"));

		// ── hints row
		const hints = th.fg("dim", "esc/q close • ↑↓/j k scroll");
		const scrollable = this.contentLines.length > vp;
		const scrollInfo = scrollable
			? th.fg("dim", ` ${this.scrollOffset + 1}–${Math.min(this.scrollOffset + vp, this.contentLines.length)}/${this.contentLines.length}`)
			: "";
		lines.push(row(` ${hints}${scrollInfo} `));

		// ── bottom border
		lines.push(hline("╰", "╯"));

		return lines;
	}

	invalidate(): void {
		this.lastWidth = 0;
	}

	private vpHeight(): number {
		return Math.max(MIN_VIEWPORT, this.contentLines.length > 0 ? Math.min(this.contentLines.length, 30) : 10);
	}
}
