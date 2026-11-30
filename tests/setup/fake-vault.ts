import type { App, TFile as ObsidianFile } from 'obsidian';
import { TFile } from './obsidian-stub';

/** A tiny in-memory vault with just the parts of the API the checker uses. */
export function fakeVault(initial: Record<string, string>) {
	const contents: Record<string, string> = { ...initial };
	const files = new Map(Object.keys(contents).map((path) => [path, new TFile(path)]));

	const app = {
		vault: {
			getMarkdownFiles: () => Array.from(files.values()).filter((file) => file.extension === 'md'),
			getFileByPath: (path: string) => files.get(path) ?? null,
			cachedRead: async (file: TFile) => contents[file.path] ?? '',
			process: async (file: TFile, change: (text: string) => string) => {
				const next = change(contents[file.path] ?? '');
				contents[file.path] = next;
				return next;
			},
		},
	};
	return { app: app as unknown as App, contents, files: Array.from(files.values()) as unknown as ObsidianFile[] };
}
