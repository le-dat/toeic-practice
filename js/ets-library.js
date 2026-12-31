import { fetchJson } from './html.js?v=20261231d';

/** Loads ETS tests on demand and keeps them for the rest of the visit. */
export class EtsLibrary {
    constructor({ etsLcTests, etsRcTests }) {
        this.metas = { lc: etsLcTests, rc: etsRcTests };
        this.loaded = new Map();
    }

    async load(path) {
        if (!this.loaded.has(path)) this.loaded.set(path, await fetchJson(path));
        return this.loaded.get(path);
    }

    meta(section, testNum) {
        return this.metas[section].find(t => t.testNumber === testNum);
    }

    async answers(section, testNum) {
        return (await this.load(this.meta(section, testNum).path)).answers;
    }

    /** Every file a test needs, for keeping it on the device. */
    async files(testNum) {
        const lists = await Promise.all(['lc', 'rc'].map(async (section) => {
            const meta = this.meta(section, testNum);
            const json = [meta.path, meta.transcriptPath, meta.translationPath, meta.explanationPath].filter(Boolean);
            const test = await this.load(meta.path);
            return [...json, ...test.pages, ...(test.tracks ?? []).map(track => track.audio)];
        }));
        return lists.flat();
    }

    /** Everything needed to show a section: scan pages, answers and the EN/VI text. */
    async section(section, testNum) {
        const { path, transcriptPath, translationPath, explanationPath } = this.meta(section, testNum);
        if (section === 'lc') {
            const [test, transcript] = await Promise.all([this.load(path), this.load(transcriptPath)]);
            return { ...test, segments: transcript.segments };
        }
        const [test, translation, explanation] = await Promise.all([
            this.load(path), this.load(translationPath), this.load(explanationPath)
        ]);
        return { ...test, groups: translation.groups, explanations: explanation.questions };
    }
}
