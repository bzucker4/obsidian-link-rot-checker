import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import type { ResultCache } from './check';
import { splitList } from './extract';
import type LinkRotCheckerPlugin from './main';

export interface LinkRotCheckerSettings {
	/** How many links are checked at once. */
	concurrency: number;
	timeoutSeconds: number;
	/** Working links are not checked again for this many days. */
	recheckDays: number;
	/** Comma- or line-separated domains to leave out. */
	ignoredDomains: string;
	/** Comma- or line-separated folders whose notes are not scanned. */
	excludedFolders: string;
	/** Links the user chose to ignore from the report. */
	ignoredUrls: string[];
	showUnverified: boolean;
	cache: ResultCache;
}

const DEFAULT_CONCURRENCY = 4;
const DEFAULT_TIMEOUT_SECONDS = 15;
const DEFAULT_RECHECK_DAYS = 7;
const MAX_CONCURRENCY = 10;
const MAX_TIMEOUT_SECONDS = 120;
const MAX_RECHECK_DAYS = 365;

export const DEFAULT_SETTINGS: LinkRotCheckerSettings = {
	concurrency: DEFAULT_CONCURRENCY,
	timeoutSeconds: DEFAULT_TIMEOUT_SECONDS,
	recheckDays: DEFAULT_RECHECK_DAYS,
	ignoredDomains: 'localhost, 127.0.0.1, example.com, example.org, example.net',
	excludedFolders: '',
	ignoredUrls: [],
	showUnverified: true,
	cache: {},
};

// Slashes at the start or end of a folder path: matches both "/" in "/Templates/", rejects the "/" in "a/b".
// https://regex101.com/?regex=%5E%5C%2F%2B%7C%5C%2F%2B%24&testString=%2FTemplates%2F
const EDGE_SLASHES = /^\/+|\/+$/g;

/** Folders to skip, lowercase, without leading or trailing slashes. */
export const excludedFolders = (settings: LinkRotCheckerSettings) => splitList(settings.excludedFolders).map((folder) => folder.replace(EDGE_SLASHES, ''));

/** Whether a note's path is inside one of the folders. Folder names compare without case. */
export function isInFolders(path: string, folders: readonly string[]): boolean {
	const lower = path.toLowerCase();
	return folders.some((folder) => folder !== '' && lower.startsWith(`${folder}/`));
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export class LinkRotCheckerSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: LinkRotCheckerPlugin,
	) {
		super(app, plugin);
	}

	private numberSetting(name: string, desc: string, get: () => number, set: (value: number) => void, max: number): void {
		new Setting(this.containerEl)
			.setName(name)
			.setDesc(desc)
			.addText((text) =>
				text.setValue(String(get())).onChange(async (value) => {
					const parsed = Number.parseInt(value, 10);
					if (Number.isFinite(parsed) && parsed >= 1 && parsed <= max) {
						set(parsed);
						await this.plugin.saveSettings();
					}
				}),
			);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const settings = this.plugin.settings;
		const save = () => this.plugin.saveSettings();

		new Setting(containerEl).setName('Checking').setHeading();

		this.numberSetting(
			'Links checked at once',
			`More is faster, fewer is gentler on slow connections and on sites you link to often. 1 to ${MAX_CONCURRENCY}.`,
			() => settings.concurrency,
			(value) => (settings.concurrency = value),
			MAX_CONCURRENCY,
		);
		this.numberSetting(
			'Timeout in seconds',
			'A site that does not answer in time is listed as "no answer".',
			() => settings.timeoutSeconds,
			(value) => (settings.timeoutSeconds = value),
			MAX_TIMEOUT_SECONDS,
		);
		this.numberSetting(
			'Check working links again after (days)',
			'Links that worked are not checked again until then, so repeat checks are quick. Links with problems are always checked again.',
			() => settings.recheckDays,
			(value) => (settings.recheckDays = value),
			MAX_RECHECK_DAYS,
		);

		new Setting(containerEl).setName('What to check').setHeading();

		new Setting(containerEl)
			.setName('Domains to skip')
			.setDesc('Comma-separated or one per line. Subdomains are skipped too, so "example.com" also skips "www.example.com".')
			.addTextArea((text) =>
				text.setValue(settings.ignoredDomains).onChange(async (value) => {
					settings.ignoredDomains = value;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName('Folders to skip')
			.setDesc('Comma-separated or one per line, such as "Templates". Notes in these folders and their subfolders are not scanned.')
			.addTextArea((text) =>
				text.setValue(settings.excludedFolders).onChange(async (value) => {
					settings.excludedFolders = value;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName('Show links that could not be verified')
			.setDesc('Sites that refuse automated checks, ask for a sign-in or limit requests. These links often still work in a browser.')
			.addToggle((toggle) =>
				toggle.setValue(settings.showUnverified).onChange(async (value) => {
					settings.showUnverified = value;
					await save();
				}),
			);

		new Setting(containerEl).setName('Saved data').setHeading();

		new Setting(containerEl)
			.setName('Ignored links')
			.setDesc(`${plural(settings.ignoredUrls.length, 'link')} ignored from the report. Forgetting them lists them again if they still have problems.`)
			.addButton((button) =>
				button.setButtonText('Forget').onClick(async () => {
					settings.ignoredUrls = [];
					await save();
					new Notice('Ignored links forgotten.');
					this.display();
				}),
			);

		new Setting(containerEl)
			.setName('Saved results')
			.setDesc(`${plural(Object.keys(settings.cache).length, 'working link')} saved from earlier checks. Forgetting them makes the next check test every link again.`)
			.addButton((button) =>
				button.setButtonText('Forget').onClick(async () => {
					settings.cache = {};
					await save();
					new Notice('Saved results forgotten.');
					this.display();
				}),
			);
	}
}
