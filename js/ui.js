export const BTN_PRIMARY = 'min-h-[3rem] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors disabled:opacity-40 disabled:pointer-events-none';
export const BTN_SECONDARY = 'min-h-[3rem] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-40 disabled:pointer-events-none';
export const SELECT = 'w-full h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-base sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500';
export const CARD = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900';

const byId = (id) => document.getElementById(id);

/** Full-width row of mutually exclusive buttons; each carries `data-<name>="<value>"`. */
export function segmented(name, options, current) {
    return `
        <div role="group" class="flex rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 divide-x divide-slate-200 dark:divide-slate-700">
            ${options.map(([value, label]) => `
                <button data-${name}="${value}" aria-pressed="${value === current}" class="flex-1 h-11 px-3 text-sm font-semibold ${value === current
                    ? 'bg-blue-600 text-white'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'}">${label}</button>
            `).join('')}
        </div>
    `;
}

/** Native dialogs give focus trapping, Escape and the Android back gesture; only the backdrop tap is added. */
export function bindDialog(dialog) {
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog || e.target.closest('[data-close]')) dialog.close();
    });
}

/** Show the shared sheet; returns its body so the caller can bind the controls in it. */
export function openSheet(title, html) {
    const sheet = byId('sheet');
    const body = byId('sheet-body');
    byId('sheet-title').textContent = title;
    // A fresh node per opening, so listeners of the previous content cannot leak into this one.
    const content = document.createElement('div');
    content.className = 'space-y-4';
    content.innerHTML = html;
    body.replaceChildren(content);
    if (!sheet.open) sheet.showModal();
    body.scrollTop = 0;
    return content;
}

export function closeSheet() {
    byId('sheet').close();
}

/** Without `onConfirm` it only informs. `alternative` ({ label, onClick }) adds a third way out, next to cancelling. */
export function openConfirm({ title, desc, confirmLabel, onConfirm, alternative }) {
    const dialog = byId('confirm-modal');
    byId('modal-title').textContent = title;
    byId('modal-desc').textContent = desc;
    const bind = (id, label, onClick) => {
        byId(id).textContent = label;
        byId(id).onclick = () => {
            dialog.close();
            onClick?.();
        };
    };
    bind('modal-confirm-btn', confirmLabel, onConfirm);
    dialog.querySelector('[data-close]').classList.toggle('hidden', !onConfirm);
    byId('modal-alternative-btn').classList.toggle('hidden', !alternative);
    if (alternative) bind('modal-alternative-btn', alternative.label, alternative.onClick);
    if (!dialog.open) dialog.showModal();
}

export function closeDialogs() {
    byId('confirm-modal').close();
    closeSheet();
}

/** Top bar of the player. Omitted fields hide their control. */
export function setSessionBar({ title, action, onMenu }) {
    byId('session-title').textContent = title;
    const actionBtn = byId('session-action');
    actionBtn.classList.toggle('hidden', !action);
    actionBtn.textContent = action?.label ?? '';
    actionBtn.onclick = action?.onClick ?? null;
    const menuBtn = byId('session-menu');
    menuBtn.classList.toggle('hidden', !onMenu);
    menuBtn.onclick = onMenu ?? null;
}
