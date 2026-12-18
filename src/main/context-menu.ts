import { ContextMenuParams, MenuItemConstructorOptions } from 'electron';

export interface ContextMenuActions {
  openLink(url: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  popOutMedia(): void;
  inspect(x: number, y: number): void;
  replaceMisspelling(word: string): void;
  addToDictionary(word: string): void;
  copyText(text: string): void;
}

/**
 * Build the right-click menu for a page: spelling suggestions, edit actions,
 * link/media options and navigation.
 */
export function buildPageContextMenu(
  params: ContextMenuParams,
  actions: ContextMenuActions,
): MenuItemConstructorOptions[] {
  const template: MenuItemConstructorOptions[] = [];
  const { editFlags } = params;

  const misspelled = params.misspelledWord;
  if (misspelled) {
    const suggestions = params.dictionarySuggestions.slice(0, 5);
    if (suggestions.length === 0) {
      template.push({ label: 'No spelling suggestions', enabled: false });
    } else {
      for (const suggestion of suggestions) {
        template.push({ label: suggestion, click: () => actions.replaceMisspelling(suggestion) });
      }
    }
    template.push({
      label: `Add "${misspelled}" to dictionary`,
      click: () => actions.addToDictionary(misspelled),
    });
    template.push({ type: 'separator' });
  }

  if (params.isEditable) {
    template.push(
      { role: 'undo', enabled: editFlags.canUndo },
      { role: 'redo', enabled: editFlags.canRedo },
      { type: 'separator' },
      { role: 'cut', enabled: editFlags.canCut },
      { role: 'copy', enabled: editFlags.canCopy },
      { role: 'paste', enabled: editFlags.canPaste },
      { role: 'pasteAndMatchStyle', enabled: editFlags.canPaste },
      { role: 'selectAll', enabled: editFlags.canSelectAll },
    );
  } else if (params.selectionText.trim()) {
    template.push({ role: 'copy' });
  }

  if (params.linkURL) {
    if (template.length) template.push({ type: 'separator' });
    template.push(
      { label: 'Open link in new tab', click: () => actions.openLink(params.linkURL) },
      { label: 'Copy link address', click: () => actions.copyText(params.linkURL) },
    );
  }

  if (params.mediaType === 'video' || params.mediaType === 'audio') {
    if (template.length) template.push({ type: 'separator' });
    template.push({ label: 'Pop out media', click: () => actions.popOutMedia() });
  }

  if (params.srcURL && params.mediaType === 'none' && !params.linkURL) {
    if (template.length) template.push({ type: 'separator' });
    template.push({ label: 'Copy image address', click: () => actions.copyText(params.srcURL) });
  }

  if (template.length) template.push({ type: 'separator' });
  template.push(
    { label: 'Back', click: () => actions.back() },
    { label: 'Forward', click: () => actions.forward() },
    { label: 'Reload', click: () => actions.reload() },
    { type: 'separator' },
    { label: 'Inspect element', click: () => actions.inspect(params.x, params.y) },
  );

  return template;
}
