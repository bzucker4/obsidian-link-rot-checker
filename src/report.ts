import { App, Modal, Notice, TFile } from 'obsidian';
import { findSnapshot, isArchiveUrl } from './archive';
import { CheckResult, describeResult, LinkStatus, PROBLEM_STATUSES, Requester } from './check';
import { checkAll, collectOccurrences, Occurrence, replaceInFiles } from './scan';
import type LinkRotCheckerPlugin from './main';

const GROUPS: readonly { status: LinkStatus; title: string; hint: string }[] = [
	{ status: 'notFound', title: 'Not found', hint: 'The site answered, but the page is gone.' },
	{ status: 'unreachable', title: 'No answer', hint: 'The site did not answer: the domain may be gone, or it was down or slow just now.' },
	{ status: 'serverError', title: 'Server errors', hint: 'The site had a problem. This is often temporary.' },
	{ status: 'unverified', title: 'Could not verify', hint: 'The site refused an automated check or asked for a sign-in. These often work in a browser.' },
];

/** How many places a link is listed in before the rest are summed up. */
const MAX_PLACES_SHOWN = 5;
const MS_PER_SECOND = 1000;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

interface Problem {
	url: string;
	result: CheckResult;
	places: Occurrence[];
}

/** Scans the notes, checks their web links and lists the ones with problems. */
export class LinkReportModal extends Modal {
	private stopped = false;

	constructor(
		app: App,
		private readonly plugin: LinkRotCheckerPlugin,
		private readonly files: readonly TFile[],
		private readonly scopeLabel: string,
		private readonly request: Requester,
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('link-rot-checker-modal');
		this.setTitle(`Web links in ${this.scopeLabel}`);
		void this.run();
	}

	onClose(): void {
		this.stopped = true;
		this.contentEl.empty();
	}

