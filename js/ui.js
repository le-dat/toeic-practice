export const BTN_PRIMARY = 'min-h-[3rem] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors disabled:opacity-40 disabled:pointer-events-none';
export const BTN_SECONDARY = 'min-h-[3rem] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-40 disabled:pointer-events-none';
export const SELECT = 'w-full h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-base sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500';
export const CARD = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900';

const byId = (id) => document.getElementById(id);

/** Row of mutually exclusive buttons; each carries `data-<name>="<value>"`. `wide` fills the row evenly. */
export function segmented(name, options, current, { wide = false } = {}) {
    return `
        <div role="group" class="inline-flex rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 divide-x divide-slate-200 dark:divide-slate-700 ${wide ? 'w-full' : ''}">
            ${options.map(([value, label]) => `
                <button data-${name}="${value}" aria-pressed="${value === current}" class="${wide ? 'flex-1' : ''} h-11 min-w-[2.75rem] px-3 text-xs font-bold whitespace-nowrap transition-colors ${value === current
                    ? 'bg-blue-600 text-white'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'}">${label}</button>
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

export function openConfirm(title, desc, onConfirm) {
    const dialog = byId('confirm-modal');
    byId('modal-title').textContent = title;
    byId('modal-desc').textContent = desc;
    byId('modal-confirm-btn').onclick = () => {
        dialog.close();
        onConfirm();
    };
    if (!dialog.open) dialog.showModal();
}

export function closeDialogs() {
    byId('confirm-modal').close();
    closeSheet();
}

/**
 * Top bar shared by every session. Omitted fields hide their control.
 * `compactTitle` drops the title on phones, where `tabs` needs the room.
 */
export function setSessionBar({ title, compactTitle = false, tabs = '', timer = false, action, onMenu }) {
    byId('session-title').textContent = title;
    byId('session-title').classList.toggle('max-md:hidden', compactTitle);
    byId('session-tabs').innerHTML = tabs;
    byId('session-timer').classList.toggle('hidden', !timer);
    const actionBtn = byId('session-action');
    actionBtn.classList.toggle('hidden', !action);
    if (action) {
        actionBtn.textContent = action.label;
        actionBtn.onclick = action.onClick;
    }
    const menuBtn = byId('session-menu');
    menuBtn.classList.toggle('hidden', !onMenu);
    menuBtn.onclick = onMenu ?? null;
}

export function setSessionTimer(text) {
    byId('session-timer').textContent = text;
}
