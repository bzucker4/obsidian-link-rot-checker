# Link Rot Checker

Find broken web links in your Obsidian vault and see every note that uses them. When the Wayback Machine has a saved copy, you can replace the dead URL from the report.

**Try one note first.** [Install the plugin](#installation), open a note, and run **Link Rot Checker: Check web links in the current note** from the command palette. Review the results before scanning your vault. [See what leaves your device](#privacy-and-network-use).

It pairs with Broken Heading Links, which finds links inside your vault that point to headings and blocks that no longer exist. This plugin does the same for links that leave your vault.

**Which links need attention?**

![Example for Link Rot Checker. HTTP 404, Not found. Sign-in required, Unverified. Network timeout, No answer.](docs/atlas-example.png)

Check an archived copy before replacing a missing page. Open a sign-in link manually and retry a timeout later.

## Features

- **Finds every web link:** Markdown links and images, `<autolinks>`, bare URLs, HTML `href` and `src` attributes, and URLs in frontmatter. Links in code blocks, inline code and `%% comments %%` are left out.
- **Checks each URL once:** a URL used in 30 notes is checked once. Up to 4 links are checked at a time by default.
- **Sorts the problems:** not found (404 or 410), no answer (the domain is gone, or the site timed out), server errors (5xx), and links that could not be verified because the site blocks automated checks or asks for a sign-in. The last group often still works in a browser, and you can hide it.
- **Shows where each link is used:** every note and line, one click to open it.
- **Archived copies:** for a dead link, ask the Wayback Machine for its closest copy, then replace the link with it in every note that uses it. Only the exact URL is replaced; a longer URL that starts the same way and links inside code are left alone. The archived address still contains the original URL.
- **Quick repeat checks:** links that worked are remembered and not checked again for 7 days (you can change this). Links with problems are always checked again.
- **Ignore what you don't care about:** skip domains (`localhost` and `example.com` are skipped by default), skip folders such as your templates, and ignore single links from the report.
- **Stop at any time:** the report lists what was checked so far.

## Usage

- **Link Rot Checker: Check web links in all notes**, from the command palette or the ribbon icon.
- **Link Rot Checker: Check web links in the current note.**

The report opens in a window and fills in as links are checked. For each problem link you can open the notes that use it, look for an archived copy, use the archived copy in those notes, or ignore the link.

## Settings

- **Links checked at once:** 1 to 10. Default 4.
- **Timeout in seconds:** a site that does not answer in time is listed as "no answer". Default 15.
- **Check working links again after (days):** default 7.
- **Domains to skip** and **Folders to skip.**
- **Show links that could not be verified.**
- **Ignored links** and **Saved results:** see how many there are, and forget them.

## Privacy and network use

To check a link, this plugin sends a request to that link's address, the same as opening it in a browser would. Sites you link to can see that request and your IP address. Requests are made only when you run a check.

When you click **Find archived copy**, the plugin sends the dead link's URL to the Internet Archive (`archive.org`) to ask for an archived copy.

Nothing else leaves your device. There is no telemetry, and your notes are never uploaded. Notes are changed only when you click **Use it**.

## Installation

### Manual

Copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/link-rot-checker/`, then enable the plugin in Settings → Community plugins.

### Development

[![Contributor setup on Linux / Node 24](https://github.com/bzucker4/obsidian-link-rot-checker/actions/workflows/contributor-setup.yml/badge.svg?branch=main&event=push)](https://github.com/bzucker4/obsidian-link-rot-checker/actions/workflows/contributor-setup.yml?query=branch%3Amain+event%3Apush)


```bash
npm install
npm test        # unit tests for finding links, checking them, saved results, archived copies and replacing links
npm run lint    # ESLint with eslint-plugin-obsidianmd
npm run build   # type-check and build main.js
```

## Releases

Publishing a GitHub release tagged with the version in `manifest.json` (for example `1.0.0`) runs the Release workflow. It lints, tests and builds the plugin, attests build provenance for `main.js`, and attaches `main.js`, `manifest.json` and `styles.css` to the release. A draft release gets no files until it is published.

## Support

Help improve link classification and test Obsidian updates by [sponsoring Link Rot Checker on GitHub](https://github.com/sponsors/bzucker4).

## License

0BSD
