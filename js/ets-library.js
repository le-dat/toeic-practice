import { fetchJson } from './html.js?v=20261231b';

/** Loads ETS tests on demand and keeps them for the rest of the visit. */
export class EtsLibrary {
    constructor({ etsLcTests, etsRcTests }) {
        this.metas = { lc: etsLcTests, rc: etsRcTests };
        this.files = new Map();
    }

    async load(path) {
        if (!this.files.has(path)) this.files.set(path, await fetchJson(path));
        return this.files.get(path);
    }

    meta(section, testNum) {
        return this.metas[section].find(t => t.testNumber === testNum);
    }

    async answers(section, testNum) {
        return (await this.load(this.meta(section, testNum).path)).answers;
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