	private async run(): Promise<void> {
		const { contentEl } = this;
		const settings = this.plugin.settings;
		const status = contentEl.createDiv({ cls: 'link-rot-checker-status', text: 'Finding links…' });

		try {
			const occurrences = await collectOccurrences(this.app, this.files, {
				ignoredDomains: this.plugin.ignoredDomains(),
				ignoredUrls: settings.ignoredUrls,
			});
			const urls = Array.from(occurrences.keys());
			if (urls.length === 0) {
				status.setText(`No web links found in ${plural(this.files.length, 'note')}.`);
				return;
			}

			const stopButton = contentEl.createEl('button', { text: 'Stop' });
			stopButton.addEventListener('click', () => {
				this.stopped = true;
				stopButton.disabled = true;
			});

			const results = await checkAll(
				this.request,
				urls,
				settings.cache,
				{ concurrency: settings.concurrency, timeoutMs: settings.timeoutSeconds * MS_PER_SECOND, recheckDays: settings.recheckDays },
				({ done, total }) => status.setText(`Checking links: ${done} of ${total}…`),
				() => this.stopped,
			);
			stopButton.remove();

			await this.plugin.saveResults(results, this.files.length === this.app.vault.getMarkdownFiles().length ? new Set(urls) : undefined);
			if (!this.modalEl.isConnected) return;

			const stoppedEarly = results.size < urls.length;
			const problems = urls
				.flatMap((url) => {
					const result = results.get(url);
					return result === undefined || result.status === 'ok' ? [] : [{ url, result, places: occurrences.get(url) ?? [] }];
				});
			const counted = problems.filter((problem) => PROBLEM_STATUSES.includes(problem.result.status)).length;
			const checkedNote = stoppedEarly ? ` Stopped after ${results.size} of ${urls.length}.` : '';
			status.setText(
				counted === 0
					? `All ${plural(results.size, 'link')} work.${checkedNote}`
					: `${plural(counted, 'broken link')} out of ${plural(results.size, 'link')} checked in ${plural(this.files.length, 'note')}.${checkedNote}`,
			);
			this.renderGroups(problems);
		} catch (error) {
			console.error('Link Rot Checker: the check failed', error);
			status.setText(`The check failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private renderGroups(problems: readonly Problem[]): void {
		GROUPS.filter((group) => group.status !== 'unverified' || this.plugin.settings.showUnverified).forEach((group) => {
			const inGroup = problems.filter((problem) => problem.result.status === group.status);
			if (inGroup.length === 0) return;
			const section = this.contentEl.createDiv({ cls: 'link-rot-checker-group' });
			section.createEl('h3', { text: `${group.title} (${inGroup.length})` });
			section.createEl('p', { cls: 'setting-item-description', text: group.hint });
			inGroup.forEach((problem) => this.renderProblem(section, problem));
		});
	}

	private renderProblem(parent: HTMLElement, problem: Problem): void {
		const row = parent.createDiv({ cls: 'link-rot-checker-row' });
		const head = row.createDiv({ cls: 'link-rot-checker-row-head' });
		head.createEl('a', { text: problem.url, href: problem.url, cls: 'external-link link-rot-checker-url' });
		head.createSpan({ cls: 'link-rot-checker-code', text: describeResult(problem.result) });

		const places = row.createDiv({ cls: 'link-rot-checker-places' });
		problem.places.slice(0, MAX_PLACES_SHOWN).forEach((place) => {
			const link = places.createEl('a', { text: `${place.path}, line ${place.line}`, cls: 'internal-link' });
			link.addEventListener('click', (event) => {
				event.preventDefault();
				void this.openPlace(place);
			});
		});
		const hidden = problem.places.length - MAX_PLACES_SHOWN;
		if (hidden > 0) places.createSpan({ text: `and ${plural(hidden, 'more note')}` });

		const actions = row.createDiv({ cls: 'link-rot-checker-actions' });
		const note = row.createDiv({ cls: 'link-rot-checker-note' });

		if (!isArchiveUrl(problem.url)) {
			const archive = actions.createEl('button', { text: 'Find archived copy' });
			archive.addEventListener('click', () => {
				archive.disabled = true;
				void this.offerSnapshot(problem, archive, actions, note);
			});
		}
		const ignore = actions.createEl('button', { text: 'Ignore' });
		ignore.addEventListener('click', () => void this.ignore(problem, row, actions, note));
	}

	private async offerSnapshot(problem: Problem, button: HTMLButtonElement, actions: HTMLElement, note: HTMLElement): Promise<void> {
		note.setText('Asking the Wayback Machine…');
		const snapshot = await findSnapshot(this.request, problem.url);
		if (snapshot === null) {
			note.setText('No archived copy found.');
			return;
		}
		button.remove();
		note.empty();
		note.appendText(`Archived copy from ${snapshot.date}: `);
		note.createEl('a', { text: snapshot.url, href: snapshot.url, cls: 'external-link' });

		const notes = new Set(problem.places.map((place) => place.path)).size;
		const replace = actions.createEl('button', { text: `Use it in ${plural(notes, 'note')}`, cls: 'mod-cta' });
		actions.prepend(replace);
		replace.addEventListener('click', () => {
			replace.disabled = true;
			void this.useSnapshot(problem, snapshot.url, actions, note);
		});
	}

	private async ignore(problem: Problem, row: HTMLElement, actions: HTMLElement, note: HTMLElement): Promise<void> {
		await this.plugin.ignoreUrl(problem.url);
		row.addClass('link-rot-checker-done');
		actions.empty();
		note.setText('Ignored. It will not be listed again.');
	}

	private async useSnapshot(problem: Problem, snapshotUrl: string, actions: HTMLElement, note: HTMLElement): Promise<void> {
		try {
			const done = await replaceInFiles(this.app, problem.places.map((place) => place.path), problem.url, snapshotUrl);
			actions.empty();
			note.setText(`Replaced ${plural(done.links, 'link')} in ${plural(done.files, 'note')} with the archived copy.`);
			new Notice(`Link Rot Checker: replaced ${plural(done.links, 'link')} in ${plural(done.files, 'note')}.`);
		} catch (error) {
			console.error('Link Rot Checker: could not replace the link', error);
			note.setText(`Could not replace the link: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private async openPlace(place: Occurrence): Promise<void> {
		const file = this.app.vault.getFileByPath(place.path);
		if (file === null) {
			new Notice(`${place.path} no longer exists.`);
			return;
		}
		this.close();
		await this.app.workspace.getLeaf(false).openFile(file, { eState: { line: place.line - 1 } });
	}
}
