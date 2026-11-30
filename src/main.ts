import { Notice, Plugin, requestUrl, TFile } from 'obsidian';
import type { CheckResult, Requester } from './check';
import { updateCache } from './check';
import { splitList } from './extract';
import { LinkReportModal } from './report';
import { DEFAULT_SETTINGS, excludedFolders, isInFolders, LinkRotCheckerSettings, LinkRotCheckerSettingTab } from './settings';

/** Sends requests through Obsidian, which works on desktop and mobile and is not limited by browser CORS rules. */
const obsidianRequester: Requester = async ({ url, method }) => {
	const response = await requestUrl({ url, method, throw: false });
	return { status: response.status, text: method === 'HEAD' ? '' : response.text };
};

export default class LinkRotCheckerPlugin extends Plugin {
	settings: LinkRotCheckerSettings = DEFAULT_SETTINGS;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addCommand({
			id: 'check-vault',
			name: 'Check web links in all notes',
			callback: () => this.checkVault(),
		});

		this.addCommand({
			id: 'check-current-note',
			name: 'Check web links in the current note',
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (file === null || file.extension !== 'md') return false;
				if (!checking) this.openReport([file], `"${file.basename}"`);
				return true;
			},
		});

		this.addRibbonIcon('link-2-off', 'Check web links in all notes', () => this.checkVault());
		this.addSettingTab(new LinkRotCheckerSettingTab(this.app, this));
	}

	async loadSettings(): Promise<void> {
		const saved = (await this.loadData()) as Partial<LinkRotCheckerSettings> | null;
		this.settings = { ...DEFAULT_SETTINGS, ...saved, ignoredUrls: [...(saved?.ignoredUrls ?? [])], cache: { ...(saved?.cache ?? {}) } };
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	ignoredDomains(): string[] {
		return splitList(this.settings.ignoredDomains);
	}

	/** Save working links so the next check can skip them. With `keep`, links no longer in the vault are forgotten. */
	async saveResults(results: ReadonlyMap<string, CheckResult>, keep?: ReadonlySet<string>): Promise<void> {
		this.settings.cache = updateCache(this.settings.cache, results, keep);
		await this.saveSettings();
	}

	async ignoreUrl(url: string): Promise<void> {
		if (!this.settings.ignoredUrls.includes(url)) this.settings.ignoredUrls = [...this.settings.ignoredUrls, url];
		await this.saveSettings();
	}

	private checkVault(): void {
		const skip = excludedFolders(this.settings);
		const files = this.app.vault.getMarkdownFiles().filter((file) => !isInFolders(file.path, skip));
		if (files.length === 0) {
			new Notice('Link Rot Checker: no notes to check.');
			return;
		}
		this.openReport(files, 'all notes');
	}

	private openReport(files: readonly TFile[], label: string): void {
		new LinkReportModal(this.app, this, files, label, obsidianRequester).open();
	}
}
